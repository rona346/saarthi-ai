"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { saveStudentOnboarding } from "@/server/onboarding/store";
import { parseOnboardingForm } from "./validation";

const feedbackFields = [
  "educationLevel",
  "program",
  "academicStatus",
  "interests",
  "targetRole",
  "ratings",
] as const;
export type OnboardingFeedbackField = (typeof feedbackFields)[number];
type OnboardingFormState = {
  error?: string;
  fieldErrors?: Partial<Record<OnboardingFeedbackField, string>>;
};

export async function saveOnboardingStep(
  _state: OnboardingFormState,
  form: FormData,
): Promise<OnboardingFormState> {
  const { id } = await requireVerifiedStudent();
  const parsed = parseOnboardingForm(form);
  if (!parsed.success) {
    const fieldErrors: NonNullable<OnboardingFormState["fieldErrors"]> = {};
    let error: string | undefined;
    for (const issue of parsed.error.issues) {
      const issueField = issue.path[0] === "selection" ? issue.path[1] : issue.path[0];
      const field = feedbackFields.find((name) => name === issueField);
      if (field) fieldErrors[field] ??= issue.message;
      else error ??= issue.message;
    }
    return { error, fieldErrors };
  }

  try {
    const result = await saveStudentOnboarding(getDatabase(), id, parsed.data);
    if (!result.ok) return { error: result.error };
  } catch {
    return {
      error:
        "We couldn’t save this step. Your previously saved progress is unchanged. Try again.",
    };
  }

  revalidatePath("/account");
  revalidatePath("/dashboard");
  revalidatePath("/onboarding");
  redirect(
    parsed.data.step === "1"
      ? "/onboarding?step=2"
      : parsed.data.step === "2"
        ? "/onboarding?step=3"
        : "/account",
  );
}
