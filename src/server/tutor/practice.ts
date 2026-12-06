import "server-only";

import { createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getVerifiedStudent } from "@/server/auth/session";
import { resolveBoundTutorContext } from "./context";
import {
  tutorContractVersion,
  tutorError,
  tutorRequestSchema,
  tutorResponseSchema,
  tutorTargetSchema,
  type TutorGuidance,
  type TutorResponse,
  type TutorTeachingContext,
} from "./contract";
import { practiceQuestionsFor, practiceRegistryVersion } from "./practice-questions";

const ticketLifetimeMs = 15 * 60_000;
const optionIds = ["a", "b", "c", "d"] as const;
const claimsSchema = z.strictObject({
  registryVersion: z.literal(practiceRegistryVersion),
  templateId: z.string().min(1).max(80),
  templateVersion: z.int().positive(),
  target: tutorTargetSchema,
  contextTag: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  language: z.enum(["en", "hinglish"]),
  nonce: z.string().regex(/^[0-9a-f]{32}$/),
  expiresAt: z.int().positive(),
});
type Claims = z.infer<typeof claimsSchema>;
type BoundContext = { context: TutorTeachingContext; goalSlug: string };

function signingKey() {
  const secret = process.env.TUTOR_PRACTICE_SIGNING_SECRET;
  return secret && /^[0-9a-f]{64}$/i.test(secret) ? Buffer.from(secret, "hex") : null;
}

export function isTutorPracticeAvailable() {
  return signingKey() !== null;
}

function mac(key: Buffer, fields: string[]) {
  return createHmac("sha256", key).update(JSON.stringify(fields)).digest();
}

function contextTag(key: Buffer, { context, goalSlug }: BoundContext) {
  return mac(key, [
    "saarthi-practice-context-v1",
    goalSlug,
    JSON.stringify(context),
  ]).toString("base64url");
}

function signTicket(key: Buffer, ownerId: string, claims: Claims) {
  const payload = Buffer.from(JSON.stringify(claims)).toString("base64url");
  const signature = mac(key, ["saarthi-practice-ticket-v1", ownerId, payload]);
  return `${payload}.${signature.toString("base64url")}`;
}

function readTicket(key: Buffer, ownerId: string, ticket: string): Claims | null {
  const [payload, signature, extra] = ticket.split(".");
  if (
    !payload ||
    !signature ||
    extra !== undefined ||
    !/^[A-Za-z0-9_-]+$/.test(payload) ||
    !/^[A-Za-z0-9_-]{43}$/.test(signature)
  )
    return null;
  const supplied = Buffer.from(signature, "base64url");
  if (
    supplied.toString("base64url") !== signature ||
    !timingSafeEqual(
      supplied,
      mac(key, ["saarthi-practice-ticket-v1", ownerId, payload]),
    )
  )
    return null;
  const decoded = Buffer.from(payload, "base64url");
  if (decoded.toString("base64url") !== payload) return null;
  try {
    const parsed = claimsSchema.safeParse(JSON.parse(decoded.toString("utf8")));
    return parsed.success && parsed.data.expiresAt > Date.now() ? parsed.data : null;
  } catch {
    return null;
  }
}

function reply(
  requestId: string,
  result:
    | Omit<Extract<TutorResponse, { ok: true }>, "version" | "requestId">
    | Omit<Extract<TutorResponse, { ok: false }>, "version" | "requestId">,
) {
  return tutorResponseSchema.parse({
    version: tutorContractVersion,
    requestId,
    ...result,
  });
}

function failure(
  requestId: string,
  code: Parameters<typeof tutorError>[0],
  guidance?: TutorGuidance,
) {
  return reply(requestId, {
    ok: false,
    error: tutorError(code),
    ...(guidance && { guidance }),
  });
}

function invalidRequest(input: unknown) {
  const id = z
    .uuid()
    .safeParse(
      typeof input === "object" && input !== null && "requestId" in input
        ? input.requestId
        : null,
    );
  return failure(id.success ? id.data : randomUUID(), "invalid-input");
}

function rotatedOptions(labels: string[], rotation: number) {
  return optionIds.map((id, index) => ({
    id,
    label: labels[(index + rotation) % optionIds.length],
  }));
}

export async function startTutorPractice(input: unknown): Promise<TutorResponse> {
  const parsed = tutorRequestSchema.safeParse(input);
  if (!parsed.success || parsed.data.operation !== "start-practice")
    return invalidRequest(input);
  const { requestId, target, language } = parsed.data;
  const bound = await resolveBoundTutorContext(target);
  if (!bound.ok) return failure(requestId, bound.error.code, bound.guidance);
  const key = signingKey();
  if (!key) return failure(requestId, "feature-unavailable");
  const questions = practiceQuestionsFor(bound.context.skillSlug);
  if (!questions.length) return failure(requestId, "unsupported-skill", bound.guidance);

  const nonce = randomBytes(16).toString("hex");
  const variant = mac(key, ["saarthi-practice-variant-v1", nonce]);
  const question = questions[variant.readUInt32BE(0) % questions.length];
  const rotation = variant[4] % optionIds.length;
  const copy = question[language];
  const claims: Claims = {
    registryVersion: practiceRegistryVersion,
    templateId: question.id,
    templateVersion: question.version,
    target,
    contextTag: contextTag(key, bound),
    language,
    nonce,
    expiresAt: Date.now() + ticketLifetimeMs,
  };
  return reply(requestId, {
    ok: true,
    payload: {
      kind: "practice",
      source: "practice-only",
      contextBasis: bound.context.basis,
      prompt: copy.prompt,
      options: rotatedOptions(copy.options, rotation),
      hint: copy.hint,
      ticket: signTicket(key, bound.ownerId, claims),
    },
    ...(bound.guidance && { guidance: bound.guidance }),
  });
}

export async function gradeTutorPractice(input: unknown): Promise<TutorResponse> {
  const parsed = tutorRequestSchema.safeParse(input);
  if (!parsed.success || parsed.data.operation !== "grade-practice")
    return invalidRequest(input);
  const { requestId, ticket, selectedOptionId } = parsed.data;
  const student = await getVerifiedStudent();
  if (!student) return failure(requestId, "unauthenticated");
  const key = signingKey();
  if (!key) return failure(requestId, "feature-unavailable");
  const claims = readTicket(key, student.id, ticket);
  if (!claims) return failure(requestId, "invalid-practice-ticket");

  const bound = await resolveBoundTutorContext(claims.target);
  if (
    !bound.ok ||
    bound.ownerId !== student.id ||
    contextTag(key, bound) !== claims.contextTag
  )
    return failure(requestId, "invalid-practice-ticket");
  const question = practiceQuestionsFor(bound.context.skillSlug).find(
    ({ id, version }) => id === claims.templateId && version === claims.templateVersion,
  );
  if (!question || claims.expiresAt <= Date.now())
    return failure(requestId, "invalid-practice-ticket");

  const rotation =
    mac(key, ["saarthi-practice-variant-v1", claims.nonce])[4] % optionIds.length;
  const correct =
    (optionIds.indexOf(selectedOptionId) + rotation) % optionIds.length ===
    question.correctIndex;
  const copy = question[claims.language];
  // Grading is repeatable until expiry while the student remains eligible.
  return reply(requestId, {
    ok: true,
    payload: {
      kind: "practice-feedback",
      source: "practice-only",
      outcome: correct ? "correct" : "needs-practice",
      explanation: correct ? copy.correct : copy.incorrect,
      nextStep: copy.nextStep,
    },
  });
}
