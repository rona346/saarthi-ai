import "server-only";

import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { unstable_rethrow } from "next/navigation";
import { getVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentVersions,
  careerRoles,
  roadmapTaskCompletions,
  roadmapTasks,
  roadmapVersions,
  skills,
} from "@/server/db/schema";
import type { InsightSection, LearningActivity } from "./insights-contract";

const activityLimit = 25;

export async function getRecentLearningActivity(): Promise<
  InsightSection<LearningActivity[]>
> {
  try {
    const student = await getVerifiedStudent();
    if (!student) return { status: "unavailable" };
    const ownerId = student.id;
    const db = getDatabase();

    const submissions = db
      .select({
        kind: sql<LearningActivity["kind"]>`'diagnostic-submitted'::text`.as(
          "event_kind",
        ),
        occurredAt: assessmentAttempts.submittedAt,
        key: assessmentAttempts.id,
        label: careerRoles.label,
        revision: sql<number | null>`null::integer`.as("revision"),
      })
      .from(assessmentAttempts)
      .innerJoin(
        assessmentVersions,
        eq(assessmentAttempts.versionId, assessmentVersions.id),
      )
      .innerJoin(careerRoles, eq(assessmentVersions.roleSlug, careerRoles.slug))
      .where(
        and(
          eq(assessmentAttempts.userId, ownerId),
          isNotNull(assessmentAttempts.submittedAt),
        ),
      );
    const revisions = db
      .select({
        kind: sql<LearningActivity["kind"]>`'roadmap-saved'::text`.as("event_kind"),
        occurredAt: roadmapVersions.createdAt,
        key: roadmapVersions.id,
        label: roadmapVersions.targetRoleLabel,
        revision: roadmapVersions.revision,
      })
      .from(roadmapVersions)
      .where(eq(roadmapVersions.ownerId, ownerId));
    const completions = db
      .select({
        kind: sql<LearningActivity["kind"]>`'task-completed'::text`.as("event_kind"),
        occurredAt: roadmapTaskCompletions.completedAt,
        key: roadmapTaskCompletions.taskId,
        label: skills.label,
        revision: sql<number | null>`null::integer`.as("revision"),
      })
      .from(roadmapTaskCompletions)
      .innerJoin(
        roadmapTasks,
        and(
          eq(roadmapTasks.ownerId, roadmapTaskCompletions.ownerId),
          eq(roadmapTasks.id, roadmapTaskCompletions.taskId),
        ),
      )
      .innerJoin(skills, eq(roadmapTasks.skillSlug, skills.slug))
      .where(
        and(
          eq(roadmapTaskCompletions.ownerId, ownerId),
          isNull(roadmapTaskCompletions.carriedFromTaskId),
        ),
      );

    // PostgreSQL orders the original timestamps before the driver converts to milliseconds.
    const events = db
      .$with("learning_events")
      .as(submissions.unionAll(revisions).unionAll(completions));
    const rows = await db
      .with(events)
      .select()
      .from(events)
      .orderBy(desc(events.occurredAt), asc(events.kind), asc(events.key))
      .limit(activityLimit);

    const value = rows.map(
      ({ kind, occurredAt, label, revision }): LearningActivity => {
        if (!occurredAt) throw new Error("A learning event has no timestamp.");
        const date = occurredAt.toISOString();
        switch (kind) {
          case "diagnostic-submitted":
            return { kind: "diagnostic-submitted", occurredAt: date, roleLabel: label };
          case "roadmap-saved":
            if (revision === null) throw new Error("A roadmap save has no revision.");
            return {
              kind: "roadmap-saved",
              occurredAt: date,
              roleLabel: label,
              revision,
            };
          case "task-completed":
            return { kind: "task-completed", occurredAt: date, skillLabel: label };
        }
      },
    );
    return value.length ? { status: "ready", value } : { status: "no-data" };
  } catch (error) {
    unstable_rethrow(error);
    return { status: "unavailable" };
  }
}
