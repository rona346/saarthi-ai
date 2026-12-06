import "server-only";

import { and, asc, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { getVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentSkillEvidence,
  assessmentVersions,
  roadmapMilestones,
  roadmapTaskCompletions,
  roadmapTasks,
  roadmapVersions,
  skills,
  studentCareerGoals,
  studentRoadmaps,
  studentSelfReportedSkills,
} from "@/server/db/schema";
import { calculateStudentProgress, type ProgressInput } from "./calculate";
import { progressContractVersion, type StudentProgressResponse } from "./contract";

type Transaction = Parameters<
  Parameters<ReturnType<typeof getDatabase>["transaction"]>[0]
>[0];

// Saved plans and the skill catalog are small. Fail closed rather than report
// misleading partial totals if unexpected data exceeds this read limit.
const aggregateRowLimit = 256;
const version = progressContractVersion;

async function readRoadmap(
  tx: Transaction,
  ownerId: string,
): Promise<ProgressInput["roadmap"]> {
  const [current] = await tx
    .select({
      roleSlug: studentRoadmaps.targetRoleSlug,
      versionId: roadmapVersions.id,
      revision: roadmapVersions.revision,
    })
    .from(studentRoadmaps)
    .leftJoin(
      roadmapVersions,
      and(
        eq(roadmapVersions.ownerId, studentRoadmaps.ownerId),
        eq(roadmapVersions.roadmapId, studentRoadmaps.id),
      ),
    )
    .where(
      and(eq(studentRoadmaps.ownerId, ownerId), isNull(studentRoadmaps.archivedAt)),
    )
    .orderBy(desc(roadmapVersions.revision))
    .limit(1);
  if (!current) return null;
  if (current.versionId === null || current.revision === null)
    throw new Error("The active roadmap has no saved version.");

  const rows = await tx
    .select({
      milestoneId: roadmapMilestones.id,
      id: roadmapTasks.id,
      skillSlug: roadmapTasks.skillSlug,
      label: skills.label,
      completedTaskId: roadmapTaskCompletions.taskId,
      carriedFromTaskId: roadmapTaskCompletions.carriedFromTaskId,
    })
    .from(roadmapMilestones)
    .leftJoin(
      roadmapTasks,
      and(
        eq(roadmapTasks.ownerId, roadmapMilestones.ownerId),
        eq(roadmapTasks.versionId, roadmapMilestones.versionId),
        eq(roadmapTasks.milestoneId, roadmapMilestones.id),
      ),
    )
    .leftJoin(skills, eq(skills.slug, roadmapTasks.skillSlug))
    .leftJoin(
      roadmapTaskCompletions,
      and(
        eq(roadmapTaskCompletions.ownerId, roadmapTasks.ownerId),
        eq(roadmapTaskCompletions.taskId, roadmapTasks.id),
      ),
    )
    .where(
      and(
        eq(roadmapMilestones.ownerId, ownerId),
        eq(roadmapMilestones.versionId, current.versionId),
      ),
    )
    .limit(aggregateRowLimit + 1);
  if (rows.length > aggregateRowLimit)
    throw new Error("The roadmap read limit was exceeded.");
  return {
    roleSlug: current.roleSlug,
    revision: current.revision,
    milestoneIds: [...new Set(rows.map(({ milestoneId }) => milestoneId))],
    tasks: rows.flatMap(
      ({ milestoneId, id, skillSlug, label, completedTaskId, carriedFromTaskId }) => {
        if (id === null || skillSlug === null || label === null) return [];
        const completion =
          completedTaskId === null
            ? null
            : carriedFromTaskId === null
              ? "recorded"
              : "carried-forward";
        return [{ id, skillSlug, label, milestoneId, completion }];
      },
    ),
  };
}

async function readAssessment(
  tx: Transaction,
  ownerId: string,
): Promise<Pick<ProgressInput, "attempts" | "latestEvidence">> {
  const submittedByOwner = and(
    eq(assessmentAttempts.userId, ownerId),
    isNotNull(assessmentAttempts.submittedAt),
  );
  const newestFirst = [
    desc(assessmentAttempts.submittedAt),
    desc(assessmentAttempts.attemptNumber),
    desc(assessmentAttempts.id),
  ];
  const [latest] = await tx
    .select({
      id: assessmentAttempts.id,
      version: {
        id: assessmentVersions.id,
        number: assessmentVersions.version,
        roleSlug: assessmentVersions.roleSlug,
      },
      maxPoints: assessmentAttempts.maxPoints,
    })
    .from(assessmentAttempts)
    .innerJoin(
      assessmentVersions,
      eq(assessmentVersions.id, assessmentAttempts.versionId),
    )
    .where(submittedByOwner)
    .orderBy(...newestFirst)
    .limit(1);
  if (!latest || latest.maxPoints === null) return { attempts: [], latestEvidence: [] };

  const rows = await tx
    .select({
      attemptNumber: assessmentAttempts.attemptNumber,
      submittedAt: assessmentAttempts.submittedAt,
      awardedPoints: assessmentAttempts.totalPoints,
      maxPoints: assessmentAttempts.maxPoints,
    })
    .from(assessmentAttempts)
    .where(
      and(
        submittedByOwner,
        eq(assessmentAttempts.versionId, latest.version.id),
        eq(assessmentAttempts.maxPoints, latest.maxPoints),
      ),
    )
    .orderBy(...newestFirst)
    .limit(2);
  const latestEvidence = await tx
    .select({
      skillSlug: skills.slug,
      label: skills.label,
      awardedPoints: assessmentSkillEvidence.awardedPoints,
      maxPoints: assessmentSkillEvidence.maxPoints,
      questionCount: assessmentSkillEvidence.questionCount,
    })
    .from(assessmentSkillEvidence)
    .innerJoin(
      assessmentAttempts,
      eq(assessmentAttempts.id, assessmentSkillEvidence.attemptId),
    )
    .innerJoin(skills, eq(skills.slug, assessmentSkillEvidence.skillSlug))
    .where(and(submittedByOwner, eq(assessmentAttempts.id, latest.id)))
    .limit(aggregateRowLimit + 1);
  if (latestEvidence.length > aggregateRowLimit)
    throw new Error("The assessment evidence read limit was exceeded.");
  const attempts = rows.map(
    ({ attemptNumber, submittedAt, awardedPoints, maxPoints }) => {
      if (submittedAt === null || awardedPoints === null || maxPoints === null)
        throw new Error("A submitted attempt has incomplete scoring.");
      return {
        version: latest.version,
        attemptNumber,
        submittedAt,
        awardedPoints,
        maxPoints,
      };
    },
  );
  return { attempts, latestEvidence };
}

export async function getStudentProgress(): Promise<StudentProgressResponse> {
  try {
    const student = await getVerifiedStudent();
    if (!student) return { version, status: "unauthorized" };
    const ownerId = student.id;

    const progress = await getDatabase().transaction(
      async (tx) => {
        const [goal] = await tx
          .select({ roleSlug: studentCareerGoals.roleSlug })
          .from(studentCareerGoals)
          .where(eq(studentCareerGoals.userId, ownerId))
          .limit(1);
        const selfReported = await tx
          .select({
            skillSlug: skills.slug,
            label: skills.label,
            confidence: studentSelfReportedSkills.confidence,
          })
          .from(studentSelfReportedSkills)
          .innerJoin(skills, eq(skills.slug, studentSelfReportedSkills.skillSlug))
          .where(eq(studentSelfReportedSkills.userId, ownerId))
          .orderBy(asc(skills.slug))
          .limit(aggregateRowLimit + 1);
        if (selfReported.length > aggregateRowLimit)
          throw new Error("The self-reported skill read limit was exceeded.");

        return calculateStudentProgress({
          savedGoal: goal?.roleSlug ?? null,
          selfReported,
          roadmap: await readRoadmap(tx, ownerId),
          ...(await readAssessment(tx, ownerId)),
        });
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
    return { version, status: "ready", progress };
  } catch {
    return { version, status: "unavailable" };
  }
}
