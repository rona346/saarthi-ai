import "server-only";

import { careerRoleCatalogV1, getCareerRoleDefinition } from "./role-catalog";
import { analyzeSkillGapsForProfile } from "./skill-gap";
import { getStudentIntelligenceProfile } from "./student-profile";

type Profile = Awaited<ReturnType<typeof getStudentIntelligenceProfile>>;
type Role = NonNullable<ReturnType<typeof getCareerRoleDefinition>>;

function evaluateRole(profile: Profile, role: Role) {
  const gap = analyzeSkillGapsForProfile(profile, role);
  const coreSkills = gap.skills.filter(({ priority }) => priority === "core");
  const supportingSkills = gap.skills.filter(
    ({ priority }) => priority === "supporting",
  );
  const demonstrates = ({ classification }: (typeof gap.skills)[number]) =>
    classification === "demonstrated";
  const demonstratedCore = coreSkills.filter(demonstrates).length;
  const demonstratedSupporting = supportingSkills.filter(demonstrates).length;
  const diagnosticScope = !gap.diagnostic
    ? "no-submission"
    : gap.diagnostic.sourceRole === role.roleSlug
      ? "same-role"
      : "different-role";
  const statedGoal = profile.targetRole === role.roleSlug;
  const statedInterest = profile.careerInterests.includes(role.roleSlug);
  const sameRoleEvidence = diagnosticScope === "same-role";

  const uncertainty: string[] = [];
  if (diagnosticScope === "no-submission") {
    uncertainty.push("No submitted diagnostic is available.");
  } else if (diagnosticScope === "different-role") {
    uncertainty.push(
      "The submitted diagnostic was for a different role. Shared skills are context only.",
    );
  }
  if (coreSkills.some(({ assessmentEvidence }) => !assessmentEvidence)) {
    uncertainty.push("Some core skills have no assessment evidence in this profile.");
  }
  if (
    gap.skills.some(
      ({ classification }) => classification === "limited-assessment-evidence",
    )
  ) {
    uncertainty.push(
      "Single-question evidence is too limited to establish alignment for a skill.",
    );
  }
  if (sameRoleEvidence) {
    uncertainty.push(
      "This evaluation covers the latest submitted diagnostic and its questions.",
    );
  }

  // Academic context is deliberately narrow: other program labels may not identify a discipline.
  const academic = profile.academicBackground;
  const computingProgram =
    (academic?.educationLevel === "undergraduate" && academic.program === "BCA") ||
    (academic?.educationLevel === "postgraduate" && academic.program === "MCA");
  const computingRole =
    role.roleSlug === "frontend-developer" ||
    role.roleSlug === "backend-developer" ||
    role.roleSlug === "software-tester";

  const alignment =
    sameRoleEvidence && coreSkills.length > 0 && demonstratedCore === coreSkills.length
      ? {
          status: "strong-evidence-alignment" as const,
          reason:
            "The submitted diagnostic for this role demonstrated every core skill in the role catalog.",
        }
      : sameRoleEvidence && demonstratedCore + demonstratedSupporting > 0
        ? {
            status: "partial-evidence-alignment" as const,
            reason:
              "The submitted diagnostic for this role demonstrated some role skills. Full core alignment has not been established.",
          }
        : statedGoal || statedInterest
          ? {
              status: "interest-or-goal-alignment-limited-skill-evidence" as const,
              reason:
                "This role matches a stated goal or interest. Available skill evidence does not establish role alignment.",
            }
          : {
              status: "insufficient-evidence" as const,
              reason:
                "Available profile signals are insufficient to establish alignment with this role.",
            };

  return {
    ...gap,
    ...alignment,
    signals: {
      statedGoal,
      statedInterest,
      academicContext:
        computingProgram && computingRole
          ? {
              program: academic.program,
              academicStatus: academic.academicStatus,
              reason:
                "The reported computing program provides academic context for this software role.",
            }
          : null,
      selfReportedSkillSlugs: gap.skills
        .filter(({ selfReportedEvidence }) => selfReportedEvidence)
        .map(({ skillSlug }) => skillSlug),
    },
    coverage: {
      diagnosticScope,
      core: {
        total: coreSkills.length,
        observed: coreSkills.filter(({ assessmentEvidence }) => assessmentEvidence)
          .length,
        demonstratedInRole: sameRoleEvidence ? demonstratedCore : 0,
      },
      supporting: {
        total: supportingSkills.length,
        observed: supportingSkills.filter(
          ({ assessmentEvidence }) => assessmentEvidence,
        ).length,
        demonstratedInRole: sameRoleEvidence ? demonstratedSupporting : 0,
      },
    },
    uncertainty,
  };
}

/** Evaluates one catalog role or all catalog roles using one verified-session profile snapshot. */
export async function getStudentCareerSuitability(roleSlug?: string) {
  const role = roleSlug === undefined ? undefined : getCareerRoleDefinition(roleSlug);
  if (role === null) return null;

  const profile = await getStudentIntelligenceProfile();
  return (role ? [role] : careerRoleCatalogV1.roles).map((definition) =>
    evaluateRole(profile, definition),
  );
}
