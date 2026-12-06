import "server-only";

import { createHash } from "node:crypto";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  roadmapMilestones,
  roadmapTaskCompletions,
  roadmapTasks,
  roadmapVersions,
  studentRoadmaps,
} from "@/server/db/schema/roadmap";
import { studentCareerGoals, studentProfiles } from "@/server/db/schema/student";
import { roadmapPreviewSchema, type RoadmapPreview } from "./contract";
import { verifyInitialRoadmapReview } from "./initial-roadmap-review";
import { getStudentRoadmapPreview } from "./preview";

type Database = ReturnType<typeof getDatabase>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const uuid = z.uuid().transform((value) => value.toLowerCase());
const initialRequest = z.strictObject({ requestId: uuid });
const reviewedInitialRequest = initialRequest.extend({
  previewToken: z.string().regex(/^[0-9a-f]{64}$/),
});
const revisionRequest = initialRequest.extend({ expectedCurrentVersionId: uuid });
const adaptationRequest = revisionRequest.extend({
  comparisonToken: z.string().regex(/^[0-9a-f]{64}$/),
});
const completeTaskRequest = z.strictObject({
  versionId: uuid,
  taskKey: z.string().min(1),
});

type SaveRequest =
  | ({ kind: "initial" } & z.output<typeof initialRequest>)
  | ({ kind: "revision" } & z.output<typeof revisionRequest>);

const roadmapFields = {
  id: studentRoadmaps.id,
  targetRoleSlug: studentRoadmaps.targetRoleSlug,
  createdAt: studentRoadmaps.createdAt,
  archivedAt: studentRoadmaps.archivedAt,
};

const versionFields = {
  id: roadmapVersions.id,
  roadmapId: roadmapVersions.roadmapId,
  revision: roadmapVersions.revision,
  planningVersion: roadmapVersions.planningVersion,
  catalogVersion: roadmapVersions.catalogVersion,
  targetRoleLabel: roadmapVersions.targetRoleLabel,
  generatedAt: roadmapVersions.generatedAt,
  createdAt: roadmapVersions.createdAt,
};

const completionFields = {
  taskId: roadmapTaskCompletions.taskId,
  completedAt: roadmapTaskCompletions.completedAt,
  carriedFromTaskId: roadmapTaskCompletions.carriedFromTaskId,
};

const completionKey = [roadmapTaskCompletions.ownerId, roadmapTaskCompletions.taskId];

type SavedVersion = Pick<
  typeof roadmapVersions.$inferSelect,
  keyof typeof versionFields
>;

async function lockStudentProfile(tx: Transaction, ownerId: string) {
  const [profile] = await tx
    .select({ id: studentProfiles.userId })
    .from(studentProfiles)
    .where(eq(studentProfiles.userId, ownerId))
    .for("update");
  return profile;
}

async function readActiveRoadmap(tx: Transaction, ownerId: string) {
  const [roadmap] = await tx
    .select(roadmapFields)
    .from(studentRoadmaps)
    .where(
      and(eq(studentRoadmaps.ownerId, ownerId), isNull(studentRoadmaps.archivedAt)),
    )
    .limit(1);
  return roadmap;
}

async function readCurrentVersion(tx: Transaction, ownerId: string, roadmapId: string) {
  const [version] = await tx
    .select(versionFields)
    .from(roadmapVersions)
    .where(
      and(
        eq(roadmapVersions.ownerId, ownerId),
        eq(roadmapVersions.roadmapId, roadmapId),
      ),
    )
    .orderBy(desc(roadmapVersions.revision))
    .limit(1);
  return version;
}

async function readSaveRequest(
  db: Pick<Database, "select">,
  ownerId: string,
  requestId: string,
) {
  const [existing] = await db
    .select({ version: versionFields, contentHash: roadmapVersions.contentHash })
    .from(roadmapVersions)
    .where(
      and(
        eq(roadmapVersions.ownerId, ownerId),
        eq(roadmapVersions.saveRequestId, requestId),
      ),
    );
  return existing;
}

async function readRoadmapGoal(tx: Transaction, ownerId: string) {
  const [goal] = await tx
    .select({ slug: studentCareerGoals.roleSlug })
    .from(studentCareerGoals)
    .where(eq(studentCareerGoals.userId, ownerId));
  return goal?.slug;
}

async function readSavedRoadmap(
  tx: Transaction,
  ownerId: string,
  targetRoleSlug: string,
  version: SavedVersion,
) {
  const milestones = await tx
    .select({
      id: roadmapMilestones.id,
      milestoneKey: roadmapMilestones.milestoneKey,
      position: roadmapMilestones.position,
      goal: roadmapMilestones.goal,
    })
    .from(roadmapMilestones)
    .where(
      and(
        eq(roadmapMilestones.ownerId, ownerId),
        eq(roadmapMilestones.versionId, version.id),
      ),
    )
    .orderBy(asc(roadmapMilestones.position));
  const tasks = await tx
    .select({
      milestoneId: roadmapTasks.milestoneId,
      completedAt: roadmapTaskCompletions.completedAt,
      definition: {
        id: roadmapTasks.taskKey,
        skillSlug: roadmapTasks.skillSlug,
        purpose: roadmapTasks.purpose,
        objective: roadmapTasks.objective,
        activity: roadmapTasks.activity,
        completionCriteria: roadmapTasks.completionCriteria,
        evidence: roadmapTasks.evidence,
        explanation: roadmapTasks.explanation,
      },
    })
    .from(roadmapTasks)
    .leftJoin(
      roadmapTaskCompletions,
      and(
        eq(roadmapTaskCompletions.ownerId, roadmapTasks.ownerId),
        eq(roadmapTaskCompletions.taskId, roadmapTasks.id),
      ),
    )
    .where(
      and(eq(roadmapTasks.ownerId, ownerId), eq(roadmapTasks.versionId, version.id)),
    )
    .orderBy(asc(roadmapTasks.position));

  // Storage uses milestone-local positions. The Task 1 contract uses global positions.
  let position = 0;
  const preview = roadmapPreviewSchema.parse({
    targetRole: {
      slug: targetRoleSlug,
      label: version.targetRoleLabel,
      source: "saved-career-goal",
    },
    planningVersion: version.planningVersion,
    catalogVersion: version.catalogVersion,
    milestones: milestones.map((milestone) => ({
      id: milestone.milestoneKey,
      position: milestone.position,
      goal: milestone.goal,
      tasks: tasks
        .filter((task) => task.milestoneId === milestone.id)
        .map(({ definition }) => ({
          ...definition,
          priority: milestone.milestoneKey,
          position: ++position,
          status: "planned",
        })),
    })),
  });
  return {
    preview,
    completedTaskKeys: tasks.flatMap(({ completedAt, definition }) =>
      completedAt === null ? [] : [definition.id],
    ),
  };
}

async function carryForwardCompletions(
  tx: Transaction,
  ownerId: string,
  previousVersionId: string,
  newVersionId: string,
) {
  const previousTask = alias(roadmapTasks, "previous_roadmap_task");
  await tx
    .insert(roadmapTaskCompletions)
    .select(
      tx
        .select({
          ownerId: roadmapTasks.ownerId,
          taskId: roadmapTasks.id,
          completedAt: roadmapTaskCompletions.completedAt,
          carriedFromTaskId: previousTask.id,
        })
        .from(roadmapTasks)
        .innerJoin(
          previousTask,
          and(
            eq(previousTask.ownerId, roadmapTasks.ownerId),
            eq(previousTask.versionId, previousVersionId),
            eq(previousTask.taskKey, roadmapTasks.taskKey),
            // Both versions store the contract's trimmed objectives and criteria.
            eq(previousTask.objective, roadmapTasks.objective),
            eq(previousTask.completionCriteria, roadmapTasks.completionCriteria),
          ),
        )
        .innerJoin(
          roadmapTaskCompletions,
          and(
            eq(roadmapTaskCompletions.ownerId, previousTask.ownerId),
            eq(roadmapTaskCompletions.taskId, previousTask.id),
          ),
        )
        .where(
          and(
            eq(roadmapTasks.ownerId, ownerId),
            eq(roadmapTasks.versionId, newVersionId),
          ),
        ),
    )
    .onConflictDoNothing({ target: completionKey });
}

async function writeRoadmapVersion(
  tx: Transaction,
  ownerId: string,
  {
    active,
    current,
    preview,
    requestId,
    contentHash,
    generatedAt,
  }: {
    active: Awaited<ReturnType<typeof readActiveRoadmap>> | null;
    current: Awaited<ReturnType<typeof readCurrentVersion>> | null;
    preview: RoadmapPreview;
    requestId: string;
    contentHash: string;
    generatedAt: Date;
  },
) {
  let roadmapId = active?.id;
  let revision = current ? current.revision + 1 : 1;
  if (!active || active.targetRoleSlug !== preview.targetRole.slug) {
    if (active) {
      await tx
        .update(studentRoadmaps)
        .set({
          archivedAt: sql`greatest(${studentRoadmaps.createdAt}, clock_timestamp())`,
        })
        .where(
          and(
            eq(studentRoadmaps.ownerId, ownerId),
            eq(studentRoadmaps.id, active.id),
            isNull(studentRoadmaps.archivedAt),
          ),
        );
    }
    const [roadmap] = await tx
      .insert(studentRoadmaps)
      .values({
        ownerId,
        targetRoleSlug: preview.targetRole.slug,
        createdAt: sql`clock_timestamp()`,
      })
      .returning({ id: studentRoadmaps.id });
    roadmapId = roadmap.id;
    revision = 1;
  }
  if (!roadmapId)
    throw new Error("Roadmap persistence could not locate the active plan.");

  const [version] = await tx
    .insert(roadmapVersions)
    .values({
      ownerId,
      roadmapId,
      revision,
      targetRoleLabel: preview.targetRole.label,
      planningVersion: preview.planningVersion,
      catalogVersion: preview.catalogVersion,
      generatedAt,
      createdAt: sql`clock_timestamp()`,
      contentHash,
      saveRequestId: requestId,
    })
    .returning(versionFields);

  const milestones = await tx
    .insert(roadmapMilestones)
    .values(
      preview.milestones.map((milestone) => ({
        ownerId,
        versionId: version.id,
        milestoneKey: milestone.id,
        position: milestone.position,
        goal: milestone.goal,
      })),
    )
    .returning({ id: roadmapMilestones.id, key: roadmapMilestones.milestoneKey });
  const milestoneIds = new Map(milestones.map(({ id, key }) => [key, id]));
  await tx.insert(roadmapTasks).values(
    preview.milestones.flatMap((milestone) => {
      const milestoneId = milestoneIds.get(milestone.id);
      if (!milestoneId)
        throw new Error("Roadmap persistence could not locate a saved milestone.");
      return milestone.tasks.map((task, index) => ({
        ownerId,
        versionId: version.id,
        milestoneId,
        taskKey: task.id,
        skillSlug: task.skillSlug,
        purpose: task.purpose,
        position: index + 1,
        objective: task.objective,
        activity: task.activity,
        completionCriteria: task.completionCriteria,
        evidence: task.evidence,
        explanation: task.explanation,
      }));
    }),
  );
  if (current && active?.id === roadmapId) {
    await carryForwardCompletions(tx, ownerId, current.id, version.id);
  }
  return { status: "saved", replayed: false, version } as const;
}

async function persistRoadmap(
  ownerId: string,
  request: SaveRequest,
  previewToken?: string,
) {
  const db = getDatabase();
  const reviewedHash =
    previewToken &&
    createHash("sha256")
      .update(JSON.stringify({ kind: "reviewed-initial", previewToken }))
      .digest("hex");
  function replayReviewed(
    existing: NonNullable<Awaited<ReturnType<typeof readSaveRequest>>>,
  ) {
    return existing.contentHash === reviewedHash
      ? ({ status: "saved", replayed: true, version: existing.version } as const)
      : ({ status: "conflict", reason: "request-id-reused" } as const);
  }
  if (reviewedHash) {
    const existing = await readSaveRequest(db, ownerId, request.requestId);
    if (existing) return replayReviewed(existing);
  }
  // Task 1 already opens a verified, read-only snapshot. Run it before taking the write lock.
  const generated = await getStudentRoadmapPreview();
  const preview =
    generated.status === "ready" ? roadmapPreviewSchema.parse(generated.preview) : null;
  const generatedAt = new Date();
  const expectedVersionId =
    request.kind === "revision" ? request.expectedCurrentVersionId : null;
  // Bind an idempotency key to the normalized content and the intent/base of the save.
  const contentHash =
    reviewedHash ??
    (preview
      ? createHash("sha256")
          .update(JSON.stringify({ kind: request.kind, expectedVersionId, preview }))
          .digest("hex")
      : null);

  return db.transaction(
    async (tx) => {
      const profile = await lockStudentProfile(tx, ownerId);
      const existing = await readSaveRequest(tx, ownerId, request.requestId);
      if (existing && reviewedHash) return replayReviewed(existing);
      if (existing && existing.contentHash !== contentHash) {
        return { status: "conflict", reason: "request-id-reused" } as const;
      }
      if (!preview || contentHash === null)
        return { status: "no-supported-saved-goal" } as const;
      if (!profile)
        return { status: "conflict", reason: "career-goal-changed" } as const;

      if ((await readRoadmapGoal(tx, ownerId)) !== preview.targetRole.slug) {
        return { status: "conflict", reason: "career-goal-changed" } as const;
      }
      if (existing)
        return { status: "saved", replayed: true, version: existing.version } as const;

      const active = await readActiveRoadmap(tx, ownerId);
      if (request.kind === "initial" && active) {
        return { status: "conflict", reason: "active-roadmap-exists" } as const;
      }
      const current = active ? await readCurrentVersion(tx, ownerId, active.id) : null;
      if (request.kind === "revision" && current?.id !== expectedVersionId) {
        return { status: "conflict", reason: "stale-version" } as const;
      }
      if (
        previewToken &&
        !(await verifyInitialRoadmapReview(
          tx,
          ownerId,
          request.requestId,
          previewToken,
          preview,
        ))
      ) {
        return { status: "conflict", reason: "stale-preview" } as const;
      }

      return writeRoadmapVersion(tx, ownerId, {
        active,
        current,
        preview,
        requestId: request.requestId,
        contentHash,
        generatedAt,
      });
    },
    { isolationLevel: "read committed" },
  );
}

export async function saveStudentInitialRoadmap(
  input: unknown,
  { requireReview = false } = {},
) {
  const { id } = await requireVerifiedStudent();
  if (requireReview) {
    const reviewed = reviewedInitialRequest.safeParse(input);
    if (!reviewed.success) return { status: "invalid-request" } as const;
    return persistRoadmap(
      id,
      { kind: "initial", requestId: reviewed.data.requestId },
      reviewed.data.previewToken,
    );
  }
  const parsed = initialRequest.safeParse(input);
  if (!parsed.success) return { status: "invalid-request" } as const;
  return persistRoadmap(id, { kind: "initial", ...parsed.data });
}

export async function reviseStudentRoadmap(input: unknown) {
  const { id } = await requireVerifiedStudent();
  const parsed = revisionRequest.safeParse(input);
  if (!parsed.success) return { status: "invalid-request" } as const;
  return persistRoadmap(id, { kind: "revision", ...parsed.data });
}

// The verifier is supplied by the server-side adaptation service. Client input is IDs and a token only.
export async function persistReviewedRoadmapAdaptation(
  input: unknown,
  prepareVerification: (
    ownerId: string,
    comparisonToken: string,
  ) => Promise<
    (
      tx: Transaction,
      active: Awaited<ReturnType<typeof readSavedRoadmap>> & { versionId: string },
    ) => Promise<RoadmapPreview | null>
  >,
) {
  const { id: ownerId } = await requireVerifiedStudent();
  const parsed = adaptationRequest.safeParse(input);
  if (!parsed.success) return { status: "invalid-request" } as const;
  const { comparisonToken, expectedCurrentVersionId, requestId } = parsed.data;
  // The signed token binds the exact reviewed content. Retrying the same request can
  // return its committed result even after another revision or new evidence arrives.
  const contentHash = createHash("sha256")
    .update(
      JSON.stringify({ kind: "adaptation", expectedCurrentVersionId, comparisonToken }),
    )
    .digest("hex");
  function replay(existing: NonNullable<Awaited<ReturnType<typeof readSaveRequest>>>) {
    return existing.contentHash === contentHash
      ? ({ status: "saved", replayed: true, version: existing.version } as const)
      : ({ status: "conflict", reason: "request-id-reused" } as const);
  }

  const db = getDatabase();
  const previous = await readSaveRequest(db, ownerId, requestId);
  if (previous) return replay(previous);

  // The existing planner opens its own read transaction, so it must run before taking locks.
  const verify = await prepareVerification(ownerId, comparisonToken);
  return db.transaction(
    async (tx) => {
      if (!(await lockStudentProfile(tx, ownerId)))
        return { status: "conflict", reason: "stale-version" } as const;
      const existing = await readSaveRequest(tx, ownerId, requestId);
      if (existing) return replay(existing);

      const active = await readActiveRoadmap(tx, ownerId);
      const current = active && (await readCurrentVersion(tx, ownerId, active.id));
      if (!active || current?.id !== expectedCurrentVersionId)
        return { status: "conflict", reason: "stale-version" } as const;
      const saved = await readSavedRoadmap(tx, ownerId, active.targetRoleSlug, current);
      const confirmed = await verify(tx, { ...saved, versionId: current.id });
      if (!confirmed) return { status: "conflict", reason: "stale-review" } as const;
      const preview = roadmapPreviewSchema.parse(confirmed);
      if ((await readRoadmapGoal(tx, ownerId)) !== preview.targetRole.slug)
        return { status: "conflict", reason: "stale-review" } as const;

      return writeRoadmapVersion(tx, ownerId, {
        active,
        current,
        preview,
        requestId,
        contentHash,
        generatedAt: new Date(),
      });
    },
    { isolationLevel: "read committed" },
  );
}

export async function completeStudentRoadmapTask(
  input: unknown,
  { activeVersionOnly = false }: { activeVersionOnly?: boolean } = {},
) {
  const { id: ownerId } = await requireVerifiedStudent();
  const parsed = completeTaskRequest.safeParse(input);
  if (!parsed.success) return { status: "invalid-request" } as const;
  const { versionId, taskKey } = parsed.data;

  return getDatabase().transaction(
    async (tx) => {
      if (!(await lockStudentProfile(tx, ownerId)))
        return { status: "task-not-found" } as const;
      if (activeVersionOnly) {
        const active = await readActiveRoadmap(tx, ownerId);
        const current = active && (await readCurrentVersion(tx, ownerId, active.id));
        if (current?.id !== versionId) return { status: "task-not-found" } as const;
      }

      // The task's composite foreign keys bind it to a milestone, version and roadmap of this owner.
      const [task] = await tx
        .select({ id: roadmapTasks.id })
        .from(roadmapTasks)
        .where(
          and(
            eq(roadmapTasks.ownerId, ownerId),
            eq(roadmapTasks.versionId, versionId),
            eq(roadmapTasks.taskKey, taskKey),
          ),
        );
      if (!task) return { status: "task-not-found" } as const;

      const [inserted] = await tx
        .insert(roadmapTaskCompletions)
        .values({ ownerId, taskId: task.id, completedAt: sql`clock_timestamp()` })
        .onConflictDoNothing({ target: completionKey })
        .returning(completionFields);
      if (inserted)
        return { status: "completed", replayed: false, completion: inserted } as const;

      const [existing] = await tx
        .select(completionFields)
        .from(roadmapTaskCompletions)
        .where(
          and(
            eq(roadmapTaskCompletions.ownerId, ownerId),
            eq(roadmapTaskCompletions.taskId, task.id),
          ),
        );
      if (!existing)
        throw new Error("Roadmap completion could not be read after insertion.");
      return { status: "completed", replayed: true, completion: existing } as const;
    },
    { isolationLevel: "read committed" },
  );
}

export async function getStudentActiveRoadmap() {
  const { id } = await requireVerifiedStudent();
  return getDatabase().transaction(
    async (tx) => {
      const roadmap = await readActiveRoadmap(tx, id);
      if (!roadmap) return null;
      const versions = await tx
        .select(versionFields)
        .from(roadmapVersions)
        .where(
          and(
            eq(roadmapVersions.ownerId, id),
            eq(roadmapVersions.roadmapId, roadmap.id),
          ),
        )
        .orderBy(desc(roadmapVersions.revision));
      const [current] = versions;
      if (!current) throw new Error("The active roadmap has no saved version.");
      return {
        roadmap,
        versions,
        ...(await readSavedRoadmap(tx, id, roadmap.targetRoleSlug, current)),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function getStudentRoadmapVersion(versionId: unknown) {
  const { id } = await requireVerifiedStudent();
  const parsed = uuid.safeParse(versionId);
  if (!parsed.success) return null;
  return getDatabase().transaction(
    async (tx) => {
      const [entry] = await tx
        .select({ roadmap: roadmapFields, version: versionFields })
        .from(roadmapVersions)
        .innerJoin(
          studentRoadmaps,
          and(
            eq(studentRoadmaps.id, roadmapVersions.roadmapId),
            eq(studentRoadmaps.ownerId, roadmapVersions.ownerId),
          ),
        )
        .where(
          and(eq(roadmapVersions.ownerId, id), eq(roadmapVersions.id, parsed.data)),
        );
      if (!entry) return null;
      return {
        ...entry,
        ...(await readSavedRoadmap(
          tx,
          id,
          entry.roadmap.targetRoleSlug,
          entry.version,
        )),
      };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function getStudentRoadmapHistory() {
  const { id } = await requireVerifiedStudent();
  return getDatabase()
    .select({
      id: roadmapVersions.id,
      revision: roadmapVersions.revision,
      targetRoleLabel: roadmapVersions.targetRoleLabel,
      generatedAt: roadmapVersions.generatedAt,
      createdAt: roadmapVersions.createdAt,
      archivedAt: studentRoadmaps.archivedAt,
    })
    .from(roadmapVersions)
    .innerJoin(
      studentRoadmaps,
      and(
        eq(studentRoadmaps.ownerId, roadmapVersions.ownerId),
        eq(studentRoadmaps.id, roadmapVersions.roadmapId),
      ),
    )
    .where(eq(roadmapVersions.ownerId, id))
    .orderBy(
      desc(studentRoadmaps.createdAt),
      desc(roadmapVersions.revision),
      asc(roadmapVersions.id),
    );
}
