import "server-only";

import { describeSkill } from "@/features/assessment/results-summary";
import { careerRoleCatalogV1, getCareerRoleDefinition } from "./role-catalog";
import { getStudentIntelligenceProfile } from "./student-profile";

type StudentProfile = Awaited<ReturnType<typeof getStudentIntelligenceProfile>>;
type CareerRole = NonNullable<ReturnType<typeof getCareerRoleDefinition>>;
type SkillClassification =
  | "demonstrated"
  | "self-reported-only"
  | "practice-priority"
  | "no-available-evidence"
  | "limited-assessment-evidence";

function classifySkill(
  assessment:
    NonNullable<StudentProfile["verifiedDiagnostic"]>["skills"][number] | null,
  hasSelfReport: boolean,
): SkillClassification {
  if (!assessment)
    return hasSelfReport ? "self-reported-only" : "no-available-evidence";

  switch (describeSkill(assessment).status) {
    case "Strength in this attempt":
      return "demonstrated";
    case "Practice priority":
      return "practice-priority";
    case "Limited evidence":
      return "limited-assessment-evidence";
  }
}

export function analyzeSkillGapsForProfile(profile: StudentProfile, role: CareerRole) {
  const diagnostic = profile.verifiedDiagnostic;
  const assessedSkills = new Map(
    diagnostic?.skills.map((skill) => [skill.skillSlug, skill]),
  );
  const selfReportedSkills = new Map(
    profile.selfReportedSkills.map((skill) => [skill.skillSlug, skill]),
  );

  return {
    catalogVersion: careerRoleCatalogV1.version,
    targetRole: { slug: role.roleSlug, label: role.label },
    diagnostic: diagnostic
      ? {
          source: diagnostic.source,
          assessmentVersion: diagnostic.assessmentVersion,
          sourceRole: diagnostic.sourceRole,
          submittedAt: diagnostic.submittedAt,
        }
      : null,
    skills: role.skills.map(({ skillSlug, priority, rationale, source }) => {
      const selfReportedEvidence = selfReportedSkills.get(skillSlug) ?? null;
      const assessmentEvidence = assessedSkills.get(skillSlug) ?? null;

      return {
        skillSlug,
        priority,
        rationale,
        rationaleSource: careerRoleCatalogV1.sources[source],
        classification: classifySkill(
          assessmentEvidence,
          selfReportedEvidence !== null,
        ),
        selfReportedEvidence,
        assessmentEvidence,
      };
    }),
  };
}

/** Role priorities are learning guidance. Classifications describe only the available evidence. */
export async function getStudentSkillGapAnalysis(targetRoleSlug: string) {
  const role = getCareerRoleDefinition(targetRoleSlug);
  if (!role) return null;

  // The profile service derives ownership from the verified session.
  return analyzeSkillGapsForProfile(await getStudentIntelligenceProfile(), role);
}
