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

async function StudentAccount() {
  const student = await requireVerifiedStudent();
  const progress = await readOnboardingProgress(getDatabase(), student.id).catch(
    () => null,
  );
  const onboardingAction =
    progress === 3
      ? "Edit profile"
      : progress === 0
        ? "Start onboarding"
        : "Resume onboarding";
  return (
    <Surface className="text-ink mx-auto mt-10 grid w-full max-w-lg justify-items-start gap-4 p-6 sm:p-8">
      <h1 className="text-3xl font-bold tracking-tight">Student account</h1>
      <p className="text-muted-foreground">Signed in as {student.name}.</p>
      <Button asChild variant="outline" className="h-11 px-4">
        <Link href="/dashboard">Student dashboard</Link>
      </Button>
      {progress === null ? (
        <p className="text-muted-foreground">
          Student profile is temporarily unavailable.
        </p>
      ) : (
        <Button asChild className="h-11 px-4">
          <Link href="/onboarding">{onboardingAction}</Link>
        </Button>
      )}
      {progress === 3 && (
        <Button asChild variant="outline" className="h-11 px-4">
          <Link href="/assessment">Skill assessment</Link>
        </Button>
      )}
      <SignOutButton />
    </Surface>
  );
}

export default function AccountPage() {
  return (
    <main className="bg-canvas min-h-dvh px-5 py-6 sm:px-8">
      <Wordmark />
      <Suspense fallback={<p className="mt-8 text-center">Checking your session…</p>}>
        <StudentAccount />
      </Suspense>
    </main>
  );
}
