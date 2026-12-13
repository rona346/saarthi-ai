import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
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
  student,
}: Pick<PageProps<"/onboarding">, "searchParams"> & {
  student: { id: string; name: string };
}) {
  const { step: requestedStep } = await searchParams;
  const requested =
    requestedStep === "1"
      ? 1
      : requestedStep === "2"
        ? 2
        : requestedStep === "3"
          ? 3
          : null;
  const data = await Promise.resolve()
    .then(() => loadStudentOnboarding(getDatabase(), student.id))
    .catch((error: unknown) => {
      unstable_rethrow(error);
      return null;
    });
  if (!data) {
    return (
      <Surface className="mx-auto mt-10 max-w-2xl p-6">
        <h1 className="text-ink text-2xl font-bold">Onboarding is unavailable</h1>
        <p role="status" className="text-muted-foreground mt-2">
          Your profile couldn’t be loaded. Please try again later.
        </p>
        <Button asChild variant="outline" className="mt-3 h-11 px-4">
          <a href={requested ? `/onboarding?step=${requested}` : "/onboarding"}>
            Try again
          </a>
        </Button>
      </Surface>
    );
  }
  const lastSaved = data.profile?.completedStep ?? 0;
  const available = nextOnboardingStep(lastSaved);
  const step: OnboardingStep =
    requested && requested <= available ? requested : lastSaved === 3 ? 1 : available;

  return (
    <Surface className="text-ink mx-auto my-8 w-full max-w-2xl p-5 sm:p-8">
      <p className="text-primary text-sm font-semibold">Step {step} of 3</p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">{steps[step - 1]}</h1>
      <p className="text-muted-foreground mt-2">
        Continue saves this step to your account. When you move between steps, you
        return to your saved values.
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
                    <span className="block text-xs font-medium">
                      Current step{id <= lastSaved ? " · Saved" : ""}
                    </span>
                  </span>
                ) : id <= available ? (
                  <Link
                    href={`/onboarding?step=${id}`}
                    className="text-primary block rounded-lg px-3 py-2 text-sm font-semibold underline"
                  >
                    {label}
                    <span className="block text-xs font-medium">
                      {id <= lastSaved ? "Saved" : "Available"}
                    </span>
                  </Link>
                ) : (
                  <span className="text-muted-foreground block px-3 py-2 text-sm">
                    {label}
                    <span className="block text-xs">Not yet available</span>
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

async function AuthenticatedOnboarding({
  searchParams,
}: Pick<PageProps<"/onboarding">, "searchParams">) {
  const student = await requireVerifiedStudent();
  return (
    <main className="bg-canvas min-h-dvh px-5 py-6 sm:px-8">
      <header className="mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3">
        <Wordmark />
        <Link
          href="/account"
          className="text-primary inline-flex min-h-11 items-center text-sm font-semibold underline"
        >
          Back to account
        </Link>
      </header>
      <Suspense
        fallback={
          <p role="status" className="mt-8 text-center">
            Loading your profile…
          </p>
        }
      >
        <StudentOnboarding searchParams={searchParams} student={student} />
      </Suspense>
    </main>
  );
}

export default function OnboardingPage(props: PageProps<"/onboarding">) {
  return (
    <Suspense
      fallback={
        <p role="status" className="mt-8 text-center">
          Loading your profile…
        </p>
      }
    >
      <AuthenticatedOnboarding searchParams={props.searchParams} />
    </Suspense>
  );
}
