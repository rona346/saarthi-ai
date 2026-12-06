"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { saveAssessment, startAssessment } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

type FormState = { error?: string; notice?: string; missingQuestionId?: string };

export async function startDiagnostic(): Promise<FormState> {
  const student = await requireVerifiedStudent();
  const result = await Promise.resolve()
    .then(() => startAssessment(getDatabase(), student.id))
    .catch(
      () =>
        ({
          ok: false,
          error: "The diagnostic is temporarily unavailable. Try again.",
        }) as const,
    );
  if (!result.ok) return { error: result.error };
  revalidatePath("/assessment");
  revalidatePath("/dashboard");
  redirect(`/assessment/${result.id}`);
}

export async function saveDiagnostic(
  _state: FormState,
  form: FormData,
): Promise<FormState> {
  const student = await requireVerifiedStudent();
  const id = form.get("attemptId");
  const mode = form.get("mode");
  if (typeof id !== "string" || (mode !== "draft" && mode !== "submit")) {
    return { error: "Choose Save draft or Submit for scoring." };
  }
  const result = await Promise.resolve()
    .then(() => saveAssessment(getDatabase(), student.id, id, form, mode === "submit"))
    .catch(
      () =>
        ({
          ok: false,
          error:
            "We couldn’t confirm the save. Try again or check your assessment history.",
        }) as const,
    );
  if (!result.ok) {
    return "missingQuestionId" in result && typeof result.missingQuestionId === "string"
      ? { error: result.error, missingQuestionId: result.missingQuestionId }
      : { error: result.error };
  }
  revalidatePath("/assessment");
  revalidatePath("/dashboard");
  if (result.submitted) redirect(`/assessment/results/${id}`);
  return { notice: "Draft saved. You can return to this attempt later." };
}
