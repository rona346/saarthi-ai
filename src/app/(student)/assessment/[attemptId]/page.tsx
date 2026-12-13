import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { AttemptForm } from "@/features/assessment/assessment-forms";
import { attemptIdSchema } from "@/server/assessment/evaluation";
import { ownedAssessment } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

export const metadata: Metadata = { title: "Diagnostic attempt | Saarthi AI" };

type AssessmentAttempt = Awaited<ReturnType<typeof ownedAssessment>>;

function DiagnosticAttempt({
  attempt,
  attemptId,
}: {
  attempt: AssessmentAttempt | undefined;
  attemptId: string;
}) {
  if (attempt === undefined) {
    return (
      <Surface className="grid gap-3 p-6">
        <h1 className="text-xl font-semibold">Attempt temporarily unavailable</h1>
        <p role="status">Your saved attempt couldn’t be loaded.</p>
        <div className="flex flex-wrap gap-3">
          <Button asChild variant="outline" className="h-11 px-4">
            <a href={`/assessment/${attemptId}`}>Try again</a>
          </Button>
          <Button asChild variant="outline" className="h-11 px-4">
            <Link href="/assessment">Back to assessments</Link>
          </Button>
        </div>
      </Surface>
    );
  }
  if (attempt?.state === "submitted") redirect(`/assessment/results/${attemptId}`);
  if (attempt?.state !== "form") notFound();
  return (
    <>
      <header className="grid gap-2">
        <p className="text-primary text-sm font-semibold">
          Version {attempt.version} · Attempt {attempt.attemptNumber}
        </p>
        <h1 className="text-3xl font-bold tracking-tight">{attempt.title}</h1>
        <p className="text-muted-foreground">
          Answer every part before submitting. You can save a partial draft and resume
          from your history.
        </p>
      </header>
      <AttemptForm
        id={attempt.id}
        questions={attempt.questions}
        answers={attempt.answers}
      />
    </>
  );
}

async function AssessmentAttemptContent({
  params,
}: {
  params: PageProps<"/assessment/[attemptId]">["params"];
}) {
  const student = await requireVerifiedStudent();
  const { attemptId } = await params;
  if (!attemptIdSchema.safeParse(attemptId).success) notFound();
  const attempt = await Promise.resolve()
    .then(() => ownedAssessment(getDatabase(), student.id, attemptId, "draft"))
    .catch((error: unknown) => {
      unstable_rethrow(error);
      return undefined;
    });
  if (attempt === null) notFound();
  if (attempt?.state === "submitted") redirect(`/assessment/results/${attemptId}`);
  if (attempt && attempt.state !== "form") notFound();
  return <DiagnosticAttempt attempt={attempt} attemptId={attemptId} />;
}

export default function AssessmentAttemptPage(
  props: PageProps<"/assessment/[attemptId]">,
) {
  return (
    <Suspense fallback={<p role="status">Loading your attempt…</p>}>
      <AssessmentAttemptContent params={props.params} />
    </Suspense>
  );
}
