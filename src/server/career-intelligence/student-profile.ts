import "server-only";

import { readLatestSubmittedAssessmentEvidence } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { readStudentOnboardingInputs } from "@/server/onboarding/store";

export async function getStudentIntelligenceProfile() {
  const student = await requireVerifiedStudent();

  return getDatabase().transaction(
    async (tx) => {
      const { profile, targetRole, interests, ratings } =
        await readStudentOnboardingInputs(tx, student.id);
      const diagnostic = await readLatestSubmittedAssessmentEvidence(tx, student.id);

      return {
        academicBackground: profile
          ? {
              educationLevel: profile.educationLevel,
              program: profile.program,
              academicStatus: profile.academicStatus,
            }
          : null,
        onboarding: {
          completedStep: profile?.completedStep ?? 0,
          skillsSkipped: profile?.skillsSkipped ?? null,
        },
        careerInterests: interests,
        targetRole: targetRole ?? null,
        selfReportedSkills: ratings.map(({ skillSlug, confidence }) => ({
          source: "self-reported" as const,
          skillSlug,
          confidence,
        })),
        verifiedDiagnostic: diagnostic && {
          source: "assessment-verified" as const,
          assessmentVersion: { id: diagnostic.versionId, number: diagnostic.version },
          sourceRole: diagnostic.roleSlug,
          submittedAt: diagnostic.submittedAt,
          skills: diagnostic.skills.map(
            ({ skillSlug, awardedPoints, maxPoints, questionCount }) => ({
              skillSlug,
              awardedPoints,
              maxPoints,
              questionCount,
            }),
          ),
        },
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
