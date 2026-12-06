import "server-only";

import { and, count, eq } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { describeSkill } from "@/features/assessment/results-summary";
import { frontendDiagnostic } from "@/server/assessment/bank";
import {
  attemptLimit,
  readLatestSubmittedAssessmentEvidence,
} from "@/server/assessment/store";
import { getVerifiedStudent } from "@/server/auth/session";
import { getCareerRoleDefinition } from "@/server/career-intelligence/role-catalog";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentVersions,
  studentCareerGoals,
  studentProfiles,
} from "@/server/db/schema";
import { getStudentActiveRoadmap } from "@/server/roadmap/persistence";
import { deriveSkillDevelopmentSequence } from "@/server/roadmap/skill-sequence-derive";
import { loadTutorWorkspace } from "@/server/tutor/context";
import { isTutorPracticeAvailable } from "@/server/tutor/practice";
import { practiceQuestionsFor } from "@/server/tutor/practice-questions";
import type { InsightSection, NextStep } from "./insights-contract";

export async function getStudentNextStep(): Promise<InsightSection<NextStep>> {
  try {
    const student = await getVerifiedStudent();
    if (!student) return { status: "unavailable" };

    const [active, { goal, diagnostic, canTakeDiagnostic }] = await Promise.all([
      getStudentActiveRoadmap(),
      getDatabase().transaction(
        async (tx) => {
          const [profile] = await tx
            .select({
              goal: studentCareerGoals.roleSlug,
              step: studentProfiles.completedStep,
            })
            .from(studentProfiles)
            .leftJoin(
              studentCareerGoals,
              eq(studentProfiles.userId, studentCareerGoals.userId),
            )
            .where(eq(studentProfiles.userId, student.id))
            .limit(1);
          const goal = profile?.goal ?? null;
          const diagnostic = await readLatestSubmittedAssessmentEvidence(
            tx,
            student.id,
          );
          if (goal !== frontendDiagnostic.role || profile?.step !== 3)
            return { goal, diagnostic, canTakeDiagnostic: false };

          const [version] = await tx
            .select({ id: assessmentVersions.id })
            .from(assessmentVersions)
            .where(eq(assessmentVersions.id, frontendDiagnostic.id))
            .limit(1);
          const [usage] = await tx
            .select({ used: count() })
            .from(assessmentAttempts)
            .where(
              and(
                eq(assessmentAttempts.userId, student.id),
                eq(assessmentAttempts.versionId, frontendDiagnostic.id),
              ),
            );
          return {
            goal,
            diagnostic,
            canTakeDiagnostic: Boolean(version) && usage.used < attemptLimit,
          };
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      ),
    ]);

    const role = goal ? getCareerRoleDefinition(goal) : undefined;
    if (active && role && active.preview.targetRole.slug !== role.roleSlug) {
      return {
        status: "ready",
        value: {
          kind: "review-roadmap",
          reason: "saved-goal-mismatch",
          basis: "saved-goal-and-active-roadmap",
          href: "/dashboard/roadmap?review=updates",
          explanation:
            "Your saved career goal and active roadmap cover different roles. Review the roadmap before continuing its tasks.",
        },
      };
    }
    if (!role) return { status: "no-data" };

    if (active) {
      const sequence = deriveSkillDevelopmentSequence(active.preview);
      if (sequence.status !== "ready") return { status: "unavailable" };
      const completed = new Set(active.completedTaskKeys);
      // M5 returns skills in stage order and references in saved order.
      const unfinished = sequence.sequence.skills
        .flatMap(({ taskReferences }) => taskReferences)
        .find(({ taskKey }) => !completed.has(taskKey));
      if (unfinished)
        return {
          status: "ready",
          value: {
            kind: "continue-task",
            reason: "first-unfinished-sequence-task",
            basis: "saved-roadmap-and-completion",
            href: "/dashboard/roadmap",
            taskKey: unfinished.taskKey,
            explanation:
              "Continue the first unfinished task in your saved learning sequence.",
          },
        };
    }

    const sameRole = diagnostic?.roleSlug === role.roleSlug ? diagnostic : null;
    if (
      canTakeDiagnostic &&
      (!diagnostic ||
        (sameRole &&
          sameRole.skills.every(
            (skill) => describeSkill(skill).status === "Limited evidence",
          )))
    ) {
      return {
        status: "ready",
        value: {
          kind: "gather-evidence",
          reason: diagnostic ? "limited-diagnostic-sample" : "no-submitted-diagnostic",
          basis: "diagnostic-history",
          href: "/assessment",
          explanation: diagnostic
            ? "Your submitted diagnostic provides limited skill evidence. Open assessments to see an available attempt."
            : "You have no submitted diagnostic yet. Open assessments to get a first sample of your skills.",
        },
      };
    }

    if (isTutorPracticeAvailable()) {
      const workspace = await loadTutorWorkspace();
      if (workspace.ok) {
        const eligibleTopics = workspace.choices.filter(
          ({ target, context }) =>
            target.kind === "skill" &&
            role.skills.some(({ skillSlug }) => skillSlug === context.skillSlug) &&
            practiceQuestionsFor(context.skillSlug).length > 0,
        );
        const priorities = new Set(
          sameRole?.skills
            .filter((skill) => describeSkill(skill).status === "Practice priority")
            .map(({ skillSlug }) => skillSlug),
        );
        const priority = eligibleTopics.find(({ context }) =>
          priorities.has(context.skillSlug),
        );
        const choice = priority ?? eligibleTopics[0];
        if (choice)
          return {
            status: "ready",
            value: {
              kind: "tutor-practice",
              reason: priority
                ? "assessed-practice-priority"
                : "eligible-reviewed-practice",
              basis: priority
                ? "same-role-assessed-evidence"
                : "verified-tutor-eligibility",
              href: "/dashboard/tutor",
              explanation: priority
                ? `Your diagnostic suggests practising ${choice.context.skillLabel}. Open Tutor and choose that topic.`
                : `Tutor has a reviewed practice question for ${choice.context.skillLabel}. Open Tutor and choose that topic.`,
            },
          };
      }
    }

    return active
      ? { status: "no-data" }
      : {
          status: "ready",
          value: {
            kind: "preview-roadmap",
            reason: "supported-goal-without-roadmap",
            basis: "saved-career-goal",
            href: "/dashboard/roadmap?preview=first",
            explanation: "Preview a learning roadmap for your saved career goal.",
          },
        };
  } catch (error) {
    unstable_rethrow(error);
    return { status: "unavailable" };
  }
}
