import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { StartDiagnosticForm } from "@/features/assessment/assessment-forms";
import { AttemptHistory } from "@/features/assessment/result-components";
import { assessmentHome, attemptLimit } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

export const metadata: Metadata = { title: "Frontend diagnostic | Saarthi AI" };

async function DiagnosticHome({ student }: { student: { id: string; name: string } }) {
  const data = await Promise.resolve()
    .then(() => assessmentHome(getDatabase(), student.id))
    .catch((error: unknown) => {
      unstable_rethrow(error);
      return null;
    });
  if (!data)
    return (
      <Surface className="grid gap-3 p-6">
        <h1 className="text-xl font-semibold">Assessments temporarily unavailable</h1>
        <p role="status">Your assessment options couldn’t be loaded.</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="outline" className="h-11 px-4">
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Retry needs a fresh document request. */}
            <a href="/assessment">Try again</a>
          </Button>
          <Button asChild variant="outline" className="h-11 px-4">
            <Link href="/dashboard">Back to dashboard</Link>
          </Button>
        </div>
      </Surface>
    );
  return (
    <>
      <Surface className="grid justify-items-start gap-4 p-6 sm:p-8">
        <p className="text-primary text-sm font-semibold">Skill assessment</p>
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
          Frontend Developer diagnostic
        </h1>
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
          <>
            <p className="font-medium">
              You’ve used all {attemptLimit} attempts for the current version.
            </p>
            {data.history.some(({ submittedAt }) => submittedAt !== null) && (
              <Button asChild variant="outline" className="h-11 px-4">
                <a href="#assessment-history">Review assessment history</a>
              </Button>
            )}
          </>
        ) : (
          <StartDiagnosticForm retake={data.used > 0} />
        )}
        <p className="text-muted-foreground">
          Work through eight questions in HTML, CSS, JavaScript, and web accessibility.
          You’ll see the points you earned and which topics to practise.
        </p>
        <p className="text-muted-foreground text-sm">
          You can save one open draft and submit up to {attemptLimit} attempts per
          version. Retakes use the same questions, and submitted results stay in your
          history.
        </p>
      </Surface>
      <Surface className="p-6 sm:p-8">
        <h2
          id="assessment-history"
          tabIndex={-1}
          className="scroll-mt-6 text-xl font-semibold"
        >
          Assessment history
        </h2>
        <AttemptHistory attempts={data.history} />
      </Surface>
    </>
  );
}

export default async function AssessmentPage() {
  const student = await requireVerifiedStudent();
  return (
    <Suspense fallback={<p role="status">Loading your assessment options…</p>}>
      <DiagnosticHome student={student} />
    </Suspense>
  );
}
