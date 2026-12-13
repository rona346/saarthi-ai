import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { SignOutButton } from "@/features/auth/sign-out-button";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { readOnboardingProgress } from "@/server/onboarding/store";

export const metadata: Metadata = { title: "Student account | Saarthi AI" };

async function StudentAccount({ student }: { student: { id: string; name: string } }) {
  const progress = await Promise.resolve()
    .then(() => readOnboardingProgress(getDatabase(), student.id))
    .catch(() => null);
  const onboardingAction =
    progress === 3
      ? "Edit profile"
      : progress === 0
        ? "Start onboarding"
        : "Resume onboarding";
  return (
    <>
      <Surface className="grid gap-3 p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Profile</h2>
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground text-sm">Display name</dt>
            <dd className="font-medium wrap-break-word">{student.name}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground text-sm">Onboarding</dt>
            <dd className="font-medium">
              {progress === null ? (
                <p role="status" className="text-muted-foreground">
                  Student profile is temporarily unavailable.
                </p>
              ) : progress === 0 ? (
                "Not started"
              ) : progress === 3 ? (
                "Complete"
              ) : (
                "In progress"
              )}
            </dd>
          </div>
        </dl>
      </Surface>
      {progress !== null && (
        <Surface className="grid gap-3 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">Learning</h2>
          <div className="flex flex-wrap gap-3">
            <Button asChild className="h-11 px-4">
              <Link href="/onboarding">{onboardingAction}</Link>
            </Button>
            {progress === 3 && (
              <Button asChild variant="outline" className="h-11 px-4">
                <Link href="/assessment">Skill assessment</Link>
              </Button>
            )}
          </div>
        </Surface>
      )}
      <Surface className="grid justify-items-start gap-3 p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Session</h2>
        <SignOutButton />
      </Surface>
    </>
  );
}

async function AuthenticatedAccount() {
  const student = await requireVerifiedStudent();
  return (
    <main className="bg-canvas text-ink min-h-dvh px-5 py-6 sm:px-8">
      <div className="mx-auto grid max-w-3xl gap-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <Wordmark />
          <Link
            href="/dashboard"
            className="text-primary inline-flex min-h-11 items-center text-sm font-semibold underline"
          >
            Back to dashboard
          </Link>
        </header>
        <Surface className="grid gap-2 p-5 sm:p-8">
          <h1 className="text-3xl font-bold tracking-tight">Student account</h1>
          <p className="text-muted-foreground">Manage your profile and session.</p>
        </Surface>
        <Suspense
          fallback={
            <Surface className="p-5 sm:p-6">
              <p role="status">Checking your session…</p>
            </Surface>
          }
        >
          <StudentAccount student={student} />
        </Suspense>
      </div>
    </main>
  );
}

export default function AccountPage() {
  return (
    <Suspense
      fallback={
        <main className="bg-canvas text-ink min-h-dvh px-5 py-6 sm:px-8">
          <p role="status" className="mx-auto max-w-3xl">
            Checking your session…
          </p>
        </main>
      }
    >
      <AuthenticatedAccount />
    </Suspense>
  );
}
