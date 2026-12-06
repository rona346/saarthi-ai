import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge, Surface } from "@/components/ui/surface";
import type { RoadmapPreview } from "@/server/roadmap/contract";
import type { getStudentRoadmapHistory } from "@/server/roadmap/persistence";
import { roadmapTaskAnchor, SkillSequenceView } from "./skill-sequence-view";
import { TaskCompletionForm } from "./task-completion-form";
import { RoadmapTaskExplanation } from "./task-explanation";

type Version = { id: string; revision: number; generatedAt: Date; createdAt: Date };
const milestoneLabels = { core: "Core skills", supporting: "Supporting skills" };
const roadmapDateFormat = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium",
  timeStyle: "medium",
  timeZone: "UTC",
});

function RoadmapDate({ value }: { value: Date }) {
  return (
    <time dateTime={value.toISOString()}>{roadmapDateFormat.format(value)} UTC</time>
  );
}

function RoadmapVersionDates({
  generatedAt,
  createdAt,
}: Pick<Version, "generatedAt" | "createdAt">) {
  return (
    <dl className="text-muted-foreground flex flex-wrap gap-x-5 gap-y-1 text-sm">
      <div>
        <dt className="inline font-medium">Generated:</dt>{" "}
        <dd className="inline">
          <RoadmapDate value={generatedAt} />
        </dd>
      </div>
      <div>
        <dt className="inline font-medium">Saved:</dt>{" "}
        <dd className="inline">
          <RoadmapDate value={createdAt} />
        </dd>
      </div>
    </dl>
  );
}

function RoadmapSectionLinks({
  milestones,
  active,
}: {
  milestones: RoadmapPreview["milestones"];
  active: boolean;
}) {
  const sections = [
    { id: "skill-sequence-heading", label: "Skill development sequence" },
    ...milestones.map(({ id }) => ({
      id: `roadmap-milestone-${id}`,
      label: milestoneLabels[id],
    })),
    ...(active
      ? [
          { id: "roadmap-adaptation", label: "Roadmap updates" },
          { id: "roadmap-history", label: "Roadmap history" },
        ]
      : []),
  ];
  return (
    <nav aria-label="Roadmap sections">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {sections.map(({ id, label }) => (
          <li key={id} className="min-w-0">
            <a
              href={`#${id}`}
              className="text-primary inline-flex min-h-11 items-center text-sm font-semibold underline"
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function RoadmapView({
  preview,
  version,
  completedTaskKeys,
  mode,
}: {
  preview: RoadmapPreview;
  version: Version;
  completedTaskKeys: readonly string[];
  mode: "active" | "history" | "archived";
}) {
  const completed = new Set(completedTaskKeys);
  const taskCount = preview.milestones.reduce(
    (total, { tasks }) => total + tasks.length,
    0,
  );
  return (
    <div className="grid gap-5">
      <Surface
        id="overview"
        tabIndex={-1}
        className="grid scroll-mt-24 gap-3 p-5 sm:p-8"
      >
        <Badge>
          {mode === "active"
            ? "Active roadmap"
            : mode === "archived"
              ? "Archived roadmap"
              : "Saved version"}
        </Badge>
        <h1 className="text-ink text-3xl font-bold tracking-tight">
          {preview.targetRole.label} roadmap
        </h1>
        <p className="text-muted-foreground text-sm">
          Revision {version.revision} · Planning rules v{preview.planningVersion} · Role
          catalog v{preview.catalogVersion}
        </p>
        <RoadmapVersionDates
          generatedAt={version.generatedAt}
          createdAt={version.createdAt}
        />
        <p className="text-sm font-medium">
          {completed.size
            ? `${completed.size} of ${taskCount} tasks completed`
            : "No tasks marked complete yet."}
        </p>
        {mode !== "active" && (
          <p className="text-muted-foreground text-sm">Read-only roadmap history.</p>
        )}
        <RoadmapSectionLinks
          milestones={preview.milestones}
          active={mode === "active"}
        />
      </Surface>
      <SkillSequenceView preview={preview} completedTaskKeys={completed} />
      {preview.milestones.map((milestone) => (
        <Surface key={milestone.id} className="grid min-w-0 gap-4 p-5 sm:p-6">
          <header>
            <h2
              id={`roadmap-milestone-${milestone.id}`}
              tabIndex={-1}
              className="scroll-mt-24 text-xl font-semibold"
            >
              {milestone.position}. {milestoneLabels[milestone.id]}
            </h2>
            <p className="text-muted-foreground mt-1 text-sm">{milestone.goal}</p>
          </header>
          <ol className="divide-border grid divide-y">
            {milestone.tasks.map((task) => {
              const done = completed.has(task.id);
              return (
                <li
                  key={task.id}
                  id={roadmapTaskAnchor(task.id)}
                  tabIndex={-1}
                  className="grid min-w-0 scroll-mt-24 gap-3 py-4 last:pb-0 focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h3 className="min-w-0 font-semibold wrap-break-word">
                      {task.position}. {task.objective}
                    </h3>
                    {mode !== "active" || !done ? (
                      <Badge
                        className={done ? undefined : "bg-muted text-muted-foreground"}
                      >
                        {done ? "Completed" : "Planned"}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="wrap-break-word">{task.activity}</p>
                  <div className="grid gap-1 text-sm">
                    <p className="font-semibold">Completion criteria</p>
                    <ol className="text-muted-foreground list-decimal space-y-1 pl-5">
                      {task.completionCriteria.map((criterion, index) => (
                        <li key={index} className="wrap-break-word">
                          {criterion}
                        </li>
                      ))}
                    </ol>
                  </div>
                  <RoadmapTaskExplanation
                    roleRationale={task.explanation.roleRationale}
                    evidenceReason={task.explanation.evidenceReason}
                  />
                  {mode === "active" && (
                    <TaskCompletionForm
                      key={version.id}
                      versionId={version.id}
                      taskKey={task.id}
                      objective={task.objective}
                      completed={done}
                    />
                  )}
                </li>
              );
            })}
          </ol>
        </Surface>
      ))}
    </div>
  );
}

export function RoadmapHistory({
  versions,
  currentVersion,
}: {
  versions: Awaited<ReturnType<typeof getStudentRoadmapHistory>>;
  currentVersion?: Version;
}) {
  const previous = versions.filter(({ id }) => id !== currentVersion?.id);
  return (
    <Surface className="grid gap-2 p-5 sm:p-6">
      <h2
        id="roadmap-history"
        tabIndex={-1}
        className="scroll-mt-24 text-xl font-semibold"
      >
        Roadmap history
      </h2>
      {currentVersion && (
        <p className="text-muted-foreground text-sm">
          Current active version: Revision {currentVersion.revision}
        </p>
      )}
      {previous.length ? (
        <ul className="divide-border divide-y">
          {previous.map((version) => (
            <li key={version.id} className="grid justify-items-start gap-1 py-2">
              <Link
                href={`/dashboard/roadmap/${version.id}`}
                className="text-primary inline-flex min-h-11 items-center font-semibold underline"
              >
                {version.targetRoleLabel} · Revision {version.revision}
              </Link>
              <span className="text-muted-foreground text-sm">
                {version.archivedAt ? "Archived roadmap" : "Previous version"}
              </span>
              <RoadmapVersionDates
                generatedAt={version.generatedAt}
                createdAt={version.createdAt}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-muted-foreground text-sm">No previous roadmap versions.</p>
      )}
    </Surface>
  );
}

export function RoadmapEmpty({
  supported,
  previewIssue,
}: {
  supported: boolean;
  previewIssue?: "stale" | "failed";
}) {
  return (
    <Surface
      id="overview"
      tabIndex={-1}
      className="grid scroll-mt-24 justify-items-start gap-3 p-5 sm:p-8"
    >
      <h1 className="text-ink text-3xl font-bold tracking-tight">Career roadmap</h1>
      <p className="text-muted-foreground">
        {previewIssue === "stale"
          ? "Your saved information changed while we generated the preview. Review a fresh preview to continue."
          : previewIssue === "failed"
            ? "We couldn’t generate your preview. Try again."
            : supported
              ? "There’s no saved roadmap for your career goal yet."
              : "Choose a supported career goal in your student profile to see a personalized roadmap when it’s saved."}
      </p>
      {previewIssue ? (
        <form method="get" action="/dashboard/roadmap">
          <input type="hidden" name="preview" value="first" />
          <Button type="submit" variant="outline" className="h-11 px-4">
            Try again
          </Button>
        </form>
      ) : supported ? (
        <Button asChild className="h-11 px-4">
          <Link href="/dashboard/roadmap?preview=first" prefetch={false}>
            Preview my roadmap
          </Link>
        </Button>
      ) : (
        <Button asChild variant="outline" className="h-11 px-4">
          <Link href="/onboarding?step=2">Review career goal</Link>
        </Button>
      )}
    </Surface>
  );
}
