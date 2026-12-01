import "server-only";

import { getStudentCareerSuitability } from "./career-suitability";
import type { careerRoleCatalogV1 } from "./role-catalog";

type Evaluation = NonNullable<
  Awaited<ReturnType<typeof getStudentCareerSuitability>>
>[number];
type Skill = Evaluation["skills"][number];
type CatalogSkill = (typeof careerRoleCatalogV1.roles)[number]["skills"][number];
type CoreSkillSlug = Extract<CatalogSkill, { priority: "core" }>["skillSlug"];
type Recommendation = "recommended" | "worth-exploring" | "insufficient-evidence";

const recommendationByStatus = {
  "strong-evidence-alignment": "recommended",
  "partial-evidence-alignment": "recommended",
  "interest-or-goal-alignment-limited-skill-evidence": "worth-exploring",
  "insufficient-evidence": "insufficient-evidence",
} as const satisfies Record<Evaluation["status"], Recommendation>;

const coreSkillExercises = {
  html: "Build a small form with meaningful headings, labels and a submit button.",
  css: "Style a card layout and check that it works at narrow and wide viewport sizes.",
  javascript:
    "Build a function that filters a list and verify its output for empty and populated inputs.",
  accessibility:
    "Navigate a form using only the keyboard and check that focus and control names are clear.",
  sql: "Join two sample tables and verify that a grouped count matches the source data.",
  wireframing:
    "Sketch two layouts for a common user task and compare the steps required in each.",
  "software-testing":
    "Write test cases for a form's valid, invalid and edge-case inputs, then record what happened.",
} satisfies Record<CoreSkillSlug, string>;

function evidenceLimitation(skill: Skill, sameRoleDiagnostic: boolean) {
  if (!skill.assessmentEvidence) return "no-assessment-evidence" as const;
  if (!sameRoleDiagnostic) return "different-role-diagnostic" as const;
  if (skill.classification === "limited-assessment-evidence")
    return "single-question" as const;
  return null;
}

function explainRecommendation(evaluation: Evaluation) {
  const sameRoleDiagnostic = evaluation.coverage.diagnosticScope === "same-role";
  const demonstratedSkillSlugs = evaluation.skills
    .filter(({ classification }) => classification === "demonstrated")
    .map(({ skillSlug }) => skillSlug);
  const gaps = evaluation.skills.map((skill) => ({
    skill,
    limitation: evidenceLimitation(skill, sameRoleDiagnostic),
    practicePriority:
      sameRoleDiagnostic && skill.classification === "practice-priority",
  }));
  const coreGaps = gaps.filter(
    ({ skill, limitation, practicePriority }) =>
      skill.priority === "core" && (limitation !== null || practicePriority),
  );

  return {
    ...evaluation,
    recommendation: recommendationByStatus[evaluation.status],
    explanation: {
      demonstratedSkillSlugs: sameRoleDiagnostic ? demonstratedSkillSlugs : [],
      sharedSkillsDemonstratedInAnotherRole: sameRoleDiagnostic
        ? []
        : demonstratedSkillSlugs,
      selfReportedSkillSlugs: evaluation.signals.selfReportedSkillSlugs,
      corePracticeSkillSlugs: coreGaps
        .filter(({ practicePriority }) => practicePriority)
        .map(({ skill }) => skill.skillSlug),
      evidenceLimitations: gaps.flatMap(({ skill, limitation }) =>
        limitation === null ? [] : [{ skillSlug: skill.skillSlug, limitation }],
      ),
    },
    nextSkillSuggestions: coreGaps.map(({ skill, practicePriority, limitation }) => ({
      skillSlug: skill.skillSlug,
      rationale: skill.rationale,
      action: practicePriority ? ("practice" as const) : ("gather-evidence" as const),
      limitation,
      exercise: coreSkillExercises[skill.skillSlug as CoreSkillSlug],
    })),
  };
}

/** Returns catalog-ordered recommendations for the verified student. */
export async function getStudentCareerRecommendations(roleSlug?: string) {
  const evaluations = await getStudentCareerSuitability(roleSlug);
  return evaluations?.map(explainRecommendation) ?? null;
}
