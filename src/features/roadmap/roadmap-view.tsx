import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge, Surface } from "@/components/ui/surface";
import type { RoadmapPreview } from "@/server/roadmap/contract";
import type { getStudentRoadmapHistory } from "@/server/roadmap/persistence";
import { roadmapTaskAnchor, SkillSequenceView } from "./skill-sequence-view";
import { TaskCompletionForm } from "./task-completion-form";

type Version = { id: string; revision: number; generatedAt: Date };

function RoadmapDate({ value }: { value: Date }) {
  const date = value.toISOString().slice(0, 10);
  return <time dateTime={date}>{date}</time>;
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
          Revision {version.revision} · Generated{" "}
          <RoadmapDate value={version.generatedAt} /> · Planning rules v
          {preview.planningVersion} · Role catalog v{preview.catalogVersion}
        </p>
        <p className="text-sm font-medium">
          {completed.size
            ? `${completed.size} of ${taskCount} tasks completed`
            : "No tasks marked complete yet."}
        </p>
        {mode !== "active" && (
          <p className="text-muted-foreground text-sm">Read-only roadmap history.</p>
        )}
      </Surface>
      <SkillSequenceView preview={preview} completedTaskKeys={completed} />
      {preview.milestones.map((milestone) => (
        <Surface key={milestone.id} className="grid min-w-0 gap-4 p-5 sm:p-6">
          <header>
            <h2 className="text-xl font-semibold">
              {milestone.position}.{" "}
              {milestone.id === "core" ? "Core skills" : "Supporting skills"}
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
                  <details className="text-muted-foreground text-sm">
                    <summary className="text-primary flex min-h-11 cursor-pointer items-center font-semibold underline">
                      Why this task?
                    </summary>
                    <p className="mb-1 wrap-break-word">
                      {task.explanation.roleRationale}
                    </p>
                    <p className="wrap-break-word">{task.explanation.evidenceReason}</p>
                  </details>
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
  currentId,
}: {
  versions: Awaited<ReturnType<typeof getStudentRoadmapHistory>>;
  currentId?: string;
}) {
  const previous = versions.filter(({ id }) => id !== currentId);
  return (
    <Surface className="grid gap-2 p-5 sm:p-6">
      <h2 className="text-xl font-semibold">Roadmap history</h2>
      {previous.length ? (
        <ul className="divide-border divide-y">
          {previous.map((version) => (
            <li
              key={version.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <Link
                href={`/dashboard/roadmap/${version.id}`}
                className="text-primary inline-flex min-h-11 items-center font-semibold underline"
              >
                {version.targetRoleLabel} · Revision {version.revision}
              </Link>
              <span className="text-muted-foreground text-sm">
                {version.archivedAt ? "Archived roadmap" : "Saved version"} ·{" "}
                <RoadmapDate value={version.generatedAt} />
              </span>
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
