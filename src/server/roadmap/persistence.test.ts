import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import RoadmapVersionPage from "@/app/(student)/dashboard/roadmap/[versionId]/page";
import RoadmapPage from "@/app/(student)/dashboard/roadmap/page";
import {
  completeRoadmapTask,
  confirmInitialRoadmap,
  confirmRoadmapRevision,
} from "@/features/roadmap/actions";
import { saveAssessment, startAssessment } from "@/server/assessment/store";
import { seedSyntheticBank, syntheticBank } from "@/server/assessment/synthetic-bank";
import { requireVerifiedStudent } from "@/server/auth/session";
import { user } from "@/server/db/schema/auth";
import {
  roadmapMilestones,
  roadmapTaskCompletions,
  roadmapTasks,
  roadmapVersions,
  studentRoadmaps,
} from "@/server/db/schema/roadmap";
import { saveStudentOnboarding } from "@/server/onboarding/store";
import {
  applyStudentRoadmapAdaptation,
  reviewStudentRoadmapAdaptation,
} from "./adaptation-service";
import { reviewStudentInitialRoadmap } from "./initial-roadmap-review";
import {
  completeStudentRoadmapTask,
  getStudentActiveRoadmap,
  getStudentRoadmapHistory,
  getStudentRoadmapVersion,
  reviseStudentRoadmap,
  saveStudentInitialRoadmap,
} from "./persistence";
import { getStudentRoadmapPreview } from "./preview";
import * as sequenceDerivation from "./skill-sequence-derive";
import type { RoadmapPreview } from "./contract";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ requireVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: () => db }));
vi.mock(import("@/server/env"), async (importOriginal) => ({
  ...(await importOriginal()),
  getAuthEnv: () => ({
    BETTER_AUTH_SECRET: "synthetic-roadmap-review-secret-only-for-tests",
    BETTER_AUTH_URL: "http://localhost:3000",
  }),
}));
vi.mock(import("@/server/assessment/bank"), async (importOriginal) => ({
  ...(await importOriginal()),
  getBank: (id: string) => (id === syntheticBank.id ? syntheticBank : null),
}));
vi.mock(import("./preview"), async (importOriginal) => ({
  getStudentRoadmapPreview: vi.fn((await importOriginal()).getStudentRoadmapPreview),
}));

const local = new PGlite();
const db = drizzle({ client: local });
const session = vi.mocked(requireVerifiedStudent);

async function chooseGoal(id: string, targetRole: string) {
  expect(
    await saveStudentOnboarding(db, id, { step: "2", targetRole, interests: [] }),
  ).toEqual({ ok: true });
}

async function ratings(id: string, confidence: 3 | 4) {
  expect(
    await saveStudentOnboarding(db, id, {
      step: "3",
      selection: { mode: "rate", ratings: [{ skillSlug: "html", confidence }] },
    }),
  ).toEqual({ ok: true });
}

async function useStudent(id: string) {
  session.mockResolvedValue({ id, name: "Synthetic student" });
  await db.insert(user).values({
    id,
    name: "Synthetic student",
    email: `${id}@example.test`,
    emailVerified: true,
  });
  expect(
    await saveStudentOnboarding(db, id, {
      step: "1",
      educationLevel: "undergraduate",
      program: "BCA",
      academicStatus: "year-2",
    }),
  ).toEqual({ ok: true });
  await chooseGoal(id, "frontend-developer");
}

async function initial(requestId = randomUUID()) {
  const result = await saveStudentInitialRoadmap({ requestId });
  if (result.status !== "saved") throw new Error("Expected an initial roadmap save.");
  return result.version;
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedSyntheticBank(db);
}, 30_000);

afterAll(() => local.close());

describe("verified student roadmap persistence on disposable PostgreSQL", () => {
  it("saves one initial roadmap, uses milestone-local storage order, and restores the exact preview", async () => {
    await useStudent("initial");
    expect(await getStudentActiveRoadmap()).toBeNull();
    const generated = await getStudentRoadmapPreview();
    if (generated.status !== "ready") throw new Error("Expected a synthetic preview.");
    const version = await initial();

    expect(await getStudentActiveRoadmap()).toMatchObject({
      roadmap: {
        id: version.roadmapId,
        targetRoleSlug: "frontend-developer",
        archivedAt: null,
      },
      versions: [version],
      preview: generated.preview,
    });
    expect((await getStudentRoadmapVersion(version.id))?.preview).toEqual(
      generated.preview,
    );
    const persisted = await db
      .select()
      .from(roadmapTasks)
      .where(eq(roadmapTasks.ownerId, "initial"));
    expect(persisted.map(({ position }) => position).sort()).toEqual([
      1, 1, 2, 2, 3, 4,
    ]);
    expect(JSON.stringify(await getStudentActiveRoadmap())).not.toMatch(
      /"ownerId"|"saveRequestId"|"contentHash"|"answers"/,
    );
    expect(await saveStudentInitialRoadmap({ requestId: randomUUID() })).toEqual({
      status: "conflict",
      reason: "active-roadmap-exists",
    });
  });

  it("returns the original version for identical requests and rejects a different generated payload", async () => {
    await useStudent("idempotency");
    await ratings("idempotency", 3);
    const requestId = randomUUID();
    const version = await initial(requestId);
    expect(
      await saveStudentInitialRoadmap({ requestId: requestId.toUpperCase() }),
    ).toEqual({
      status: "saved",
      replayed: true,
      version,
    });
    await ratings("idempotency", 4);
    expect(await saveStudentInitialRoadmap({ requestId })).toEqual({
      status: "conflict",
      reason: "request-id-reused",
    });
    expect((await getStudentActiveRoadmap())?.versions).toEqual([version]);
  });

  it("appends explicit revisions, retains history, and rejects stale bases and reused IDs with a different base", async () => {
    await useStudent("versioning");
    const first = await initial();
    const oldPlan = await getStudentRoadmapVersion(first.id);
    await ratings("versioning", 4);
    const requestId = randomUUID();
    const request = { requestId, expectedCurrentVersionId: first.id };
    const revised = await reviseStudentRoadmap(request);
    if (revised.status !== "saved") throw new Error("Expected a synthetic revision.");
    expect(revised).toMatchObject({
      replayed: false,
      version: { roadmapId: first.roadmapId, revision: 2 },
    });
    expect((await getStudentActiveRoadmap())?.versions).toEqual([
      revised.version,
      first,
    ]);
    expect(await getStudentRoadmapVersion(first.id)).toEqual(oldPlan);
    expect(await reviseStudentRoadmap(request)).toEqual({ ...revised, replayed: true });
    expect(
      await reviseStudentRoadmap({
        ...request,
        expectedCurrentVersionId: revised.version.id,
      }),
    ).toEqual({
      status: "conflict",
      reason: "request-id-reused",
    });
    expect(
      await reviseStudentRoadmap({
        requestId: randomUUID(),
        expectedCurrentVersionId: first.id,
      }),
    ).toEqual({
      status: "conflict",
      reason: "stale-version",
    });
    expect((await getStudentActiveRoadmap())?.versions).toHaveLength(2);
  });

  it("rejects a reused revision request with a different base when there is no supported goal", async () => {
    const ownerId = "no-supported-goal";
    await useStudent(ownerId);
    const first = await initial();
    const requestId = randomUUID();
    const revised = await reviseStudentRoadmap({
      requestId,
      expectedCurrentVersionId: first.id,
    });
    if (revised.status !== "saved") throw new Error("Expected a synthetic revision.");

    const tables = [studentRoadmaps, roadmapVersions, roadmapMilestones, roadmapTasks];
    const readSavedRows = () =>
      Promise.all(
        tables.map((table) =>
          db.select().from(table).where(eq(table.ownerId, ownerId)).orderBy(table.id),
        ),
      );
    const before = await readSavedRows();
    vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce({
      status: "no-supported-saved-goal",
    });
    expect(
      await reviseStudentRoadmap({
        requestId,
        expectedCurrentVersionId: revised.version.id,
      }),
    ).toEqual({ status: "conflict", reason: "request-id-reused" });

    vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce({
      status: "no-supported-saved-goal",
    });
    expect(await saveStudentInitialRoadmap({ requestId: randomUUID() })).toEqual({
      status: "no-supported-saved-goal",
    });
    expect(await readSavedRows()).toEqual(before);
  });

  it("archives the old goal only on an explicit save and retains its historical version", async () => {
    await useStudent("goal-switch");
    const first = await initial();
    await chooseGoal("goal-switch", "data-analyst");
    expect((await getStudentActiveRoadmap())?.roadmap.targetRoleSlug).toBe(
      "frontend-developer",
    );
    const request = { requestId: randomUUID(), expectedCurrentVersionId: first.id };
    const result = await reviseStudentRoadmap(request);
    if (result.status !== "saved")
      throw new Error("Expected a roadmap for the new goal.");
    expect(result.version.roadmapId).not.toBe(first.roadmapId);
    expect(result.version.revision).toBe(1);
    expect((await getStudentActiveRoadmap())?.preview.targetRole.slug).toBe(
      "data-analyst",
    );
    expect(await getStudentRoadmapVersion(first.id)).toMatchObject({
      roadmap: { targetRoleSlug: "frontend-developer", archivedAt: expect.any(Date) },
      version: first,
      preview: { targetRole: { slug: "frontend-developer" } },
    });
    expect(await reviseStudentRoadmap(request)).toEqual({ ...result, replayed: true });
  });

  it("isolates active and historical reads, forged owners, revision IDs, and save requests across accounts", async () => {
    await useStudent("first-owner");
    const requestId = randomUUID();
    const otherVersion = await initial(requestId);
    await useStudent("second-owner");
    expect(await getStudentActiveRoadmap()).toBeNull();
    expect(await getStudentRoadmapVersion(otherVersion.id)).toBeNull();
    expect(await getStudentRoadmapVersion("bad-id")).toBeNull();
    expect(
      await saveStudentInitialRoadmap({ requestId, ownerId: "first-owner" }),
    ).toEqual({ status: "invalid-request" });
    expect(
      await reviseStudentRoadmap({
        requestId,
        expectedCurrentVersionId: otherVersion.id,
      }),
    ).toEqual({
      status: "conflict",
      reason: "stale-version",
    });
    const own = await initial(requestId);
    expect(own.roadmapId).not.toBe(otherVersion.roadmapId);
    expect(await getStudentRoadmapVersion(otherVersion.id)).toBeNull();
  });

  it("rejects a preview generated for a goal that changed before the write lock", async () => {
    await useStudent("goal-race");
    const previous = await getStudentRoadmapPreview();
    await chooseGoal("goal-race", "backend-developer");
    vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce(previous);
    expect(await saveStudentInitialRoadmap({ requestId: randomUUID() })).toEqual({
      status: "conflict",
      reason: "career-goal-changed",
    });
    expect(await getStudentActiveRoadmap()).toBeNull();
  });

  it("validates the complete generated plan before starting the write transaction", async () => {
    await useStudent("invalid-plan");
    const generated = await getStudentRoadmapPreview();
    if (generated.status !== "ready") throw new Error("Expected a synthetic preview.");
    generated.preview.milestones[0].tasks[0].id = "invalid-task-key";
    vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce(generated);
    await expect(
      saveStudentInitialRoadmap({ requestId: randomUUID() }),
    ).rejects.toMatchObject({ name: "ZodError" });
    expect(await getStudentActiveRoadmap()).toBeNull();
  });

  it("rolls back archival and every inserted row when a child write fails", async () => {
    await useStudent("rollback");
    const first = await initial();
    await chooseGoal("rollback", "product-designer");
    await local.exec(`
      CREATE FUNCTION fixture_fail_roadmap_task() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'synthetic roadmap child write failed';
      END;
      $$;
      CREATE TRIGGER fixture_roadmap_child_failure BEFORE INSERT ON roadmap_tasks
        FOR EACH ROW WHEN (NEW.owner_id = 'rollback' AND NEW.skill_slug = 'wireframing')
        EXECUTE FUNCTION fixture_fail_roadmap_task();
    `);
    const request = { requestId: randomUUID(), expectedCurrentVersionId: first.id };
    await expect(reviseStudentRoadmap(request)).rejects.toThrow();
    expect(
      await db
        .select()
        .from(studentRoadmaps)
        .where(eq(studentRoadmaps.ownerId, "rollback")),
    ).toMatchObject([{ id: first.roadmapId, archivedAt: null }]);
    expect(
      await db
        .select()
        .from(roadmapVersions)
        .where(eq(roadmapVersions.ownerId, "rollback")),
    ).toHaveLength(1);
    expect(
      await db
        .select()
        .from(roadmapMilestones)
        .where(eq(roadmapMilestones.ownerId, "rollback")),
    ).toHaveLength(2);
    expect(
      await db.select().from(roadmapTasks).where(eq(roadmapTasks.ownerId, "rollback")),
    ).toHaveLength(6);
    await local.exec("DROP TRIGGER fixture_roadmap_child_failure ON roadmap_tasks");
    expect(await reviseStudentRoadmap(request)).toMatchObject({
      status: "saved",
      replayed: false,
    });
  });

  it("rejects unauthorized saves before invoking the planner", async () => {
    const denied = new Error("Synthetic session denial");
    session.mockRejectedValueOnce(denied);
    const before = vi.mocked(getStudentRoadmapPreview).mock.calls.length;
    await expect(saveStudentInitialRoadmap({ requestId: randomUUID() })).rejects.toBe(
      denied,
    );
    expect(getStudentRoadmapPreview).toHaveBeenCalledTimes(before);
  });
});

const htmlTaskKey = "frontend-developer:html:gather-evidence";
type PreviewTask = RoadmapPreview["milestones"][number]["tasks"][number];

async function completionsFor(versionId: string) {
  return db
    .select({
      taskId: roadmapTaskCompletions.taskId,
      taskKey: roadmapTasks.taskKey,
      completedAt: roadmapTaskCompletions.completedAt,
      carriedFromTaskId: roadmapTaskCompletions.carriedFromTaskId,
    })
    .from(roadmapTaskCompletions)
    .innerJoin(
      roadmapTasks,
      and(
        eq(roadmapTasks.ownerId, roadmapTaskCompletions.ownerId),
        eq(roadmapTasks.id, roadmapTaskCompletions.taskId),
      ),
    )
    .where(eq(roadmapTasks.versionId, versionId));
}

async function reviseFrom(versionId: string) {
  const result = await reviseStudentRoadmap({
    requestId: randomUUID(),
    expectedCurrentVersionId: versionId,
  });
  if (result.status !== "saved")
    throw new Error("Expected a synthetic roadmap revision.");
  return result.version;
}

async function mockHtmlTask(change: (task: PreviewTask) => void) {
  const generated = await getStudentRoadmapPreview();
  if (generated.status !== "ready") throw new Error("Expected a synthetic preview.");
  const task = generated.preview.milestones
    .flatMap(({ tasks }) => tasks)
    .find(({ id }) => id === htmlTaskKey);
  if (!task) throw new Error("Expected a synthetic HTML task.");
  change(task);
  vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce(generated);
}

describe("roadmap task completion and carry-forward", () => {
  it("completes an owned task and returns the same timestamp and record on retry", async () => {
    await useStudent("complete-task");
    const version = await initial();
    const request = { versionId: version.id, taskKey: htmlTaskKey };
    const result = await completeStudentRoadmapTask(request);
    if (result.status !== "completed")
      throw new Error("Expected a synthetic completion.");
    expect(result.replayed).toBe(false);
    expect(result.completion).toMatchObject({
      taskId: expect.any(String),
      completedAt: expect.any(Date),
      carriedFromTaskId: null,
    });
    expect(await completeStudentRoadmapTask(request)).toEqual({
      ...result,
      replayed: true,
    });
    expect(await completionsFor(version.id)).toEqual([
      { ...result.completion, taskKey: htmlTaskKey },
    ]);
  });

  it("rejects unauthorized and invalid requests and hides foreign and missing tasks alike", async () => {
    await useStudent("task-owner");
    const version = await initial();
    const request = { versionId: version.id, taskKey: htmlTaskKey };
    const denied = new Error("Synthetic session denial");
    session.mockRejectedValueOnce(denied);
    await expect(completeStudentRoadmapTask(request)).rejects.toBe(denied);

    await useStudent("other-task-owner");
    const own = await initial();
    await expect(completeStudentRoadmapTask(request)).resolves.toEqual({
      status: "task-not-found",
    });
    await expect(
      completeStudentRoadmapTask({ ...request, versionId: randomUUID() }),
    ).resolves.toEqual({ status: "task-not-found" });
    await expect(
      completeStudentRoadmapTask({ versionId: own.id, taskKey: "unknown-task" }),
    ).resolves.toEqual({ status: "task-not-found" });
    await expect(
      completeStudentRoadmapTask({ ...request, ownerId: "task-owner" }),
    ).resolves.toEqual({ status: "invalid-request" });
    await expect(
      completeStudentRoadmapTask({ ...request, versionId: "not-a-uuid" }),
    ).resolves.toEqual({ status: "invalid-request" });
    expect(await completionsFor(version.id)).toEqual([]);
    expect(await completionsFor(own.id)).toEqual([]);
  });

  it("carries only completed matches with the original timestamp and immediate source ID", async () => {
    await useStudent("carry-match");
    const first = await initial();
    const request = { versionId: first.id, taskKey: htmlTaskKey };
    const completion = await completeStudentRoadmapTask(request);
    if (completion.status !== "completed")
      throw new Error("Expected a synthetic completion.");
    await mockHtmlTask((task) => {
      task.objective = `  ${task.objective}  `;
    });
    const revisionRequest = {
      requestId: randomUUID(),
      expectedCurrentVersionId: first.id,
    };
    const revised = await reviseStudentRoadmap(revisionRequest);
    if (revised.status !== "saved")
      throw new Error("Expected a synthetic roadmap revision.");
    expect(await reviseStudentRoadmap(revisionRequest)).toEqual({
      ...revised,
      replayed: true,
    });
    const [carried] = await completionsFor(revised.version.id);
    expect(await completionsFor(revised.version.id)).toEqual([
      {
        taskId: expect.any(String),
        taskKey: htmlTaskKey,
        completedAt: completion.completion.completedAt,
        carriedFromTaskId: completion.completion.taskId,
      },
    ]);
    expect(carried.taskId).not.toBe(completion.completion.taskId);
    expect(
      await completeStudentRoadmapTask({ ...request, versionId: revised.version.id }),
    ).toEqual({
      status: "completed",
      replayed: true,
      completion: {
        taskId: carried.taskId,
        completedAt: carried.completedAt,
        carriedFromTaskId: carried.carriedFromTaskId,
      },
    });
    const third = await reviseFrom(revised.version.id);
    expect(await completionsFor(third.id)).toMatchObject([
      {
        completedAt: completion.completion.completedAt,
        carriedFromTaskId: carried.taskId,
      },
    ]);
  });

  it.each([
    [
      "key",
      (task: PreviewTask) => {
        task.id = "frontend-developer:html:practice";
        task.purpose = "practice";
        task.evidence = {
          assessment: {
            source: "assessment-verified",
            scope: "same-role",
            assessmentVersion: { id: "synthetic", number: 1 },
            sourceRole: "frontend-developer",
            submittedAt: "2026-01-01T00:00:00.000Z",
            awardedPoints: 1,
            maxPoints: 2,
            questionCount: 2,
          },
          limitation: null,
          selfReported: null,
        };
      },
    ],
    [
      "objective",
      (task: PreviewTask) => {
        task.objective = "Explain the purpose of semantic landmarks.";
      },
    ],
    [
      "criteria",
      (task: PreviewTask) => {
        task.completionCriteria[0] = "Add a visible heading.";
      },
    ],
    [
      "criteria order",
      (task: PreviewTask) => {
        task.completionCriteria.reverse();
      },
    ],
  ] as const)(
    "does not carry a completion if the %s changes",
    async (field, change) => {
      await useStudent(`carry-change-${field.replace(" ", "-")}`);
      await mockHtmlTask((task) => {
        task.completionCriteria = ["Add a label.", "Add a button."];
      });
      const first = await initial();
      await expect(
        completeStudentRoadmapTask({ versionId: first.id, taskKey: htmlTaskKey }),
      ).resolves.toMatchObject({ status: "completed" });
      await mockHtmlTask((task) => {
        task.completionCriteria = ["Add a label.", "Add a button."];
        change(task);
      });
      const next = await reviseFrom(first.id);
      expect(await completionsFor(next.id)).toEqual([]);
      expect(await completionsFor(first.id)).toHaveLength(1);
    },
  );

  it("does not carry from another roadmap or fall back to an archived roadmap for the same goal", async () => {
    await useStudent("carry-goal-history");
    const first = await initial();
    await expect(
      completeStudentRoadmapTask({ versionId: first.id, taskKey: htmlTaskKey }),
    ).resolves.toMatchObject({ status: "completed" });
    await chooseGoal("carry-goal-history", "backend-developer");
    const second = await reviseFrom(first.id);
    await chooseGoal("carry-goal-history", "frontend-developer");
    const third = await reviseFrom(second.id);
    expect(new Set([first.roadmapId, second.roadmapId, third.roadmapId]).size).toBe(3);
    expect(await completionsFor(second.id)).toEqual([]);
    expect(await completionsFor(third.id)).toEqual([]);
    expect(await completionsFor(first.id)).toHaveLength(1);
  });

  it("uses the completion state at revision time and never backfills from an older version", async () => {
    await useStudent("carry-order");
    const first = await initial();
    const second = await reviseFrom(first.id);
    expect(await completionsFor(second.id)).toEqual([]);

    await expect(
      completeStudentRoadmapTask({ versionId: first.id, taskKey: htmlTaskKey }),
    ).resolves.toMatchObject({ status: "completed" });
    expect(await completionsFor(second.id)).toEqual([]);
    const third = await reviseFrom(second.id);
    expect(await completionsFor(third.id)).toEqual([]);

    const preview = await getStudentRoadmapPreview();
    const previewStarted = Promise.withResolvers<void>();
    const resumePreview = Promise.withResolvers<void>();
    vi.mocked(getStudentRoadmapPreview).mockImplementationOnce(async () => {
      previewStarted.resolve();
      await resumePreview.promise;
      return preview;
    });
    const revision = reviseFrom(third.id);
    await previewStarted.promise;
    const completed = await completeStudentRoadmapTask({
      versionId: third.id,
      taskKey: htmlTaskKey,
    }).finally(() => resumePreview.resolve());
    const fourth = await revision;
    if (completed.status !== "completed")
      throw new Error("Expected a synthetic completion.");
    expect(await completionsFor(fourth.id)).toMatchObject([
      { carriedFromTaskId: completed.completion.taskId },
    ]);
  });

  it("rolls back the entire revision when a carry-forward write fails", async () => {
    const ownerId = "carry-rollback";
    await useStudent(ownerId);
    const first = await initial();
    await expect(
      completeStudentRoadmapTask({ versionId: first.id, taskKey: htmlTaskKey }),
    ).resolves.toMatchObject({ status: "completed" });
    const before = await getStudentActiveRoadmap();
    const originalCompletions = await completionsFor(first.id);
    const firstTasks = await db
      .select()
      .from(roadmapTasks)
      .where(eq(roadmapTasks.ownerId, ownerId));
    const firstMilestones = await db
      .select()
      .from(roadmapMilestones)
      .where(eq(roadmapMilestones.ownerId, ownerId));
    await local.exec(`
      CREATE FUNCTION fixture_fail_roadmap_carry() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'synthetic roadmap carry failed';
      END;
      $$;
      CREATE TRIGGER fixture_roadmap_carry_failure BEFORE INSERT ON roadmap_task_completions
        FOR EACH ROW WHEN (NEW.carried_from_task_id IS NOT NULL AND NEW.owner_id = 'carry-rollback')
        EXECUTE FUNCTION fixture_fail_roadmap_carry();
    `);
    const request = { requestId: randomUUID(), expectedCurrentVersionId: first.id };
    try {
      await expect(reviseStudentRoadmap(request)).rejects.toMatchObject({
        cause: { message: "synthetic roadmap carry failed" },
      });
      expect(await getStudentActiveRoadmap()).toEqual(before);
      expect(await completionsFor(first.id)).toEqual(originalCompletions);
      expect(
        await db.select().from(roadmapTasks).where(eq(roadmapTasks.ownerId, ownerId)),
      ).toEqual(firstTasks);
      expect(
        await db
          .select()
          .from(roadmapMilestones)
          .where(eq(roadmapMilestones.ownerId, ownerId)),
      ).toEqual(firstMilestones);
      expect(
        await db
          .select()
          .from(roadmapTaskCompletions)
          .where(eq(roadmapTaskCompletions.ownerId, ownerId)),
      ).toHaveLength(1);
    } finally {
      await local.exec(
        "DROP TRIGGER fixture_roadmap_carry_failure ON roadmap_task_completions",
      );
    }
    const result = await reviseStudentRoadmap(request);
    if (result.status !== "saved")
      throw new Error("Expected a synthetic roadmap revision after rollback.");
    expect(result.replayed).toBe(false);
    expect(await completionsFor(result.version.id)).toHaveLength(1);
  });
});

function renderVersion(versionId: string) {
  return RoadmapVersionPage({ params: Promise.resolve({ versionId }) }).then(
    renderToStaticMarkup,
  );
}

function submitCompletion(versionId: string, taskKey = htmlTaskKey) {
  const form = new FormData();
  form.set("versionId", versionId);
  form.set("taskKey", taskKey);
  return completeRoadmapTask({}, form);
}

async function requestAdaptation() {
  const review = await reviewStudentRoadmapAdaptation();
  if (review.status !== "propose-revision")
    throw new Error("Expected a synthetic adaptation proposal.");
  return {
    review,
    request: {
      requestId: randomUUID(),
      expectedCurrentVersionId: review.expectedCurrentVersionId,
      comparisonToken: review.comparisonToken,
    },
  };
}

async function startSyntheticDiagnostic(ownerId: string) {
  const started = await startAssessment(db, ownerId);
  if (!started.ok) throw new Error(started.error);
  return started.id;
}

async function submitSyntheticDiagnostic(ownerId: string, attemptId: string) {
  const form = new FormData();
  for (const question of syntheticBank.questions) {
    for (const field of question.fields) {
      form.set(`answer.${question.id}.${field.id}`, field.accepted[0]);
    }
  }
  expect(await saveAssessment(db, ownerId, attemptId, form, true)).toEqual({
    ok: true,
    submitted: true,
  });
}

describe("verified student roadmap adaptation on disposable PostgreSQL", () => {
  it("requires a verified session for review and apply, and handles no active roadmap without planning", async () => {
    const signedOut = {
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/login;"),
    };
    session.mockImplementationOnce(async () => redirect("/login"));
    await expect(reviewStudentRoadmapAdaptation()).rejects.toMatchObject(signedOut);
    session.mockImplementationOnce(async () => redirect("/login"));
    await expect(applyStudentRoadmapAdaptation({})).rejects.toMatchObject(signedOut);

    await useStudent("adapt-no-roadmap");
    const plannerCalls = vi.mocked(getStudentRoadmapPreview).mock.calls.length;
    await expect(reviewStudentRoadmapAdaptation()).resolves.toMatchObject({
      status: "unavailable",
      reason: "no-active-roadmap",
    });
    expect(getStudentRoadmapPreview).toHaveBeenCalledTimes(plannerCalls);
    expect(await getStudentRoadmapHistory()).toEqual([]);
  });

  it("reviews without writes and archives the previous goal only on explicit apply", async () => {
    const owner = "adapt-archive";
    await useStudent(owner);
    const first = await initial();
    await completeStudentRoadmapTask({ versionId: first.id, taskKey: htmlTaskKey });
    await chooseGoal(owner, "data-analyst");
    const before = await getStudentActiveRoadmap();
    const history = await getStudentRoadmapHistory();
    const { review, request } = await requestAdaptation();
    expect(review).toMatchObject({
      reason: "career-goal-changed",
      progress: { eligibleTaskKeys: [], historyOnlyTaskKeys: [htmlTaskKey] },
    });
    expect(await reviewStudentRoadmapAdaptation()).toEqual(review);
    expect(await getStudentActiveRoadmap()).toEqual(before);
    expect(await getStudentRoadmapHistory()).toEqual(history);

    const result = await applyStudentRoadmapAdaptation(request);
    expect(result).toMatchObject({
      status: "saved",
      replayed: false,
      version: { targetRoleLabel: "Data Analyst", revision: 1 },
    });
    expect(await getStudentRoadmapVersion(first.id)).toMatchObject({
      roadmap: { archivedAt: expect.any(Date) },
      completedTaskKeys: [htmlTaskKey],
    });
    expect(await getStudentActiveRoadmap()).toMatchObject({
      preview: review.candidate,
      completedTaskKeys: [],
    });
    await chooseGoal(owner, "backend-developer");
    const plannerCalls = vi.mocked(getStudentRoadmapPreview).mock.calls.length;
    expect(await applyStudentRoadmapAdaptation(request)).toEqual({
      ...result,
      replayed: true,
    });
    expect(getStudentRoadmapPreview).toHaveBeenCalledTimes(plannerCalls);
    expect(await getStudentRoadmapHistory()).toHaveLength(2);
  });

  it("rejects another owner's version and token, forged tokens, and client-supplied roadmap data", async () => {
    const owner = "adapt-owner";
    await useStudent(owner);
    const first = await initial();
    await chooseGoal(owner, "data-analyst");
    const { request, review } = await requestAdaptation();
    await expect(
      applyStudentRoadmapAdaptation({ ...request, candidate: review.candidate }),
    ).resolves.toEqual({ status: "invalid-request" });
    await expect(
      applyStudentRoadmapAdaptation({ ...request, ownerId: owner }),
    ).resolves.toEqual({ status: "invalid-request" });
    await expect(
      applyStudentRoadmapAdaptation({ ...request, comparisonToken: "0".repeat(64) }),
    ).resolves.toEqual({ status: "conflict", reason: "stale-review" });

    await useStudent("adapt-other");
    const other = await initial();
    await chooseGoal("adapt-other", "data-analyst");
    const otherReview = await requestAdaptation();
    expect(otherReview.review.expectedCurrentVersionId).toBe(other.id);
    expect(otherReview.review.comparisonToken).not.toBe(review.comparisonToken);
    await expect(applyStudentRoadmapAdaptation(request)).resolves.toEqual({
      status: "conflict",
      reason: "stale-version",
    });
    await expect(
      applyStudentRoadmapAdaptation({ ...request, expectedCurrentVersionId: other.id }),
    ).resolves.toEqual({ status: "conflict", reason: "stale-review" });
    expect(await getStudentRoadmapVersion(first.id)).toBeNull();
    expect(await getStudentRoadmapHistory()).toHaveLength(1);
    session.mockResolvedValue({ id: owner, name: "Synthetic student" });
    expect((await getStudentRoadmapHistory()).map(({ id }) => id)).toEqual([first.id]);
  });

  it("rejects stale active versions and request IDs reused with different intents", async () => {
    const owner = "adapt-requests";
    await useStudent(owner);
    const existingRequestId = randomUUID();
    const first = await initial(existingRequestId);
    await chooseGoal(owner, "data-analyst");
    const { request } = await requestAdaptation();
    expect(
      await applyStudentRoadmapAdaptation({ ...request, requestId: existingRequestId }),
    ).toEqual({ status: "conflict", reason: "request-id-reused" });
    const current = await reviseFrom(first.id);
    expect(await applyStudentRoadmapAdaptation(request)).toEqual({
      status: "conflict",
      reason: "stale-version",
    });
    await chooseGoal(owner, "backend-developer");
    const next = await requestAdaptation();
    expect(next.request.expectedCurrentVersionId).toBe(current.id);
    expect(await applyStudentRoadmapAdaptation(next.request)).toMatchObject({
      status: "saved",
    });
    expect(
      await applyStudentRoadmapAdaptation({
        ...next.request,
        comparisonToken: request.comparisonToken,
      }),
    ).toEqual({ status: "conflict", reason: "request-id-reused" });
    expect(
      await applyStudentRoadmapAdaptation({
        ...next.request,
        expectedCurrentVersionId: first.id,
      }),
    ).toEqual({ status: "conflict", reason: "request-id-reused" });
    expect(await getStudentRoadmapHistory()).toHaveLength(3);
  });

  it("rejects goal and completion changes after the candidate is read and before apply takes its lock", async () => {
    const owner = "adapt-goal-progress-race";
    await useStudent(owner);
    const first = await initial();
    await chooseGoal(owner, "data-analyst");
    const { request } = await requestAdaptation();
    const priorCandidate = await getStudentRoadmapPreview();
    vi.mocked(getStudentRoadmapPreview).mockImplementationOnce(async () => {
      await chooseGoal(owner, "product-designer");
      return priorCandidate;
    });
    expect(await applyStudentRoadmapAdaptation(request)).toEqual({
      status: "conflict",
      reason: "stale-review",
    });

    const next = await requestAdaptation();
    const latestCandidate = await getStudentRoadmapPreview();
    vi.mocked(getStudentRoadmapPreview).mockImplementationOnce(async () => {
      expect(
        await completeStudentRoadmapTask({ versionId: first.id, taskKey: htmlTaskKey }),
      ).toMatchObject({ status: "completed" });
      return latestCandidate;
    });
    expect(await applyStudentRoadmapAdaptation(next.request)).toEqual({
      status: "conflict",
      reason: "stale-review",
    });
    expect((await getStudentRoadmapHistory()).map(({ id }) => id)).toEqual([first.id]);
  });

  it("replays a duplicate that commits while the first caller is still preparing its candidate", async () => {
    const owner = "adapt-overlap";
    await useStudent(owner);
    await initial();
    await chooseGoal(owner, "data-analyst");
    const { request } = await requestAdaptation();
    const candidate = await getStudentRoadmapPreview();
    vi.mocked(getStudentRoadmapPreview).mockImplementationOnce(async () => {
      expect(await applyStudentRoadmapAdaptation(request)).toMatchObject({
        status: "saved",
        replayed: false,
      });
      return candidate;
    });
    expect(await applyStudentRoadmapAdaptation(request)).toMatchObject({
      status: "saved",
      replayed: true,
    });
    expect(await getStudentRoadmapHistory()).toHaveLength(2);
  });

  it("rejects a diagnostic submitted after the candidate read and carries only exact saved completions after a fresh review", async () => {
    const owner = "adapt-diagnostic-race";
    await useStudent(owner);
    await ratings(owner, 3);
    const first = await initial();
    const gitTaskKey = "frontend-developer:git:gather-evidence";
    await completeStudentRoadmapTask({ versionId: first.id, taskKey: htmlTaskKey });
    await completeStudentRoadmapTask({ versionId: first.id, taskKey: gitTaskKey });
    await submitSyntheticDiagnostic(owner, await startSyntheticDiagnostic(owner));
    const { request } = await requestAdaptation();
    const draft = await startSyntheticDiagnostic(owner);
    const priorCandidate = await getStudentRoadmapPreview();
    vi.mocked(getStudentRoadmapPreview).mockImplementationOnce(async () => {
      await submitSyntheticDiagnostic(owner, draft);
      return priorCandidate;
    });
    expect(await applyStudentRoadmapAdaptation(request)).toEqual({
      status: "conflict",
      reason: "stale-review",
    });
    expect(await getStudentRoadmapHistory()).toHaveLength(1);

    const next = await requestAdaptation();
    expect(next.review.progress).toEqual({
      eligibleTaskKeys: [gitTaskKey],
      historyOnlyTaskKeys: [htmlTaskKey],
    });
    const priorGit = (await completionsFor(first.id)).find(
      ({ taskKey }) => taskKey === gitTaskKey,
    );
    const result = await applyStudentRoadmapAdaptation(next.request);
    if (result.status !== "saved") throw new Error("Expected a saved adaptation.");
    expect(result.version).toMatchObject({ roadmapId: first.roadmapId, revision: 2 });
    expect(await completionsFor(result.version.id)).toMatchObject([
      {
        taskKey: gitTaskKey,
        completedAt: priorGit?.completedAt,
        carriedFromTaskId: priorGit?.taskId,
      },
    ]);
    expect(await getStudentActiveRoadmap()).toMatchObject({
      preview: next.review.candidate,
      completedTaskKeys: [gitTaskKey],
    });
  });

  it("rolls back archival and the new version when an adaptation write fails, and can retry", async () => {
    const owner = "adapt-write-failure";
    await useStudent(owner);
    const first = await initial();
    await chooseGoal(owner, "data-analyst");
    const { request } = await requestAdaptation();
    await local.exec(`
      CREATE FUNCTION fixture_fail_adaptation_write() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'synthetic adaptation write failure';
      END;
      $$;
      CREATE TRIGGER fixture_fail_adaptation_write BEFORE INSERT ON roadmap_tasks
        FOR EACH ROW WHEN (NEW.owner_id = 'adapt-write-failure')
        EXECUTE FUNCTION fixture_fail_adaptation_write();
    `);
    try {
      await expect(applyStudentRoadmapAdaptation(request)).rejects.toMatchObject({
        cause: { message: "synthetic adaptation write failure" },
      });
      expect(await getStudentRoadmapHistory()).toMatchObject([
        { id: first.id, archivedAt: null },
      ]);
      expect(await getStudentActiveRoadmap()).toMatchObject({
        roadmap: { id: first.roadmapId },
        versions: [first],
      });
    } finally {
      await local.exec("DROP TRIGGER fixture_fail_adaptation_write ON roadmap_tasks");
    }
    expect(await applyStudentRoadmapAdaptation(request)).toMatchObject({
      status: "saved",
      replayed: false,
    });
    expect(await getStudentRoadmapHistory()).toHaveLength(2);
  });
});

async function firstReview() {
  const result = await reviewStudentInitialRoadmap();
  if (result.status !== "ready") throw new Error("Expected a first roadmap preview.");
  return result;
}

describe("protected first roadmap creation", () => {
  const openPreview = () =>
    RoadmapPage({ searchParams: Promise.resolve({ preview: "first" }) });

  it("renders a read-only preview, explicitly saves the exact preview and replays the same request only once", async () => {
    const owner = "initial-ui";
    await useStudent(owner);
    await ratings(owner, 3);
    expect(renderToStaticMarkup(await RoadmapPage({}))).toContain("Preview my roadmap");
    const markup = renderToStaticMarkup(await openPreview());
    expect(markup).toContain("Unsaved preview");
    expect(markup).toContain("Frontend Developer roadmap");
    expect(markup).toContain("Core skills");
    expect(markup).toContain("Completion criteria");
    expect(markup).toContain("Why this task?");
    expect(markup).toContain("Save my roadmap");
    expect(markup).not.toContain("previewToken");
    expect(await getStudentActiveRoadmap()).toBeNull();
    expect(await getStudentRoadmapHistory()).toEqual([]);

    const review = await firstReview();
    const otherReview = await firstReview();
    await expect(confirmInitialRoadmap(review.request)).rejects.toMatchObject({
      digest: expect.stringContaining(";/dashboard/roadmap;"),
    });
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/roadmap");
    expect((await getStudentActiveRoadmap())?.preview).toStrictEqual(review.preview);
    expect(renderToStaticMarkup(await openPreview())).not.toContain("Save my roadmap");
    expect(await confirmInitialRoadmap(otherReview.request)).toEqual({
      status: "already-saved",
    });
    await chooseGoal(owner, "data-analyst");
    expect(
      await saveStudentInitialRoadmap(review.request, { requireReview: true }),
    ).toMatchObject({
      status: "saved",
      replayed: true,
    });
    expect(await getStudentRoadmapHistory()).toHaveLength(1);
  });

  it("protects both operations and shows a goal link when the planner cannot preview", async () => {
    for (const action of [openPreview, () => confirmInitialRoadmap({})]) {
      session.mockImplementationOnce(async () => redirect("/login"));
      await expect(action()).rejects.toMatchObject({
        digest: expect.stringContaining(";/login;"),
      });
    }
    await useStudent("initial-no-goal");
    vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce({
      status: "no-supported-saved-goal",
    });
    const markup = renderToStaticMarkup(await openPreview());
    expect(markup).toContain("Review career goal");
    expect(markup).not.toContain("Save my roadmap");
    expect(await getStudentRoadmapHistory()).toEqual([]);
  });

  it("rejects tampered tokens, changed request IDs, client content, and another owner", async () => {
    const owner = "initial-owner";
    await useStudent(owner);
    const review = await firstReview();
    expect(
      await confirmInitialRoadmap({ ...review.request, previewToken: "0".repeat(64) }),
    ).toEqual({ status: "stale" });
    expect(
      await confirmInitialRoadmap({ ...review.request, requestId: randomUUID() }),
    ).toEqual({ status: "stale" });
    expect(
      await confirmInitialRoadmap({
        ...review.request,
        ownerId: owner,
        preview: review.preview,
      }),
    ).toEqual({ status: "failed" });
    await useStudent("initial-other-owner");
    expect(await confirmInitialRoadmap(review.request)).toEqual({ status: "stale" });
    expect(await getStudentRoadmapHistory()).toEqual([]);
    session.mockResolvedValue({ id: owner, name: "Synthetic student" });
    expect(await getStudentRoadmapHistory()).toEqual([]);
  });

  it("rejects a profile change even when the rebuilt preview is identical", async () => {
    const owner = "initial-profile";
    await useStudent(owner);
    const review = await firstReview();
    expect(
      await saveStudentOnboarding(db, owner, {
        step: "1",
        educationLevel: "undergraduate",
        program: "B.Tech / B.E.",
        academicStatus: "year-2",
      }),
    ).toEqual({ ok: true });
    expect(await getStudentRoadmapPreview()).toEqual({
      status: "ready",
      preview: review.preview,
    });
    expect(await confirmInitialRoadmap(review.request)).toEqual({ status: "stale" });
    expect(await getStudentRoadmapHistory()).toEqual([]);
  });

  it("rejects a changed preview fingerprint and a changed saved career goal", async () => {
    const owner = "initial-target";
    await useStudent(owner);
    const review = await firstReview();
    const changed = structuredClone(review.preview);
    changed.milestones[0].tasks[0].activity += " Review your work.";
    vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce({
      status: "ready",
      preview: changed,
    });
    expect(await confirmInitialRoadmap(review.request)).toEqual({ status: "stale" });
    await chooseGoal(owner, "data-analyst");
    expect(await confirmInitialRoadmap(review.request)).toEqual({ status: "stale" });
    expect(await getStudentRoadmapHistory()).toEqual([]);
  });

  it("rejects a diagnostic submitted after the rebuilt preview was read", async () => {
    const owner = "initial-diagnostic";
    await useStudent(owner);
    await ratings(owner, 3);
    const draft = await startSyntheticDiagnostic(owner);
    const review = await firstReview();
    const before = await getStudentRoadmapPreview();
    vi.mocked(getStudentRoadmapPreview).mockImplementationOnce(async () => {
      await submitSyntheticDiagnostic(owner, draft);
      return before;
    });
    expect(await confirmInitialRoadmap(review.request)).toEqual({ status: "stale" });
    expect(await getStudentRoadmapHistory()).toEqual([]);
    const refreshed = await firstReview();
    await expect(confirmInitialRoadmap(refreshed.request)).rejects.toMatchObject({
      digest: expect.stringContaining(";/dashboard/roadmap;"),
    });
    expect((await getStudentActiveRoadmap())?.preview).toStrictEqual(refreshed.preview);
  });

  it("keeps failed previews and saves private, read-only and retryable", async () => {
    await useStudent("initial-failure");
    const review = await firstReview();
    const planner = vi.mocked(getStudentRoadmapPreview);
    planner.mockRejectedValueOnce(new Error("Private synthetic diagnostic error"));
    const failed = renderToStaticMarkup(await openPreview());
    expect(failed).toContain("We couldn’t generate your preview");
    expect(failed).not.toContain("Private synthetic diagnostic error");
    planner.mockRejectedValueOnce(new Error("Private synthetic save error"));
    expect(await confirmInitialRoadmap(review.request)).toEqual({ status: "failed" });
    expect(await getStudentRoadmapHistory()).toEqual([]);
    await expect(confirmInitialRoadmap(review.request)).rejects.toMatchObject({
      digest: expect.stringContaining(";/dashboard/roadmap;"),
    });
  });
});

describe("protected roadmap pages and completion action", () => {
  it("redirects signed-out visitors from both pages and the completion action", async () => {
    for (const open of [
      () => RoadmapPage({}),
      () => renderVersion(randomUUID()),
      () => submitCompletion(randomUUID()),
    ]) {
      session.mockImplementationOnce(async () => redirect("/login"));
      await expect(open()).rejects.toMatchObject({
        digest: expect.stringContaining("NEXT_REDIRECT;replace;/login;"),
      });
    }
  });

  it("shows distinct empty states for a supported goal and an unavailable goal", async () => {
    await useStudent("roadmap-empty");
    const empty = renderToStaticMarkup(await RoadmapPage({}));
    expect(empty).toContain("no saved roadmap");
    expect(empty).not.toContain("Skill development sequence");
    vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce({
      status: "no-supported-saved-goal",
    });
    const unsupported = renderToStaticMarkup(await RoadmapPage({}));
    expect(unsupported).toContain("Choose a supported career goal");
    expect(unsupported).toContain("/onboarding?step=2");
  });

  it("renders saved milestones and tasks in order and refreshes progress after a completion", async () => {
    await useStudent("roadmap-view");
    const version = await initial();
    const previewReads = vi.mocked(getStudentRoadmapPreview).mock.calls.length;
    const markup = renderToStaticMarkup(await RoadmapPage({}));
    expect(getStudentRoadmapPreview).toHaveBeenCalledTimes(previewReads);
    expect(markup).toContain("Frontend Developer roadmap");
    expect(markup).toContain("Current active version: Revision 1");
    const sections = markup.match(
      /<nav aria-label="Roadmap sections"[^>]*>(.*?)<\/nav>/,
    )?.[1];
    expect(sections).toBeDefined();
    expect(sections).toContain("flex flex-wrap");
    for (const [target, label] of [
      ["skill-sequence-heading", "Skill development sequence"],
      ["roadmap-milestone-core", "Core skills"],
      ["roadmap-milestone-supporting", "Supporting skills"],
      ["roadmap-adaptation", "Roadmap updates"],
      ["roadmap-history", "Roadmap history"],
    ]) {
      expect(sections).toMatch(new RegExp(`href="#${target}"[^>]*>${label}</a>`));
      expect(
        markup.match(new RegExp(`id="${target}" tabindex="-1"`, "g")),
      ).toHaveLength(1);
    }
    expect(markup.match(/href="#roadmap-adaptation"/g)).toHaveLength(1);
    expect(markup).toContain('<h2 id="skill-sequence-heading"');
    expect(markup).toContain("Skills in the same stage can be practised in parallel.");
    const stageOne = markup.indexOf("Stage 1");
    const stageTwo = markup.indexOf("Stage 2");
    expect(stageOne).toBeGreaterThan(-1);
    expect(stageOne).toBeLessThan(stageTwo);
    expect(markup.slice(stageOne, stageTwo)).toMatch(/>HTML<.*>JavaScript<.*>Git</);
    expect(markup.slice(stageTwo)).toMatch(/>CSS<.*>Accessibility<.*>React</);
    expect(markup).toContain("Core skill");
    expect(markup).toContain("Supporting skill");
    expect(markup).toContain("Recommended first");
    expect(markup).toContain(
      "Working with markup first gives you a concrete structure",
    );
    expect(markup).not.toContain("Activity prerequisite");
    expect(markup).toContain("Approximate practice time");
    expect(markup).toContain("25–45 min");
    expect(markup).toContain("Not estimated");
    const taskLinks = [...markup.matchAll(/href="#(roadmap-task-[^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(taskLinks).toHaveLength(6);
    expect(new Set(taskLinks).size).toBe(6);
    for (const id of taskLinks) expect(markup).toContain(`id="${id}" tabindex="-1"`);
    expect(markup).toContain('aria-label="Task 1: HTML, Planned"');
    expect(markup).toContain("No tasks marked complete yet.");
    expect(markup).toContain("Completion criteria");
    expect(markup).toContain("Why this task?");
    expect(markup).toContain("Planned");
    expect(markup).toContain(
      `aria-label="Mark as complete: Structure a form with semantic HTML."`,
    );
    const saved = await getStudentRoadmapVersion(version.id);
    if (!saved) throw new Error("Expected a saved roadmap.");
    const positions = saved.preview.milestones.flatMap(({ tasks }) =>
      tasks.map(({ objective }) => markup.indexOf(objective)),
    );
    expect(
      positions.every(
        (position, index) =>
          position >= 0 && (index === 0 || position > positions[index - 1]),
      ),
    ).toBe(true);
    expect(markup.indexOf('id="roadmap-milestone-core"')).toBeLessThan(
      markup.indexOf('id="roadmap-milestone-supporting"'),
    );
    vi.mocked(revalidatePath).mockClear();
    await expect(submitCompletion(version.id)).resolves.toEqual({ completed: true });
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/roadmap");
    const refreshed = renderToStaticMarkup(await RoadmapPage({}));
    expect(refreshed).toContain("1 of 6 tasks completed");
    expect(refreshed).toContain('aria-label="Task 1: HTML, Completed"');
    expect(refreshed).toContain(
      `aria-label="Completed: Structure a form with semantic HTML."`,
    );
    expect(refreshed).toContain("Planned");
  });

  it("keeps the roadmap and completion controls available if sequence derivation is unavailable", async () => {
    await useStudent("roadmap-sequence-unavailable");
    await initial();
    const derivation = vi
      .spyOn(sequenceDerivation, "deriveSkillDevelopmentSequence")
      .mockReturnValueOnce({ status: "unavailable", reason: "unsupported-version" });
    try {
      const markup = renderToStaticMarkup(await RoadmapPage({}));
      expect(markup).toContain(
        "A suggested sequence is unavailable for this roadmap version.",
      );
      expect(markup).not.toContain("Stage 1");
      expect(markup).toContain("Core skills");
      expect(markup).toContain("Mark as complete");
    } finally {
      derivation.mockRestore();
    }
  });

  it("shows owned archived history and blocks older, archived and foreign versions from mutation", async () => {
    await useStudent("roadmap-history-owner");
    const first = await initial();
    const second = await reviseFrom(first.id);
    const readOnly = await submitCompletion(first.id);
    expect(readOnly).toEqual({ error: expect.stringContaining("unavailable") });
    await expect(submitCompletion(second.id)).resolves.toEqual({ completed: true });
    await chooseGoal("roadmap-history-owner", "data-analyst");
    const third = await reviseFrom(second.id);
    const markup = renderToStaticMarkup(await RoadmapPage({}));
    expect(markup).toContain(`/dashboard/roadmap/${second.id}`);
    expect(markup).toContain(`/dashboard/roadmap/${first.id}`);
    expect(markup).toContain("Archived roadmap");
    expect(markup).not.toContain(`/dashboard/roadmap/${third.id}`);
    expect(markup).toContain('aria-label="Task 1: SQL, Planned"');
    expect(markup).not.toContain('aria-label="Task 1: HTML, Completed"');
    const previewReads = vi.mocked(getStudentRoadmapPreview).mock.calls.length;
    const historical = await renderVersion(second.id);
    const earlier = await renderVersion(first.id);
    expect(getStudentRoadmapPreview).toHaveBeenCalledTimes(previewReads);
    expect(historical).toContain("Archived roadmap");
    expect(historical).toContain('aria-label="Roadmap sections"');
    expect(historical).toContain('href="#roadmap-milestone-core"');
    expect(historical).toContain('href="/dashboard/roadmap">Back to career roadmap');
    expect(historical).not.toMatch(
      /href="#roadmap-adaptation"|href="#roadmap-history"/,
    );
    expect(historical).toContain("1 of 6 tasks completed");
    expect(historical).toContain('aria-label="Task 1: HTML, Completed"');
    expect(historical).toContain(
      'href="#roadmap-task-frontend-developer:html:gather-evidence"',
    );
    expect(historical).not.toContain('aria-label="Task 1: SQL, Planned"');
    expect(earlier).toContain('aria-label="Task 1: HTML, Planned"');
    expect(earlier).not.toContain('aria-label="Task 1: HTML, Completed"');
    expect(historical).not.toContain("Mark as complete");
    expect(await submitCompletion(second.id)).toEqual(readOnly);

    await useStudent("roadmap-history-other");
    expect(await getStudentRoadmapHistory()).toEqual([]);
    const otherRoadmap = renderToStaticMarkup(await RoadmapPage({}));
    expect(otherRoadmap).not.toContain(second.id);
    expect(otherRoadmap).not.toContain("Skill development sequence");
    await expect(renderVersion(second.id)).rejects.toMatchObject({
      digest: expect.stringContaining(";404"),
    });
    expect(await submitCompletion(third.id)).toEqual(readOnly);
    expect(await completionsFor(first.id)).toEqual([]);
    expect(await completionsFor(second.id)).toHaveLength(1);
    expect(await completionsFor(third.id)).toEqual([]);
  });

  it("labels the current revision and uses the stored generation and save timestamps on both views", async () => {
    await useStudent("roadmap-history-dates");
    const first = await initial();
    const current = await reviseFrom(first.id);
    const generatedAt = new Date("2026-12-01T09:00:00.000Z");
    const createdAt = new Date("2026-12-01T12:00:00.000Z");
    await db
      .update(roadmapVersions)
      .set({ generatedAt, createdAt })
      .where(eq(roadmapVersions.id, first.id));

    expect(await getStudentRoadmapHistory()).toMatchObject([
      { id: current.id },
      { id: first.id, generatedAt, createdAt },
    ]);
    const active = renderToStaticMarkup(await RoadmapPage({}));
    expect(active).toContain("Current active version: Revision 2");
    expect(active).toContain("Previous version");
    expect(active).toContain(`href="/dashboard/roadmap/${first.id}"`);
    expect(active).not.toContain(`href="/dashboard/roadmap/${current.id}"`);
    for (const markup of [active, await renderVersion(first.id)]) {
      expect(markup).toMatch(
        /Generated:<\/dt>\s*<dd[^>]*><time dateTime="2026-12-01T09:00:00\.000Z"/,
      );
      expect(markup).toMatch(
        /Saved:<\/dt>\s*<dd[^>]*><time dateTime="2026-12-01T12:00:00\.000Z"/,
      );
    }
  });

  it("returns safe errors without refreshing or writing when completion fails", async () => {
    await useStudent("roadmap-ui-error");
    const version = await initial();
    await local.exec(`
      CREATE FUNCTION fixture_deny_roadmap_action() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        RAISE EXCEPTION 'synthetic private database error';
      END;
      $$;
      CREATE TRIGGER fixture_deny_roadmap_action BEFORE INSERT ON roadmap_task_completions
        FOR EACH ROW WHEN (NEW.owner_id = 'roadmap-ui-error')
        EXECUTE FUNCTION fixture_deny_roadmap_action();
    `);
    try {
      vi.mocked(revalidatePath).mockClear();
      await expect(submitCompletion(version.id)).resolves.toEqual({
        error: "We couldn’t confirm the completion. Try again in a moment.",
      });
      expect(revalidatePath).not.toHaveBeenCalled();
      expect(await completionsFor(version.id)).toEqual([]);
    } finally {
      await local.exec(
        "DROP TRIGGER fixture_deny_roadmap_action ON roadmap_task_completions",
      );
    }
  });
});

function openAdaptationReview() {
  return RoadmapPage({ searchParams: Promise.resolve({ review: "updates" }) }).then(
    renderToStaticMarkup,
  );
}

describe("protected active roadmap adaptation UI", () => {
  it("shows empty and keep states and never shows adaptation on historical pages", async () => {
    await useStudent("adapt-ui-empty");
    expect(await openAdaptationReview()).toContain(
      "Roadmap updates are available once you have a saved roadmap.",
    );
    const first = await initial();
    const review = await openAdaptationReview();
    expect(review).toContain("No revision needed");
    expect(review).toContain("Go to the next suggested task");
    expect(review).not.toContain("Apply revision");
    expect(await renderVersion(first.id)).not.toContain("Roadmap updates");
  });

  it("shows a goal proposal and retained history, keeps the raw comparison token out of markup, and refreshes only after confirmation", async () => {
    const owner = "adapt-ui-confirm";
    await useStudent(owner);
    const first = await initial();
    await completeStudentRoadmapTask({ versionId: first.id, taskKey: htmlTaskKey });
    await chooseGoal(owner, "data-analyst");
    const { request } = await requestAdaptation();
    const markup = await openAdaptationReview();
    expect(markup).toContain("Revision proposed");
    expect(markup).toContain("Your saved goal is now Data Analyst");
    expect(markup).toContain("Saved completions kept in history");
    expect(markup).toContain("Apply revision");
    expect(markup).toContain("Keep current roadmap");
    expect(markup).not.toContain(request.comparisonToken);
    expect(renderToStaticMarkup(await RoadmapPage({}))).not.toContain("Apply revision");
    expect(await getStudentRoadmapHistory()).toHaveLength(1);

    vi.mocked(revalidatePath).mockClear();
    await expect(confirmRoadmapRevision(request)).resolves.toEqual({
      status: "saved",
      role: "Data Analyst",
      revision: 1,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard/roadmap");
    expect(await openAdaptationReview()).toContain("Data Analyst roadmap");
    expect(await renderVersion(first.id)).toContain("Archived roadmap");
    expect(await renderVersion(first.id)).not.toContain("Apply revision");
  });

  it("shows diagnostic provenance, limitations, and expected carry-forward beside existing completion controls", async () => {
    const owner = "adapt-ui-diagnostic";
    await useStudent(owner);
    await ratings(owner, 3);
    const first = await initial();
    await completeStudentRoadmapTask({
      versionId: first.id,
      taskKey: "frontend-developer:git:gather-evidence",
    });
    await submitSyntheticDiagnostic(owner, await startSyntheticDiagnostic(owner));
    const markup = await openAdaptationReview();
    expect(markup).toContain("New evidence from a submitted diagnostic");
    expect(markup).toContain("Diagnostic v1");
    expect(markup).toContain("2 questions");
    expect(markup).toContain("No submitted assessment evidence for this skill.");
    expect(markup).toContain("Self-reported confidence");
    expect(markup).toContain("Saved completions that carry forward");
    expect(markup).toContain("Track and explain a small change.");
    expect(markup).toContain("Skill development sequence");
    expect(markup).toContain("Mark as complete");
    const { request } = await requestAdaptation();
    await expect(submitCompletion(first.id)).resolves.toEqual({ completed: true });
    vi.mocked(revalidatePath).mockClear();
    await expect(confirmRoadmapRevision(request)).resolves.toEqual({ status: "stale" });
    expect(revalidatePath).not.toHaveBeenCalled();
    expect(await getStudentRoadmapHistory()).toHaveLength(1);
  });

  it("handles unavailable review, review failure, and signed-out confirmation safely", async () => {
    await useStudent("adapt-ui-unavailable");
    await initial();
    vi.mocked(getStudentRoadmapPreview).mockResolvedValueOnce({
      status: "no-supported-saved-goal",
    });
    const unavailable = await openAdaptationReview();
    expect(unavailable).toContain(
      "Your saved career goal has no supported roadmap preview.",
    );
    expect(unavailable).not.toContain("Apply revision");
    vi.mocked(getStudentRoadmapPreview).mockRejectedValueOnce(
      new Error("private fixture details"),
    );
    const failed = await openAdaptationReview();
    expect(failed).toContain("We couldn’t review your roadmap.");
    expect(failed).not.toContain("private fixture details");
    expect(failed).toContain("Review again");
    await expect(confirmRoadmapRevision({ candidate: "forged" })).resolves.toEqual({
      status: "failed",
    });
    session.mockImplementationOnce(async () => redirect("/login"));
    await expect(confirmRoadmapRevision({})).rejects.toMatchObject({
      digest: expect.stringContaining("NEXT_REDIRECT;replace;/login;"),
    });
  });
});
