import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Surface } from "@/components/ui/surface";
import {
  AssessmentDate,
  VerifiedSkillEvidence,
} from "@/features/assessment/result-components";
import { scoreChange } from "@/features/assessment/results-summary";
import { ownedAssessment } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";

export const metadata: Metadata = { title: "Diagnostic results | Saarthi AI" };

async function DiagnosticResults({
  params,
}: PageProps<"/assessment/results/[attemptId]">) {
  const student = await requireVerifiedStudent();
  const { attemptId } = await params;
  const attempt = await Promise.resolve()
    .then(() => ownedAssessment(getDatabase(), student.id, attemptId, "results"))
    .catch(() => undefined);
  if (attempt === undefined) {
    return (
      <Surface className="grid gap-3 p-6">
        <h1 className="text-xl font-semibold">Results temporarily unavailable</h1>
        <Link href="/assessment" className="text-primary underline">
          Back to assessment history
        </Link>
      </Surface>
    );
  }
  if (attempt?.state === "draft") redirect(`/assessment/${attemptId}`);
  if (attempt?.state !== "results") notFound();
  const previous = attempt.previous;
  const difference = previous ? scoreChange(attempt, previous) : null;
  const skillLabels = new Map(
    attempt.evidence.map((item) => [item.skillSlug, item.skill]),
  );
  return (
    <>
      <Surface className="grid gap-3 p-6 sm:p-8">
        <p className="text-primary text-sm font-semibold">
          Version {attempt.version} · Attempt {attempt.attemptNumber} ·{" "}
          <AssessmentDate value={attempt.submittedAt} />
        </p>
        <h1 className="text-3xl font-bold tracking-tight">{attempt.title} results</h1>
        <p className="text-2xl font-semibold">
          {attempt.totalPoints}/{attempt.maxPoints} points
        </p>
        {previous && (
          <div className="border-border grid gap-1 border-t pt-3">
            <p className="text-muted-foreground text-sm">
              Previous attempt {previous.attemptNumber} · {previous.totalPoints}/
              {previous.maxPoints} points
              {difference !== null &&
                (difference === 0
                  ? " · Same score"
                  : ` · ${difference > 0 ? "+" : "−"}${Math.abs(difference)} ${Math.abs(difference) === 1 ? "point" : "points"}`)}
            </p>
            <Link
              href={`/assessment/results/${previous.id}`}
              className="text-primary inline-flex min-h-11 w-fit items-center text-sm font-semibold underline"
            >
              View previous result
            </Link>
            <p className="text-muted-foreground text-sm">
              Retakes use the same questions. Compare scores as a record of practice.
            </p>
          </div>
        )}
      </Surface>
      <VerifiedSkillEvidence evidence={attempt.evidence} />
      <Surface className="grid gap-5 p-6 sm:p-8">
        <h2 className="text-xl font-semibold">Answer review</h2>
        <p className="text-muted-foreground text-sm">
          Review your responses and the points earned for each part. Use the skill
          evidence above to choose what to practise next.
        </p>
        {attempt.questions.map((question, index) => (
          <details key={question.id} className="border-border border-b pb-3">
            <summary className="min-h-11 cursor-pointer py-2 font-semibold">
              {index + 1}. {question.title} ·{" "}
              {question.feedback.reduce((total, field) => total + field.awarded, 0)}/
              {question.feedback.reduce((total, field) => total + field.maximum, 0)}
            </summary>
            <p className="text-muted-foreground text-sm">
              {skillLabels.get(question.skillSlug)}
            </p>
            <ul className="grid gap-3 py-2">
              {question.feedback.map((field) => (
                <li key={field.label} className="grid gap-1 text-sm">
                  <p className="font-medium">
                    {field.label} · {field.awarded}/{field.maximum} points
                  </p>
                  <p className="text-muted-foreground break-words">
                    Your answer: {field.answer}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        ))}
        <div className="flex flex-wrap gap-4">
          <Link
            href="/dashboard"
            className="text-primary inline-flex min-h-11 w-fit items-center font-semibold underline"
          >
            Go to dashboard
          </Link>
          <Link
            href="/assessment"
            className="text-primary inline-flex min-h-11 w-fit items-center font-semibold underline"
          >
            Back to assessment history
          </Link>
        </div>
      </Surface>
    </>
  );
}

export default function AssessmentResultsPage(
  props: PageProps<"/assessment/results/[attemptId]">,
) {
  return (
    <Suspense fallback={<p role="status">Loading your results…</p>}>
      <DiagnosticResults {...props} />
    </Suspense>
  );
}
