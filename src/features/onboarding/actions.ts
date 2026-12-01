"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { saveStudentOnboarding } from "@/server/onboarding/store";
import { parseOnboardingForm } from "./validation";

export async function saveOnboardingStep(
  _state: { error?: string },
  form: FormData,
): Promise<{ error?: string }> {
  const { id } = await requireVerifiedStudent();
  const parsed = parseOnboardingForm(form);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the fields and try again.",
    };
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
