import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { Surface } from "@/components/ui/surface";
import { nextOnboardingStep, type OnboardingStep } from "@/features/onboarding/choices";
import { OnboardingForm } from "@/features/onboarding/onboarding-form";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { loadStudentOnboarding } from "@/server/onboarding/store";

export const metadata: Metadata = { title: "Student onboarding | Saarthi AI" };
const steps = [
  "Academic background",
  "Career direction",
  "Self-reported skills",
] as const;

async function StudentOnboarding({
  searchParams,
}: Pick<PageProps<"/onboarding">, "searchParams">) {
  const student = await requireVerifiedStudent();
  const { step: requestedStep } = await searchParams;
  const data = await loadStudentOnboarding(getDatabase(), student.id).catch(() => null);
  if (!data) {
    return (
      <Surface className="mx-auto mt-10 max-w-2xl p-6">
        <h1 className="text-ink text-2xl font-bold">Onboarding is unavailable</h1>
        <p className="text-muted-foreground mt-2">
          Your profile couldn’t be loaded. Please try again later.
        </p>
      </Surface>
    );
  }
  const lastSaved = data.profile?.completedStep ?? 0;
  const available = nextOnboardingStep(lastSaved);
  const requested =
    requestedStep === "1"
      ? 1
      : requestedStep === "2"
        ? 2
        : requestedStep === "3"
          ? 3
          : null;
  const step: OnboardingStep =
    requested && requested <= available ? requested : lastSaved === 3 ? 1 : available;

  return (
    <Surface className="text-ink mx-auto my-8 w-full max-w-2xl p-5 sm:p-8">
      <Link href="/account" className="text-primary text-sm font-semibold underline">
        Back to account
      </Link>
      <p className="text-primary mt-5 text-sm font-semibold">Step {step} of 3</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">{steps[step - 1]}</h1>
      <p className="text-muted-foreground mt-2">
        Each step saves to your account when you continue.
      </p>
      <nav aria-label="Onboarding steps" className="mt-5">
        <ol className="grid gap-2 sm:grid-cols-3">
          {steps.map((label, index) => {
            const id = index + 1;
            return (
              <li key={label}>
                {step === id ? (
                  <span
                    aria-current="step"
                    className="bg-mint text-forest block rounded-lg px-3 py-2 text-sm font-semibold"
                  >
                    {label}
                  </span>
                ) : id <= available ? (
                  <Link
                    href={`/onboarding?step=${id}`}
                    className="text-primary block rounded-lg px-3 py-2 text-sm font-semibold underline"
                  >
                    {label}
                  </Link>
                ) : (
                  <span className="text-muted-foreground block px-3 py-2 text-sm">
                    {label}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      <OnboardingForm key={step} step={step} data={data} />
    </Surface>
  );
}

export default function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  return (
    <main className="bg-canvas min-h-dvh px-5 py-6 sm:px-8">
      <Wordmark />
      <Suspense fallback={<p className="mt-8 text-center">Loading your profile…</p>}>
        <StudentOnboarding searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
