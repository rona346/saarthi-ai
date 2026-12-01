import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { AttemptForm } from "@/features/assessment/assessment-forms";
import { ownedAssessment } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

export const metadata: Metadata = { title: "Diagnostic attempt | Saarthi AI" };

async function DiagnosticAttempt({ params }: PageProps<"/assessment/[attemptId]">) {
  const student = await requireVerifiedStudent();
  const { attemptId } = await params;
  const attempt = await ownedAssessment(getDatabase(), student.id, attemptId, "draft");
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

export default function AssessmentAttemptPage(
  props: PageProps<"/assessment/[attemptId]">,
) {
  return (
    <Suspense fallback={<p role="status">Loading your attempt…</p>}>
      <DiagnosticAttempt {...props} />
    </Suspense>
  );
}
