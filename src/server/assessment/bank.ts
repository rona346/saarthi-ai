import "server-only";

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { z } from "zod";
import type { QuestionPrompt } from "@/features/assessment/model";

export const frontendDiagnostic = {
  id: "frontend-v1",
  role: "frontend-developer",
  version: 1,
} as const;

const rubric = {
  id: z.string().min(1),
  label: z.string().min(1),
  accepted: z.array(z.string().min(1)).min(1),
  points: z.int().positive(),
  explanation: z.string().min(1),
};
const field = z.discriminatedUnion("type", [
  z.strictObject({
    ...rubric,
    type: z.literal("choice"),
    options: z
      .array(z.strictObject({ id: z.string().min(1), label: z.string().min(1) }))
      .min(1),
  }),
  z.strictObject({ ...rubric, type: z.literal("text") }),
]);
const question = z.strictObject({
  id: z.string().min(1),
  kind: z.enum(["mcq", "code", "practical"]),
  title: z.string().min(1),
  prompt: z.string().min(1),
  code: z.string().optional(),
  skill: z.string().min(1),
  fields: z.array(field).min(1),
});
const bankSchema = z.strictObject({
  id: z.literal(frontendDiagnostic.id),
  role: z.literal(frontendDiagnostic.role),
  version: z.literal(frontendDiagnostic.version),
  title: z.string().min(1),
  questions: z.array(question).min(1),
});
export type AssessmentBank = z.infer<typeof bankSchema>;
type PrivateQuestion = AssessmentBank["questions"][number];

export function getBank(id: string): AssessmentBank | null {
  const path = process.env.SAARTHI_FRONTEND_BANK_PATH;
  if (id !== frontendDiagnostic.id || !path || !isAbsolute(path)) return null;
  try {
    const artifact: unknown = JSON.parse(readFileSync(path, "utf8"));
    if (!bankSchema.safeParse(artifact).success) return null;
    // Keep the parsed JSON member order for the existing serialized fingerprint.
    return artifact as AssessmentBank;
  } catch {
    // The file path and the private payload must never reach application logs.
    return null;
  }
}

export function bankFingerprint(bank: AssessmentBank) {
  return createHash("sha256").update(JSON.stringify(bank)).digest("hex");
}

export function publicQuestions(bank: AssessmentBank): QuestionPrompt[] {
  return bank.questions.map(({ id, kind, title, prompt, code, fields }) => ({
    id,
    kind,
    title,
    prompt,
    code,
    fields: fields.map((field) =>
      field.type === "choice"
        ? {
            id: field.id,
            label: field.label,
            type: field.type,
            options: field.options.map(({ id, label }) => ({ id, label })),
          }
        : { id: field.id, label: field.label, type: field.type },
    ),
  }));
}

export const questionPoints = (question: PrivateQuestion) =>
  question.fields.reduce((total, field) => total + field.points, 0);
