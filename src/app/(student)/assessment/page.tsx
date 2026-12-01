import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { StartDiagnosticForm } from "@/features/assessment/assessment-forms";
import { AttemptHistory } from "@/features/assessment/result-components";
import { assessmentHome, attemptLimit } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

export const metadata: Metadata = { title: "Frontend diagnostic | Saarthi AI" };

async function DiagnosticHome() {
  const student = await requireVerifiedStudent();
  const data = await Promise.resolve()
    .then(() => assessmentHome(getDatabase(), student.id))
    .catch(() => null);
  if (!data)
    return (
      <Surface className="p-6">
        <p role="status">The diagnostic is temporarily unavailable. Try again later.</p>
      </Surface>
    );
  return (
    <>
      <Surface className="grid justify-items-start gap-4 p-6 sm:p-8">
        <p className="text-primary text-sm font-semibold">Skill assessment</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Frontend Developer diagnostic
        </h1>
        <p className="text-muted-foreground">
          Work through eight questions in HTML, CSS, JavaScript, and web accessibility.
          You’ll see the points you earned and which topics to practise.
        </p>
        <p className="text-muted-foreground text-sm">
          You can save one open draft and submit up to {attemptLimit} attempts per
          version. Retakes use the same questions, and submitted results stay in your
          history.
        </p>
        {data.active ? (
          <Button asChild className="h-11 px-4">
            <Link href={`/assessment/${data.active.id}`}>
              Resume attempt {data.active.attemptNumber}
            </Link>
          </Button>
        ) : !data.complete ? (
          <Button asChild className="h-11 px-4">
            <Link href="/onboarding">Complete onboarding</Link>
          </Button>
        ) : !data.eligible ? (
          <p>
            New attempts are available to students with the Frontend Developer target
            role. You can{" "}
            <Link href="/onboarding?step=2" className="text-primary underline">
              edit your career goal
            </Link>
            .
          </p>
        ) : data.used >= attemptLimit ? (
          <p className="font-medium">
            You’ve used all {attemptLimit} attempts for the current version.
          </p>
        ) : (
          <StartDiagnosticForm retake={data.used > 0} />
        )}
      </Surface>
      <Surface className="p-6 sm:p-8">
        <h2 className="text-xl font-semibold">Your assessment history</h2>
        <AttemptHistory attempts={data.history} />
      </Surface>
    </>
  );
}

export default function AssessmentPage() {
  return (
    <Suspense fallback={<p role="status">Loading your assessment history…</p>}>
      <DiagnosticHome />
    </Suspense>
  );
}
