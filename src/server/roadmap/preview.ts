import "server-only";

import { getStudentCareerRecommendations } from "@/server/career-intelligence/career-recommendations";
import {
  roadmapPlanningVersion,
  roadmapPreviewSchema,
  type RoadmapPreview,
} from "./contract";

type Recommendation = NonNullable<
  Awaited<ReturnType<typeof getStudentCareerRecommendations>>
>[number];
type Skill = Recommendation["skills"][number];
type Task = RoadmapPreview["milestones"][number]["tasks"][number];

const lessons = {
  html: [
    "Structure a form with semantic HTML.",
    "Apply semantic structure to a new signup form.",
    "Show a form with a heading, associated labels, and a submit control.",
  ],
  css: [
    "Build an adaptable layout.",
    "Style a new card layout and compare its behavior across screen sizes.",
    "Show the layout at two viewport widths with readable content.",
  ],
  javascript: [
    "Check how a function transforms input.",
    "Write a function that filters a new sample list and run it with different inputs.",
    "Record the expected and actual output for an empty and a populated list.",
  ],
  accessibility: [
    "Check keyboard access and control names.",
    "Run a keyboard-only check through a form with multiple controls.",
    "Record the tab order, visible focus, and accessible control names.",
  ],
  react: [
    "Compose a reusable interactive component.",
    "Build a list component with an empty state and a filter control.",
    "Show the empty and populated states and verify changing the filter updates the list.",
  ],
  git: [
    "Track and explain a small change.",
    "Make two small commits to a practice project and inspect their diff.",
    "Share the two commit messages and explain one change shown in the diff.",
  ],
  sql: [
    "Query and verify a result from related data.",
    "Join two sample tables, group the results, and compare a count with the source rows.",
    "Show the query and explain how a grouped count was checked.",
  ],
  python: [
    "Prepare a small dataset reproducibly.",
    "Write a script that cleans a sample table and reports row counts.",
    "Include the script and the before and after row counts.",
  ],
  wireframing: [
    "Compare two approaches to the same user task.",
    "Sketch two low-fidelity layouts and walk through the task in each.",
    "Show both layouts, the steps in each, and one reason for your preferred flow.",
  ],
  "software-testing": [
    "Write and run test cases for a defined behavior.",
    "Test a sample form with valid, invalid, and edge-case inputs.",
    "Record the input, expected outcome, and observed outcome for each case.",
  ],
} satisfies Record<
  Skill["skillSlug"],
  [objective: string, activity: string, completion: string]
>;

const limitedEvidenceReason = {
  "no-assessment-evidence":
    "Assessment evidence is unavailable for this skill. This task gives you a way to show what you can do.",
  "different-role-diagnostic":
    "The available assessment was for another role. Try a task in the context of your chosen role.",
  "single-question":
    "The diagnostic sampled this skill in one question. Use a practical example to add evidence.",
} satisfies Record<NonNullable<Task["evidence"]["limitation"]>, string>;

const milestoneGoals = {
  core: "Work through the core skills for your selected role.",
  supporting: "Extend your practice with skills that support the selected role.",
} as const;

function buildRoadmapPreview(recommendation: Recommendation): RoadmapPreview {
  const { targetRole, catalogVersion, diagnostic, explanation, nextSkillSuggestions } =
    recommendation;
  const limitations = new Map(
    explanation.evidenceLimitations.map(({ skillSlug, limitation }) => [
      skillSlug,
      limitation,
    ]),
  );
  const suggestions = new Map(
    nextSkillSuggestions.map((suggestion) => [suggestion.skillSlug, suggestion]),
  );
  let position = 0;

  const milestones = (["core", "supporting"] as const).flatMap((priority, index) => {
    const tasks = recommendation.skills
      .filter((skill) => skill.priority === priority)
      .map((skill): Omit<Task, "position"> => {
        const { skillSlug, assessmentEvidence, selfReportedEvidence } = skill;
        const limitation = limitations.get(skillSlug) ?? null;
        const purpose = limitation
          ? "gather-evidence"
          : skill.classification === "practice-priority"
            ? "practice"
            : "apply";
        const [objective, activity, completion] = lessons[skillSlug];
        const evidenceReason = limitation
          ? limitation === "no-assessment-evidence" && selfReportedEvidence
            ? "Your confidence rating is self-reported. Try this task to gather an example of your work."
            : limitedEvidenceReason[limitation]
          : purpose === "practice"
            ? "Your submitted diagnostic for this role identified this skill as a practice priority."
            : "You demonstrated this skill in a submitted diagnostic for this role. Apply it in a fresh example.";

        return {
          id: `${targetRole.slug}:${skillSlug}:${purpose}`,
          skillSlug,
          priority,
          purpose,
          status: "planned",
          objective,
          activity: suggestions.get(skillSlug)?.exercise ?? activity,
          completionCriteria: [completion],
          evidence: {
            assessment:
              diagnostic && assessmentEvidence
                ? {
                    ...diagnostic,
                    scope:
                      diagnostic.sourceRole === targetRole.slug
                        ? "same-role"
                        : "different-role",
                    awardedPoints: assessmentEvidence.awardedPoints,
                    maxPoints: assessmentEvidence.maxPoints,
                    questionCount: assessmentEvidence.questionCount,
                  }
                : null,
            selfReported: selfReportedEvidence
              ? {
                  source: selfReportedEvidence.source,
                  confidence: selfReportedEvidence.confidence,
                }
              : null,
            limitation,
          },
          explanation: {
            roleRationale: skill.rationale,
            source: skill.rationaleSource,
            evidenceReason,
          },
        };
      });

    if (!tasks.length) return [];

    // Keep the catalog's first core task as the foundation. Bring gaps forward after it.
    const [foundation, ...remaining] = tasks;
    const ordered =
      priority === "core"
        ? [
            foundation,
            ...remaining.sort(
              (a, b) => Number(a.purpose === "apply") - Number(b.purpose === "apply"),
            ),
          ]
        : tasks;

    return [
      {
        id: priority,
        position: index + 1,
        goal: milestoneGoals[priority],
        tasks: ordered.map((task) => ({ ...task, position: ++position })),
      },
    ];
  });

  return roadmapPreviewSchema.parse({
    targetRole: { ...targetRole, source: "saved-career-goal" },
    planningVersion: roadmapPlanningVersion,
    catalogVersion,
    milestones,
  });
}

export async function getStudentRoadmapPreview() {
  // M4 evaluates every supported role from one verified, owner-scoped profile snapshot.
  const recommendations = await getStudentCareerRecommendations();
  const goal = recommendations?.find(({ signals }) => signals.statedGoal);
  if (!goal) return { status: "no-supported-saved-goal" } as const;
  return { status: "ready", preview: buildRoadmapPreview(goal) } as const;
}
