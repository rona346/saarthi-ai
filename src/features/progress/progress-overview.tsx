import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge, Surface } from "@/components/ui/surface";
import { AssessmentDate } from "@/features/assessment/result-components";
import { confidenceLevels } from "@/features/onboarding/choices";
import { getCareerRoleDefinition } from "@/server/career-intelligence/role-catalog";
import type {
  ProgressCount,
  SkillProgress,
  StudentProgress,
} from "@/server/progress/contract";

const confidenceLabels = new Map(confidenceLevels);

function CompletionIndicator({
  count,
  unit,
}: {
  count: ProgressCount;
  unit: "tasks" | "milestones";
}) {
  if (count.total === 0)
    return <p className="text-muted-foreground">No {unit} in this roadmap.</p>;

  return (
    <div className="grid min-w-0 gap-2">
      <p className="font-semibold">
        {count.completed} of {count.total} {unit} completed
      </p>
      <progress
        aria-label={`Roadmap ${unit} completed`}
        max={count.total}
        value={count.completed}
        className="accent-primary h-2.5 w-full"
      />
    </div>
  );
}

function SkillEvidence({ skill }: { skill: SkillProgress }) {
  const { assessment, confidence, tasks } = skill;
  return (
    <li className="min-w-0 rounded-xl border border-emerald-950/10 p-4">
      <h3 className="font-semibold wrap-break-word">{skill.label}</h3>
      <dl className="mt-3 grid gap-3 text-sm">
        <div>
          <dt className="font-medium">Roadmap tasks</dt>
          <dd className="text-muted-foreground">
            {tasks
              ? `${tasks.completed} of ${tasks.total} tasks completed`
              : "No saved tasks for this skill."}
          </dd>
        </div>
        <div>
          <dt className="font-medium">Assessed evidence</dt>
          <dd className="text-muted-foreground">
            {assessment ? (
              <>
                <p>
                  {assessment.awardedPoints} of {assessment.maxPoints} points across{" "}
                  {assessment.questionCount}{" "}
                  {assessment.questionCount === 1 ? "question" : "questions"}.
                </p>
                {assessment.status === "limited-evidence" && (
                  <p>Limited evidence for this skill.</p>
                )}
                {assessment.roleRelevance === "different-role" && (
                  <p>
                    This assessment covered a different role from your current learning
                    goal.
                  </p>
                )}
              </>
            ) : (
              "No submitted evidence for this skill."
            )}
          </dd>
        </div>
        <div>
          <dt className="font-medium">Self-reported confidence</dt>
          <dd className="text-muted-foreground">
            {confidence
              ? `${confidence.rating} of ${confidence.maxRating} · ${confidenceLabels.get(confidence.rating)}`
              : "No confidence rating yet."}
          </dd>
        </div>
      </dl>
    </li>
  );
}

export function ProgressOverview({ progress }: { progress: StudentProgress }) {
  const { roadmap, assessment, skills } = progress;
  return (
    <>
      <div className="grid gap-5 xl:grid-cols-2">
        <Surface className="grid content-start gap-4 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">Roadmap overview</h2>
          <p className="text-muted-foreground text-sm">
            These counts reflect the tasks you marked complete on your current saved
            roadmap.
          </p>
          {roadmap.status === "ready" ? (
            <>
              <Badge>Active roadmap · Revision {roadmap.revision}</Badge>
              <div className="grid gap-4 sm:grid-cols-2">
                <CompletionIndicator count={roadmap.tasks} unit="tasks" />
                <CompletionIndicator count={roadmap.milestones} unit="milestones" />
              </div>
            </>
          ) : (
            <p>
              No active roadmap tasks yet. Open your roadmap to view or preview a plan.
            </p>
          )}
          <Button asChild variant="outline" className="h-11 w-fit px-4">
            <Link href="/dashboard/roadmap">Open my roadmap</Link>
          </Button>
        </Surface>

        <Surface className="grid content-start gap-4 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">Assessment evidence</h2>
          <p className="text-muted-foreground text-sm">
            Submitted points show what you demonstrated on a particular assessment.
          </p>
          {assessment.status === "ready" ? (
            <div className="grid gap-2">
              <p className="font-semibold">
                {getCareerRoleDefinition(assessment.version.roleSlug)?.label ??
                  "Diagnostic assessment"}{" "}
                · Version {assessment.version.number}
              </p>
              <p>
                {assessment.latest.awardedPoints} of {assessment.latest.maxPoints}{" "}
                points
              </p>
              <p className="text-muted-foreground text-sm">
                Submitted{" "}
                <AssessmentDate value={new Date(assessment.latest.submittedAt)} />
              </p>
              {assessment.comparison.status === "ready" ? (
                <p className="text-muted-foreground text-sm">
                  Previous comparable attempt:{" "}
                  {assessment.comparison.previous.awardedPoints} of{" "}
                  {assessment.comparison.previous.maxPoints} points.{" "}
                  {assessment.comparison.pointChange > 0 ? "+" : ""}
                  {assessment.comparison.pointChange} points since that attempt.
                </p>
              ) : (
                <p className="text-muted-foreground text-sm">
                  A trend needs two submitted attempts from the same version with the
                  same maximum points.
                </p>
              )}
            </div>
          ) : (
            <p>No submitted assessment evidence yet.</p>
          )}
          <Button asChild variant="outline" className="h-11 w-fit px-4">
            <Link href="/assessment">Open assessments</Link>
          </Button>
        </Surface>
      </div>

      <Surface className="grid gap-3 p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Skill-wise progress</h2>
        <p className="text-muted-foreground text-sm">
          Task counts show completed work. Assessment evidence shows what was sampled.
        </p>
        <p className="text-muted-foreground text-sm">
          Self-reported confidence comes from your profile, on a scale from 1 (just
          starting) to 4 (comfortable applying it).
        </p>
        {skills.status === "ready" ? (
          <ul className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-3">
            {skills.items.map((skill) => (
              <SkillEvidence key={skill.skillSlug} skill={skill} />
            ))}
          </ul>
        ) : (
          <p>No skill progress or confidence ratings to show yet.</p>
        )}
      </Surface>
    </>
  );
}
