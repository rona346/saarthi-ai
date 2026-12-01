import { z } from "zod";
import { academicStatuses, compatibleAcademicStatus, educationLevels } from "./choices";

const slug = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const confidence = z
  .enum(["1", "2", "3", "4"])
  .transform((value) => Number(value) as 1 | 2 | 3 | 4);
const ratings = z
  .array(z.object({ skillSlug: slug, confidence }))
  .min(1, "Rate at least one skill or choose Skip for now.")
  .max(20)
  .refine(
    (list) => new Set(list.map((item) => item.skillSlug)).size === list.length,
    "Rate each skill only once.",
  );

const submission = z.discriminatedUnion("step", [
  z
    .object({
      step: z.literal("1"),
      educationLevel: z.enum(
        educationLevels.map(([value]) => value),
        { error: "Choose an education level." },
      ),
      program: z.string().trim().min(1, "Enter your degree or program.").max(120),
      academicStatus: z.enum(
        academicStatuses.map(([value]) => value),
        { error: "Choose your academic year or graduation status." },
      ),
    })
    .refine(
      ({ educationLevel, program, academicStatus }) =>
        compatibleAcademicStatus(educationLevel, program, academicStatus) !== "",
      {
        path: ["academicStatus"],
        error: "Choose an academic year or graduation status for your program.",
      },
    ),
  z.object({
    step: z.literal("2"),
    interests: z
      .array(slug)
      .max(8, "Select at most eight interests.")
      .refine(
        (roles) => new Set(roles).size === roles.length,
        "Select each interest only once.",
      ),
    targetRole: slug,
  }),
  z.object({
    step: z.literal("3"),
    selection: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("skip") }),
      z.object({ mode: z.literal("rate"), ratings }),
    ]),
  }),
]);

export type OnboardingSubmission = z.output<typeof submission>;

export function parseOnboardingForm(form: FormData) {
  const mode = form.get("mode");
  return submission.safeParse({
    step: form.get("step"),
    educationLevel: form.get("educationLevel"),
    program: form.get("program"),
    academicStatus: form.get("academicStatus"),
    interests: form.getAll("interests"),
    targetRole: form.get("targetRole"),
    selection:
      mode === "skip"
        ? { mode }
        : {
            mode: mode ?? "rate",
            ratings: Array.from(form.entries())
              .filter(([key, value]) => key.startsWith("skill.") && value !== "")
              .map(([key, value]) => ({ skillSlug: key.slice(6), confidence: value })),
          },
  });
}
