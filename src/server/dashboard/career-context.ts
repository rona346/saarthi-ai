import "server-only";

import { and, desc, eq, isNotNull, isNull } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { getVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentVersions,
  careerRoles,
  roadmapVersions,
  studentCareerGoals,
  studentRoadmaps,
} from "@/server/db/schema";

export type CareerContext =
  | { status: "unavailable" }
  | {
      status: "ready";
      goalLabel: string | null;
      roadmap:
        | { status: "none" }
        | { status: "matches-goal" | "different-goal" | "no-goal"; roleLabel: string };
      diagnostic: {
        roleLabel: string;
        relation: "matches-goal" | "different-goal" | "no-goal";
      } | null;
    };

function goalRelation(goal: string | undefined, role: string) {
  if (!goal) return "no-goal";
  return goal === role ? "matches-goal" : "different-goal";
}

/** The attempt reference comes from the dashboard overview, not route input. */
export async function getDashboardCareerContext(
  attemptId?: string,
): Promise<CareerContext> {
  try {
    const student = await getVerifiedStudent();
    if (!student) return { status: "unavailable" };
    const ownerId = student.id;

    return await getDatabase().transaction(
      async (tx): Promise<CareerContext> => {
        const [goal] = await tx
          .select({ slug: careerRoles.slug, label: careerRoles.label })
          .from(studentCareerGoals)
          .innerJoin(careerRoles, eq(careerRoles.slug, studentCareerGoals.roleSlug))
          .where(eq(studentCareerGoals.userId, ownerId))
          .limit(1);
        const [roadmap] = await tx
          .select({
            role: studentRoadmaps.targetRoleSlug,
            label: roadmapVersions.targetRoleLabel,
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
            and(
              eq(studentRoadmaps.ownerId, ownerId),
              isNull(studentRoadmaps.archivedAt),
            ),
          )
          .orderBy(desc(roadmapVersions.revision))
          .limit(1);
        if (roadmap?.label === null) return { status: "unavailable" };

        const [diagnostic] = attemptId
          ? await tx
              .select({ slug: careerRoles.slug, label: careerRoles.label })
              .from(assessmentAttempts)
              .innerJoin(
                assessmentVersions,
                eq(assessmentVersions.id, assessmentAttempts.versionId),
              )
              .innerJoin(careerRoles, eq(careerRoles.slug, assessmentVersions.roleSlug))
              .where(
                and(
                  eq(assessmentAttempts.userId, ownerId),
                  eq(assessmentAttempts.id, attemptId),
                  isNotNull(assessmentAttempts.submittedAt),
                ),
              )
              .limit(1)
          : [];

        return {
          status: "ready",
          goalLabel: goal?.label ?? null,
          roadmap: roadmap?.label
            ? {
                status: goalRelation(goal?.slug, roadmap.role),
                roleLabel: roadmap.label,
              }
            : { status: "none" },
          diagnostic: diagnostic
            ? {
                roleLabel: diagnostic.label,
                relation: goalRelation(goal?.slug, diagnostic.slug),
              }
            : null,
        };
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    );
  } catch (error) {
    unstable_rethrow(error);
    return { status: "unavailable" };
  }
}
