import { Badge, Surface } from "@/components/ui/surface";
import type { RoadmapPreview } from "@/server/roadmap/contract";
import { deriveSkillDevelopmentSequence } from "@/server/roadmap/skill-sequence-derive";

const skillLabels = {
  html: "HTML",
  css: "CSS",
  javascript: "JavaScript",
  accessibility: "Accessibility",
  react: "React",
  git: "Git",
  sql: "SQL",
  python: "Python",
  wireframing: "Wireframing",
  "software-testing": "Software testing",
} satisfies Record<
  RoadmapPreview["milestones"][number]["tasks"][number]["skillSlug"],
  string
>;

export function roadmapTaskAnchor(taskKey: string) {
  return `roadmap-task-${taskKey}`;
}

export function SkillSequenceView({
  preview,
  completedTaskKeys,
}: {
  preview: RoadmapPreview;
  completedTaskKeys: ReadonlySet<string>;
}) {
  const result = deriveSkillDevelopmentSequence(preview);
  if (result.status === "unavailable") {
    return (
      <Surface
        role="region"
        aria-labelledby="skill-sequence-heading"
        className="grid gap-2 p-5 sm:p-6"
      >
        <h2
          id="skill-sequence-heading"
          tabIndex={-1}
          className="scroll-mt-24 text-xl font-semibold"
        >
          Skill development sequence
        </h2>
        <p className="text-muted-foreground text-sm">
          A suggested sequence is unavailable for this roadmap version. You can still
          follow the saved milestones below.
        </p>
      </Surface>
    );
  }

  const { stages, skills, dependencies } = result.sequence;
  const skillsBySlug = new Map(skills.map((skill) => [skill.skillSlug, skill]));
  const taskPositions = new Map(
    preview.milestones.flatMap(({ tasks }) =>
      tasks.map(({ id, position }) => [id, position] as const),
    ),
  );

  return (
    <Surface
      role="region"
      aria-labelledby="skill-sequence-heading"
      className="grid gap-5 p-5 sm:p-6"
    >
      <header className="grid gap-1">
        <h2
          id="skill-sequence-heading"
          tabIndex={-1}
          className="scroll-mt-24 text-xl font-semibold"
        >
          Skill development sequence
        </h2>
        <p className="text-muted-foreground text-sm">
          This is the suggested learning order. Skills in the same stage can be
          practised in parallel.
        </p>
      </header>
      <ol role="list" className="divide-border grid divide-y">
        {stages.map(({ position, skillSlugs }) => (
          <li key={position} className="grid min-w-0 gap-3 py-4 first:pt-0 last:pb-0">
            <h3 className="text-lg font-semibold">Stage {position}</h3>
            <ul role="list" className="grid gap-3 md:grid-cols-2">
              {skillSlugs.map((slug) => {
                // The validated sequence assigns each stage skill a skill entry.
                const skill = skillsBySlug.get(slug)!;
                const label = skillLabels[slug];
                return (
                  <li
                    key={slug}
                    className="border-border grid min-w-0 content-start gap-2 rounded-xl border p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="font-semibold">{label}</h4>
                      <Badge
                        className={
                          skill.priority === "supporting"
                            ? "bg-muted text-muted-foreground"
                            : undefined
                        }
                      >
                        {skill.priority === "core" ? "Core skill" : "Supporting skill"}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground text-sm wrap-break-word">
                      {skill.explanation}
                    </p>
                    <p className="text-sm">
                      <span className="font-semibold">Approximate practice time</span>
                      {" · "}
                      {skill.effort
                        ? `${skill.effort.minMinutes}–${skill.effort.maxMinutes} min`
                        : "Not estimated"}
                    </p>
                    {skill.effort && (
                      <p className="text-muted-foreground text-sm wrap-break-word">
                        {skill.effort.uncertainty}
                      </p>
                    )}
                    {dependencies
                      .filter(({ edge }) => edge.toSkillSlug === slug)
                      .map(({ edge, predecessorInSequence }) => (
                        <div key={edge.fromSkillSlug} className="grid gap-1 text-sm">
                          <p className="font-semibold">
                            {edge.kind === "recommended-before"
                              ? "Recommended first"
                              : "Activity prerequisite"}
                            {": "}
                            {skillLabels[edge.fromSkillSlug]}
                          </p>
                          <p className="text-muted-foreground wrap-break-word">
                            {edge.rationale}
                          </p>
                          {!predecessorInSequence && (
                            <p className="text-muted-foreground">
                              This earlier skill is outside this saved roadmap.
                            </p>
                          )}
                        </div>
                      ))}
                    <ul role="list" className="grid gap-1">
                      {skill.taskReferences.map(({ taskKey }) => {
                        const status = completedTaskKeys.has(taskKey)
                          ? "Completed"
                          : "Planned";
                        const number = taskPositions.get(taskKey);
                        return (
                          <li
                            key={taskKey}
                            className="flex flex-wrap items-center gap-x-3 text-sm"
                          >
                            <a
                              href={`#${roadmapTaskAnchor(taskKey)}`}
                              aria-label={`Task ${number}: ${label}, ${status}`}
                              className="text-primary inline-flex min-h-11 items-center font-semibold underline focus-visible:outline-2 focus-visible:outline-offset-2"
                            >
                              Task {number}
                            </a>
                            <span className="text-muted-foreground">{status}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </Surface>
  );
}
