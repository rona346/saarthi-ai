import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Surface } from "@/components/ui/surface";
import { AssessmentDate } from "@/features/assessment/result-components";
import { roadmapTaskAnchor } from "@/features/roadmap/skill-sequence-view";
import type {
  InsightSection,
  LearningActivity,
  NextStep,
} from "@/server/progress/insights-contract";

const actionLabels = {
  "review-roadmap": "Review my roadmap",
  "continue-task": "Open my next task",
  "gather-evidence": "Open assessments",
  "tutor-practice": "Open Tutor practice",
  "preview-roadmap": "Preview my roadmap",
} satisfies Record<NextStep["kind"], string>;

function activityText(event: LearningActivity) {
  switch (event.kind) {
    case "diagnostic-submitted":
      return `Submitted a ${event.roleLabel} diagnostic`;
    case "roadmap-saved":
      return `Saved ${event.roleLabel} roadmap · Revision ${event.revision}`;
    case "task-completed":
      return `Marked a task complete · ${event.skillLabel}`;
  }
}

export function ProgressNextStep({
  nextStep,
}: {
  nextStep?: InsightSection<NextStep>;
}) {
  return (
    <Surface className="border-primary/20 grid justify-items-start gap-3 p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Recommended Next Step</h2>
      {!nextStep ? (
        <p role="status" className="text-muted-foreground">
          Loading your recommended next step…
        </p>
      ) : nextStep.status === "ready" ? (
        <>
          <p className="text-muted-foreground">{nextStep.value.explanation}</p>
          <Button asChild className="h-11 w-fit px-4">
            <Link
              href={
                nextStep.value.kind === "continue-task"
                  ? `${nextStep.value.href}#${roadmapTaskAnchor(nextStep.value.taskKey)}`
                  : nextStep.value.href
              }
            >
              {actionLabels[nextStep.value.kind]}
            </Link>
          </Button>
        </>
      ) : nextStep.status === "unavailable" ? (
        <p role="status">
          Your next step couldn’t be loaded. Refresh this page to try again.
        </p>
      ) : (
        <p className="text-muted-foreground">
          There’s no recommended next step for your current learning information.
        </p>
      )}
    </Surface>
  );
}

export function ProgressActivity({
  activity,
}: {
  activity?: InsightSection<LearningActivity[]>;
}) {
  return (
    <Surface className="grid gap-3 p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Recent Learning Activity</h2>
      {!activity ? (
        <p role="status" className="text-muted-foreground">
          Loading your recent activity…
        </p>
      ) : activity.status === "ready" ? (
        <ol className="divide-border divide-y">
          {activity.value.map((event, index) => (
            <li
              key={index}
              className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2"
            >
              <span className="min-w-0 wrap-break-word">{activityText(event)}</span>
              <span className="text-muted-foreground text-sm">
                <AssessmentDate value={new Date(event.occurredAt)} />
              </span>
            </li>
          ))}
        </ol>
      ) : activity.status === "unavailable" ? (
        <p role="status">
          Recent activity couldn’t be loaded. Refresh this page to try again.
        </p>
      ) : (
        <p className="text-muted-foreground">
          Your saved roadmap revisions, submitted diagnostics, and task completions will
          appear here.
        </p>
      )}
    </Surface>
  );
}
