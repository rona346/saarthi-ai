import "server-only";

import { z } from "zod";

export const tutorContractVersion = 1;
export const tutorMaxRequestBytes = 12 * 1024;
const uuid = z.uuid();
const skillSlug = z
  .string()
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const taskKey = z
  .string()
  .max(180)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:-[a-z0-9]+)*:(?:practice|gather-evidence|apply)$/,
  );
const ticket = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^[A-Za-z0-9._-]+$/);
const optionId = z.enum(["a", "b", "c", "d"]);
const language = z.enum(["en", "hinglish"]);
const text = (max: number) => z.string().trim().min(1).max(max);

const roadmapTaskTarget = z.strictObject({
  kind: z.literal("roadmap-task"),
  versionId: uuid,
  taskKey,
});

export const tutorTargetSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("skill"), skillSlug }),
  roadmapTaskTarget,
]);

const envelope = { version: z.literal(tutorContractVersion), requestId: uuid };
const requests = z.discriminatedUnion("operation", [
  z.strictObject({
    ...envelope,
    operation: z.literal("explain"),
    target: tutorTargetSchema,
    language,
    question: text(1200),
  }),
  z.strictObject({
    ...envelope,
    operation: z.literal("start-practice"),
    target: tutorTargetSchema,
    language,
  }),
  z.strictObject({
    ...envelope,
    operation: z.literal("grade-practice"),
    ticket,
    selectedOptionId: optionId,
  }),
]);

// Check the serialized input before trimming. A future HTTP handler must also
// bound the original body before parsing, since wire whitespace is lost in JSON.
export const tutorRequestSchema = z
  .unknown()
  .refine((value) => {
    try {
      const serialized = JSON.stringify(value);
      return (
        serialized !== undefined &&
        Buffer.byteLength(serialized, "utf8") <= tutorMaxRequestBytes
      );
    } catch {
      return false;
    }
  }, "Expected a serializable request of at most 12 KiB.")
  .pipe(requests);

const contextBasis = z.enum(["saved-roadmap-task", "saved-goal-skill"]);
const teachingFields = {
  skillSlug,
  skillLabel: text(120),
  objective: text(1200),
};

export const tutorTeachingContextSchema = z.discriminatedUnion("basis", [
  z.strictObject({
    ...teachingFields,
    basis: z.literal("saved-goal-skill"),
  }),
  z.strictObject({
    ...teachingFields,
    basis: z.literal("saved-roadmap-task"),
    task: roadmapTaskTarget,
  }),
]);

const guidanceSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("create-roadmap"),
    href: z.literal("/dashboard/roadmap?preview=first"),
  }),
  z.strictObject({
    kind: z.literal("choose-career-goal"),
    href: z.literal("/onboarding?step=2"),
  }),
]);

const errorMessages = {
  "invalid-input": "Check your selection and try again.",
  unauthenticated: "Sign in with a verified student account to continue.",
  "context-unavailable":
    "Tutoring context is unavailable. Review your saved career goal.",
  "stale-context":
    "This roadmap selection is unavailable. Review your current roadmap or choose an eligible skill.",
  "unsupported-skill": "This skill is unavailable for your current learning path.",
  "unsupported-question":
    "This question is not covered by offline explanations. Try one of the examples for the selected topic.",
  "invalid-practice-ticket": "This practice question is unavailable. Start a new one.",
  "duplicate-request":
    "This request was already received. Wait for it to finish or start a new one.",
  "rate-limited": "Too many requests. Wait a moment and try again.",
  "feature-unavailable": "The tutor is temporarily unavailable.",
  "provider-timeout":
    "The tutor took too long to respond. Try again when you’re ready.",
  "provider-unavailable": "The tutor couldn’t respond right now. Try again later.",
  "content-unavailable":
    "A suitable response is unavailable. Try rephrasing or choose practice.",
} as const;

type TutorErrorCode = keyof typeof errorMessages;

export function tutorError(code: TutorErrorCode) {
  return { code, message: errorMessages[code] };
}

const errorSchema = z
  .strictObject({
    code: z.enum(Object.keys(errorMessages) as TutorErrorCode[]),
    message: text(180),
    retryAfterSeconds: z.int().min(1).max(86_400).optional(),
  })
  .refine(
    ({ code, message, retryAfterSeconds }) =>
      message === errorMessages[code] &&
      (retryAfterSeconds === undefined || code === "rate-limited"),
    "Expected a public tutor error message and a rate-limit retry interval only where applicable.",
  );

const payload = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("explanation"),
    source: z.literal("ai-generated"),
    contextBasis,
    explanation: text(2400),
    example: text(1200),
    nextStep: text(480),
  }),
  z.strictObject({
    kind: z.literal("offline-explanation"),
    source: z.literal("offline"),
    contextBasis,
    explanation: text(2400),
    example: text(1200),
    takeaway: text(480),
  }),
  z.strictObject({
    kind: z.literal("practice"),
    source: z.literal("practice-only"),
    contextBasis,
    prompt: text(1200),
    options: z
      .array(z.strictObject({ id: optionId, label: text(240) }))
      .length(4)
      .refine(
        (options) =>
          new Set(options.map(({ id }) => id)).size === 4 &&
          new Set(options.map(({ label }) => label.toLowerCase())).size === 4,
        "Expected four distinct practice options.",
      ),
    hint: text(480),
    ticket,
  }),
  z.strictObject({
    kind: z.literal("practice-feedback"),
    source: z.literal("practice-only"),
    outcome: z.enum(["correct", "needs-practice"]),
    explanation: text(1200),
    nextStep: text(480),
  }),
]);

export const tutorResponseSchema = z.discriminatedUnion("ok", [
  z.strictObject({
    ...envelope,
    ok: z.literal(true),
    payload,
    guidance: guidanceSchema.optional(),
  }),
  z.strictObject({
    ...envelope,
    ok: z.literal(false),
    error: errorSchema,
    guidance: guidanceSchema.optional(),
  }),
]);

export type TutorRequest = z.infer<typeof tutorRequestSchema>;
export type TutorResponse = z.infer<typeof tutorResponseSchema>;
export type TutorTeachingContext = z.infer<typeof tutorTeachingContextSchema>;
export type TutorGuidance = z.infer<typeof guidanceSchema>;
