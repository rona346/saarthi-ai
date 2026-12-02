import { unstable_rethrow } from "next/navigation";
import { Badge, Surface } from "@/components/ui/surface";
import { reviewStudentInitialRoadmap } from "@/server/roadmap/initial-roadmap-review";
import { confirmInitialRoadmap } from "./actions";
import { InitialRoadmapForm } from "./initial-roadmap-form";

export async function loadInitialRoadmapPreview() {
  try {
    return await reviewStudentInitialRoadmap();
  } catch (error) {
    unstable_rethrow(error);
    return { status: "unavailable" } as const;
  }
}

export function InitialRoadmapPreview({
  review,
}: {
  review: Extract<
    Awaited<ReturnType<typeof loadInitialRoadmapPreview>>,
    { status: "ready" }
  >;
}) {
  const { preview, request } = review;
  async function confirmAction() {
    "use server";
    return confirmInitialRoadmap(request);
  }

  return (
    <div className="grid gap-5">
      <Surface
        id="overview"
        tabIndex={-1}
        className="grid scroll-mt-24 gap-3 p-5 sm:p-8"
      >
        <Badge>Unsaved preview</Badge>
        <h1 className="text-ink text-3xl font-bold tracking-tight">
          {preview.targetRole.label} roadmap
        </h1>
        <p className="text-muted-foreground">
          Review the milestones and tasks, then save the plan when you’re ready.
        </p>
      </Surface>
      {preview.milestones.map((milestone) => (
        <Surface key={milestone.id} className="grid gap-3 p-5 sm:p-6">
          <h2 className="text-xl font-semibold">
            {milestone.position}.{" "}
            {milestone.id === "core" ? "Core skills" : "Supporting skills"}
          </h2>
          <p className="text-muted-foreground text-sm">{milestone.goal}</p>
          <ol role="list" className="divide-border grid divide-y">
            {milestone.tasks.map((task) => (
              <li key={task.id} className="grid min-w-0 gap-2 py-4 last:pb-0">
                <h3 className="font-semibold wrap-break-word">
                  {task.position}. {task.objective}
                </h3>
                <p className="wrap-break-word">{task.activity}</p>
                <p className="text-sm font-semibold">Completion criteria</p>
                <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
                  {task.completionCriteria.map((criterion, index) => (
                    <li key={index}>{criterion}</li>
                  ))}
                </ul>
                <details className="text-muted-foreground text-sm">
                  <summary className="text-primary min-h-11 cursor-pointer py-3 font-semibold underline">
                    Why this task?
                  </summary>
                  <p>{task.explanation.roleRationale}</p>
                  <p>{task.explanation.evidenceReason}</p>
                </details>
              </li>
            ))}
          </ol>
        </Surface>
      ))}
      <Surface className="grid gap-3 p-5 sm:p-6">
        <h2 className="text-xl font-semibold">Save this roadmap</h2>
        <InitialRoadmapForm confirmAction={confirmAction} />
      </Surface>
    </div>
  );
}
