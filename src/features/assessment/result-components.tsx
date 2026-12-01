import Link from "next/link";
import { Surface } from "@/components/ui/surface";
import type { assessmentHome } from "@/server/assessment/store";
import { describeSkill } from "./results-summary";

type History = Awaited<ReturnType<typeof assessmentHome>>["history"];

export function AssessmentDate({ value }: { value: Date }) {
  const date = value.toISOString().slice(0, 10);
  return <time dateTime={date}>{date}</time>;
}

export function AttemptHistory({ attempts }: { attempts: History }) {
  if (!attempts.length) {
    return (
      <p className="text-muted-foreground mt-2">
        Your saved drafts and submitted attempts will appear here.
      </p>
    );
  }
  return (
    <ul className="divide-border mt-2 divide-y">
      {attempts.map((attempt) => {
        const label = `Version ${attempt.version}, attempt ${attempt.attemptNumber}`;
        return (
          <li
            key={attempt.id}
            className="flex flex-wrap items-center justify-between gap-2 py-3"
          >
            <div>
              <p className="font-medium">{label}</p>
              <p className="text-muted-foreground text-sm">
                {attempt.submittedAt
                  ? `Submitted · ${attempt.totalPoints}/${attempt.maxPoints} points · `
                  : "Draft started · "}
                <AssessmentDate value={attempt.submittedAt ?? attempt.startedAt} />
              </p>
            </div>
            <Link
              href={
                attempt.submittedAt
                  ? `/assessment/results/${attempt.id}`
                  : `/assessment/${attempt.id}`
              }
              aria-label={`${attempt.submittedAt ? "View results for" : "Resume"} ${label}`}
              className="text-primary inline-flex min-h-11 items-center text-sm font-semibold underline"
            >
              {attempt.submittedAt ? "View results" : "Resume draft"}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function VerifiedSkillEvidence({
  evidence,
}: {
  evidence: readonly {
    skillSlug: string;
    skill: string;
    awardedPoints: number;
    maxPoints: number;
    questionCount: number;
  }[];
}) {
  return (
    <Surface className="grid gap-3 p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Verified assessment evidence</h2>
      <p className="text-muted-foreground text-sm">
        These observations cover the questions in this attempt. Self-reported skills are
        recorded separately.
      </p>
      {evidence.length === 0 ? (
        <p className="text-muted-foreground">
          Skill evidence will appear after you submit a diagnostic.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {evidence.map((item) => {
            const { status, practice } = describeSkill(item);
            return (
              <li
                key={item.skillSlug}
                className="border-border grid content-start gap-2 rounded-xl border p-4"
              >
                <h3 className="font-semibold">{item.skill}</h3>
                <p className="text-muted-foreground text-sm">
                  {item.awardedPoints}/{item.maxPoints} points across{" "}
                  {item.questionCount}{" "}
                  {item.questionCount === 1 ? "question" : "questions"}
                </p>
                <p
                  className={
                    practice
                      ? "text-ink text-sm font-semibold"
                      : "text-primary text-sm font-semibold"
                  }
                >
                  {status}
                </p>
                {practice && (
                  <p className="text-muted-foreground text-sm">{practice}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Surface>
  );
}
