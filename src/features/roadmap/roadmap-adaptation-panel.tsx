import { randomUUID } from "node:crypto";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Badge, Surface } from "@/components/ui/surface";
import { reviewStudentRoadmapAdaptation } from "@/server/roadmap/adaptation-service";
import type { RoadmapAdaptationDecision } from "@/server/roadmap/adaptation";
import type { RoadmapPreview } from "@/server/roadmap/contract";
import { confirmRoadmapRevision } from "./actions";
import { RoadmapAdaptationForm, RoadmapReviewAgain } from "./roadmap-adaptation-form";
import { roadmapTaskAnchor } from "./skill-sequence-view";

type Review =
  Awaited<ReturnType<typeof reviewStudentRoadmapAdaptation>> | { status: "error" };
type Task = RoadmapPreview["milestones"][number]["tasks"][number];
type TaskEvidence = Task["evidence"];
type SkillChange = Exclude<
  RoadmapAdaptationDecision,
  { status: "unavailable" }
>["skillChanges"][number];
type Proposal = Extract<Review, { status: "propose-revision" }>;

const reviewHref = "/dashboard/roadmap?review=updates#roadmap-adaptation";
const taskPurpose = {
  "gather-evidence": "Gather evidence",
  practice: "Practice",
  apply: "Apply the skill",
};
const changeLabels = {
  "task-purpose-changed": "Task purpose changed",
  "exercise-changed": "Exercise or criteria changed",
  "relative-order-changed": "Learning order changed",
};
const changeReasons = {
  "career-goal-changed": "Your saved career goal changed.",
  "new-same-role-evidence":
    "A newer diagnostic for this role changes the suggested work.",
  "learning-unchanged": "The available evidence currently points to the same work.",
  "insufficient-new-evidence":
    "The new evidence is insufficient to change this skill’s work.",
  "preserved-saved-order": "The saved learning order stays in place.",
};
const limitationLabels = {
  "no-assessment-evidence": "No submitted assessment evidence for this skill.",
  "single-question": "Only one question sampled this skill. The evidence is limited.",
  "different-role-diagnostic":
    "The result is from another role and is used as context only.",
};
const unavailableLabels = {
  "no-active-roadmap": "Roadmap updates are available once you have a saved roadmap.",
  "unsupported-goal":
    "Your saved career goal has no supported roadmap preview. Your current roadmap is still available.",
  "inputs-changed":
    "Your roadmap or evidence changed during review. Review again to see the latest information.",
  "incompatible-versions":
    "A review is unavailable for this version. Your saved roadmap is still available.",
  "invalid-preview":
    "We couldn’t review this roadmap version. Your saved plan is still available.",
  "sequence-unavailable":
    "The learning sequence is unavailable for this review. Your saved plan is still available.",
};

export async function loadRoadmapAdaptationReview(): Promise<Review> {
  try {
    return await reviewStudentRoadmapAdaptation();
  } catch (error) {
    unstable_rethrow(error);
    return { status: "error" };
  }
}

function displayName(slug: string) {
  if (["html", "css", "sql"].includes(slug)) return slug.toUpperCase();
  if (slug === "javascript") return "JavaScript";
  return slug.charAt(0).toUpperCase() + slug.slice(1).replaceAll("-", " ");
}

function Evidence({ evidence }: { evidence: TaskEvidence }) {
  const { assessment, selfReported, limitation } = evidence;
  const date = assessment?.submittedAt.slice(0, 10);
  return (
    <div className="text-muted-foreground grid gap-1">
      {assessment && (
        <p>
          Diagnostic v{assessment.assessmentVersion.number} ·{" "}
          {displayName(assessment.sourceRole)} · <time dateTime={date}>{date}</time> ·{" "}
          {assessment.questionCount}{" "}
          {assessment.questionCount === 1 ? "question" : "questions"}
        </p>
      )}
      {limitation && <p>{limitationLabels[limitation]}</p>}
      {selfReported && <p>Self-reported confidence · {selfReported.confidence}/4</p>}
    </div>
  );
}

function taskMap(preview: RoadmapPreview) {
  return new Map(
    preview.milestones.flatMap(({ tasks }) =>
      tasks.map((task) => [task.id, task] as const),
    ),
  );
}

function SkillChanges({
  changes,
  current,
  proposed,
}: {
  changes: readonly SkillChange[];
  current: ReadonlyMap<string, Task>;
  proposed: ReadonlyMap<string, Task>;
}) {
  if (!changes.length) return null;
  return (
    <ul role="list" className="grid gap-3 sm:grid-cols-2">
      {changes.map(
        ({ skillSlug, decision, reason, learningChanges, previous, candidate }) => (
          <li
            key={skillSlug}
            className="border-border grid min-w-0 content-start gap-2 rounded-xl border p-4 text-sm"
          >
            <h3 className="font-semibold">{displayName(skillSlug)}</h3>
            <p>{changeReasons[reason]}</p>
            {decision === "revise" && learningChanges.length > 0 && (
              <p className="text-muted-foreground">
                {learningChanges.map((change) => changeLabels[change]).join(" · ")}
              </p>
            )}
            {previous.map(({ taskKey, purpose, evidence }) => (
              <div key={`current-${taskKey}`}>
                <p className="font-medium wrap-break-word">
                  Current: {current.get(taskKey)?.objective ?? taskPurpose[purpose]}
                </p>
                <Evidence evidence={evidence} />
              </div>
            ))}
            {candidate.map(({ taskKey, evidence }) => {
              const task = decision === "revise" ? proposed.get(taskKey) : undefined;
              return (
                <div key={`reviewed-${taskKey}`}>
                  <p className="font-medium wrap-break-word">
                    {task
                      ? `Proposed: ${task.objective} · ${taskPurpose[task.purpose]}`
                      : "Evidence considered"}
                  </p>
                  {task && <p className="wrap-break-word">{task.activity}</p>}
                  <Evidence evidence={evidence} />
                </div>
              );
            })}
          </li>
        ),
      )}
    </ul>
  );
}

function SavedProgress({
  proposal,
  current,
  proposed,
}: {
  proposal: Proposal;
  current: ReadonlyMap<string, Task>;
  proposed: ReadonlyMap<string, Task>;
}) {
  const retained = [...current.values()].filter((task) => {
    const next = proposed.get(task.id);
    return (
      next?.objective === task.objective &&
      next.activity === task.activity &&
      JSON.stringify(next.completionCriteria) ===
        JSON.stringify(task.completionCriteria)
    );
  });
  const groups = [
    { label: "Tasks kept in the revised roadmap", keys: retained.map(({ id }) => id) },
    {
      label: "Saved completions that carry forward",
      keys: proposal.progress.eligibleTaskKeys,
    },
    {
      label: "Saved completions kept in history",
      keys: proposal.progress.historyOnlyTaskKeys,
    },
  ];
  return (
    <div className="grid gap-3 text-sm sm:grid-cols-3">
      {groups.map(({ label, keys }) => (
        <div key={label}>
          <h3 className="font-semibold">{label}</h3>
          {keys.length ? (
            <ul role="list" className="text-muted-foreground mt-1 grid gap-1">
              {keys.map((key) => (
                <li key={key} className="wrap-break-word">
                  {current.get(key)?.objective ?? "Saved task"}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground mt-1">None.</p>
          )}
        </div>
      ))}
    </div>
  );
}

export function RoadmapAdaptationPanel({
  active,
  review,
}: {
  active: { versionId: string; preview: RoadmapPreview } | null;
  review?: Review;
}) {
  const visibleReview =
    review?.status === "propose-revision" &&
    review.expectedCurrentVersionId !== active?.versionId
      ? ({ status: "unavailable", reason: "inputs-changed" } as const)
      : review;
  const proposal = visibleReview?.status === "propose-revision" ? visibleReview : null;
  const request = proposal && {
    expectedCurrentVersionId: proposal.expectedCurrentVersionId,
    comparisonToken: proposal.comparisonToken,
    requestId: randomUUID(),
  };

  // Next.js encodes the bound arguments in its server action closure. The form receives no raw review token.
  async function confirmAction() {
    "use server";
    return confirmRoadmapRevision(request);
  }

  const currentTasks = active ? taskMap(active.preview) : new Map<string, Task>();
  const proposedTasks = proposal
    ? taskMap(proposal.candidate)
    : new Map<string, Task>();
  return (
    <Surface
      id="roadmap-adaptation"
      tabIndex={-1}
      role="region"
      aria-labelledby="roadmap-adaptation-heading"
      className="grid scroll-mt-24 gap-4 p-5 sm:p-6"
    >
      <h2 id="roadmap-adaptation-heading" className="text-xl font-semibold">
        Roadmap updates
      </h2>
      {!active ? (
        <p className="text-muted-foreground">
          Roadmap updates are available once you have a saved roadmap.
        </p>
      ) : !visibleReview ? (
        <div className="grid justify-items-start gap-3">
          <p className="text-muted-foreground">
            Review whether your saved career goal or latest diagnostic suggests a change
            to your learning plan.
          </p>
          <Button asChild variant="outline" className="h-11 px-4">
            <Link href={reviewHref} prefetch={false}>
              Review roadmap updates
            </Link>
          </Button>
        </div>
      ) : (
        <>
          <div className="grid gap-4">
            {visibleReview.status === "error" ||
            visibleReview.status === "unavailable" ? (
              <div className="grid justify-items-start gap-3">
                <p role="status" className="text-muted-foreground">
                  {visibleReview.status === "error"
                    ? "We couldn’t review your roadmap. Your saved plan is still available."
                    : unavailableLabels[visibleReview.reason]}
                </p>
                <RoadmapReviewAgain />
              </div>
            ) : visibleReview.status === "keep" ? (
              <>
                <Badge>No revision needed</Badge>
                <p className="text-muted-foreground">
                  {visibleReview.reason === "all-tasks-complete"
                    ? "You completed all tasks in this saved roadmap."
                    : "Keep your current roadmap. The latest evidence does not change the suggested work."}
                </p>
                {visibleReview.nextWork && (
                  <a
                    className="text-primary inline-flex min-h-11 w-fit items-center font-semibold underline"
                    href={`#${roadmapTaskAnchor(visibleReview.nextWork.taskKeys[0])}`}
                  >
                    Go to the next suggested task
                  </a>
                )}
                <SkillChanges
                  changes={visibleReview.skillChanges}
                  current={currentTasks}
                  proposed={proposedTasks}
                />
              </>
            ) : (
              <>
                <Badge>Revision proposed</Badge>
                <p className="text-muted-foreground">
                  {visibleReview.reason === "career-goal-changed"
                    ? `Your saved goal is now ${visibleReview.candidate.targetRole.label}. Applying starts a roadmap for that role and archives your current plan.`
                    : "New evidence from a submitted diagnostic changes the suggested work for the skills below."}
                </p>
                <SkillChanges
                  changes={visibleReview.skillChanges}
                  current={currentTasks}
                  proposed={proposedTasks}
                />
                <SavedProgress
                  proposal={visibleReview}
                  current={currentTasks}
                  proposed={proposedTasks}
                />
              </>
            )}
          </div>
          <RoadmapAdaptationForm confirmAction={request ? confirmAction : undefined} />
        </>
      )}
    </Surface>
  );
}
