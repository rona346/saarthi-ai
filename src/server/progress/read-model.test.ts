import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentResponses,
  assessmentSkillEvidence,
  assessmentVersions,
  roadmapMilestones,
  roadmapTaskCompletions,
  roadmapTasks,
  roadmapVersions,
  studentCareerGoals,
  studentProfiles,
  studentRoadmaps,
  studentSelfReportedSkills,
  user,
} from "@/server/db/schema";
import { syntheticBank, seedSyntheticBank } from "@/server/assessment/synthetic-bank";
import { getStudentProgress } from "./read-model";
import { getRecentLearningActivity } from "./activity";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => db) }));

const local = new PGlite();
const db = drizzle({ client: local });
const session = vi.mocked(getVerifiedStudent);
const database = vi.mocked(getDatabase);
const owner = "synthetic-progress-owner";
const other = "synthetic-progress-other";
const today = new Date("2026-12-05T12:00:00Z");
const yesterday = new Date("2026-12-04T12:00:00Z");
const versionId = syntheticBank.id;
const secondVersionId = "synthetic-frontend-v2";

async function storedProgressState() {
  const { rows } = await local.query<{ state: string }>(`select jsonb_build_array(
    (select jsonb_agg(p order by user_id) from student_profiles p),
    (select jsonb_agg(a order by id) from assessment_attempts a),
    (select jsonb_agg(r order by attempt_id, question_id) from assessment_responses r),
    (select jsonb_agg(e order by attempt_id, skill_slug) from assessment_skill_evidence e),
    (select jsonb_agg(s order by user_id, skill_slug) from student_self_reported_skills s),
    (select jsonb_agg(v order by id) from roadmap_versions v),
    (select jsonb_agg(c order by task_id) from roadmap_task_completions c)
  )::text as state`);
  return rows;
}

async function plan(ownerId: string, archivedAt: Date | null = null) {
  const [roadmap] = await db
    .insert(studentRoadmaps)
    .values({
      ownerId,
      targetRoleSlug: "frontend-developer",
      createdAt: yesterday,
      archivedAt,
    })
    .returning({ id: studentRoadmaps.id });
  return roadmap.id;
}

async function revision(
  ownerId: string,
  roadmapId: string,
  revisionNumber: number,
  skillSlugs: string[],
) {
  const [version] = await db
    .insert(roadmapVersions)
    .values({
      ownerId,
      roadmapId,
      revision: revisionNumber,
      planningVersion: 1,
      catalogVersion: 1,
      targetRoleLabel: "Frontend Developer",
      generatedAt: yesterday,
      createdAt: new Date(yesterday.getTime() + revisionNumber * 60_000),
      contentHash: "a".repeat(64),
      saveRequestId: randomUUID(),
    })
    .returning({ id: roadmapVersions.id });
  const [milestone] = await db
    .insert(roadmapMilestones)
    .values({
      ownerId,
      versionId: version.id,
      milestoneKey: "core",
      position: 1,
      goal: "Synthetic goal",
    })
    .returning({ id: roadmapMilestones.id });
  return db
    .insert(roadmapTasks)
    .values(
      skillSlugs.map((skillSlug, index) => ({
        ownerId,
        versionId: version.id,
        milestoneId: milestone.id,
        taskKey: `synthetic-${index}`,
        skillSlug,
        purpose: "practice" as const,
        position: index + 1,
        objective: "Synthetic objective",
        activity: "Synthetic activity",
        completionCriteria: ["Synthetic criteria"],
        evidence: {
          assessment: null,
          selfReported: null,
          limitation: "no-assessment-evidence" as const,
        },
        explanation: {
          roleRationale: "Synthetic rationale",
          source: { title: "Synthetic source", url: "https://example.test" },
          evidenceReason: "Synthetic reason",
        },
      })),
    )
    .returning({ id: roadmapTasks.id });
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedSyntheticBank(db);
  for (const id of [owner, other]) {
    await db.insert(user).values({
      id,
      name: "Fixture name",
      email: `${id}@example.test`,
      emailVerified: true,
    });
    await db.insert(studentProfiles).values({
      userId: id,
      educationLevel: "undergraduate",
      program: "Synthetic program",
      academicStatus: "year-2",
    });
    await db
      .insert(studentCareerGoals)
      .values({ userId: id, roleSlug: "frontend-developer" });
  }

  const active = await plan(owner);
  const [previousTask] = await revision(owner, active, 1, ["html", "html", "html"]);
  const [carriedTask] = await revision(owner, active, 2, ["html", "css"]);
  await db.insert(roadmapTaskCompletions).values([
    { ownerId: owner, taskId: previousTask.id, completedAt: yesterday },
    {
      ownerId: owner,
      taskId: carriedTask.id,
      completedAt: yesterday,
      carriedFromTaskId: previousTask.id,
    },
  ]);
  await revision(owner, await plan(owner, today), 7, ["javascript"]);
  const [foreignTask] = await revision(other, await plan(other), 8, ["javascript"]);
  await db
    .insert(roadmapTaskCompletions)
    .values({ ownerId: other, taskId: foreignTask.id, completedAt: today });

  await db.insert(assessmentVersions).values({
    id: secondVersionId,
    roleSlug: "frontend-developer",
    version: 2,
    fingerprint: "synthetic",
  });
  const [older, current, draft] = await db
    .insert(assessmentAttempts)
    .values([
      {
        userId: owner,
        versionId,
        attemptNumber: 1,
        submittedAt: yesterday,
        totalPoints: 2,
        maxPoints: 5,
      },
      {
        userId: owner,
        versionId,
        attemptNumber: 2,
        submittedAt: today,
        totalPoints: 3,
        maxPoints: 5,
      },
      { userId: owner, versionId, attemptNumber: 3, startedAt: today },
      {
        userId: other,
        versionId: secondVersionId,
        attemptNumber: 1,
        submittedAt: today,
        totalPoints: 5,
        maxPoints: 5,
      },
      {
        userId: owner,
        versionId: secondVersionId,
        attemptNumber: 1,
        submittedAt: yesterday,
        totalPoints: 0,
        maxPoints: 5,
      },
    ])
    .returning({ id: assessmentAttempts.id });
  await db.insert(assessmentResponses).values({
    attemptId: current.id,
    versionId,
    questionId: syntheticBank.questions[0].id,
    answers: { fixture: "private-answer-marker" },
  });
  await db.insert(assessmentSkillEvidence).values([
    {
      attemptId: older.id,
      skillSlug: "javascript",
      awardedPoints: 0,
      maxPoints: 1,
      questionCount: 1,
    },
    {
      attemptId: current.id,
      skillSlug: "html",
      awardedPoints: 1,
      maxPoints: 2,
      questionCount: 1,
    },
    {
      attemptId: draft.id,
      skillSlug: "javascript",
      awardedPoints: 1,
      maxPoints: 1,
      questionCount: 1,
    },
  ]);
  await db.insert(studentSelfReportedSkills).values([
    { userId: owner, skillSlug: "html", confidence: 3 },
    { userId: other, skillSlug: "javascript", confidence: 4 },
  ]);
}, 30_000);

afterAll(() => local.close());

describe("owner-scoped progress snapshot on disposable PostgreSQL", () => {
  it("denies missing or unverified sessions before accessing progress data", async () => {
    session.mockResolvedValueOnce(null);
    database.mockClear();
    expect(await getStudentProgress()).toEqual({ version: 1, status: "unauthorized" });
    expect(database).not.toHaveBeenCalled();
  });

  it("reads only the current owned revision and latest submitted comparable scores without changing data", async () => {
    session.mockResolvedValueOnce({ id: owner, name: "Fixture name" });
    const before = await storedProgressState();
    const transaction = vi.spyOn(db, "transaction");
    const result = await getStudentProgress();
    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
    transaction.mockRestore();
    expect(await storedProgressState()).toEqual(before);
    expect(JSON.stringify(result)).not.toContain('"javascript"');
    expect(result).toMatchObject({
      version: 1,
      status: "ready",
      progress: {
        roadmap: {
          status: "ready",
          revision: 2,
          tasks: { completed: 1, total: 2, carriedForward: 1 },
          milestones: { completed: 0, total: 1 },
        },
        assessment: {
          status: "ready",
          version: { id: versionId },
          latest: { awardedPoints: 3, maxPoints: 5 },
          comparison: {
            status: "ready",
            previous: { awardedPoints: 2, maxPoints: 5 },
            pointChange: 1,
          },
        },
        skills: {
          status: "ready",
          items: [
            { skillSlug: "css", assessment: null, confidence: null },
            {
              skillSlug: "html",
              assessment: {
                awardedPoints: 1,
                maxPoints: 2,
                questionCount: 1,
                status: "limited-evidence",
                roleRelevance: "same-role",
              },
              confidence: { rating: 3 },
            },
          ],
        },
      },
    });
    expect(JSON.stringify(result)).not.toMatch(
      /private-answer-marker|synthetic-progress-|example\.test|Fixture name|answers|ownerId|userId|taskId|completionCriteria|signedTicket/,
    );
  });

  it("isolates the other owner and excludes a compatible-looking foreign score", async () => {
    session.mockResolvedValueOnce({ id: other, name: "Fixture name" });
    const result = await getStudentProgress();
    expect(result).toMatchObject({
      status: "ready",
      progress: {
        roadmap: { revision: 8, tasks: { completed: 1, total: 1, carriedForward: 0 } },
        assessment: {
          version: { id: secondVersionId },
          comparison: { status: "limited-evidence" },
        },
        skills: {
          items: [
            { skillSlug: "javascript", assessment: null, confidence: { rating: 4 } },
          ],
        },
      },
    });
    expect(JSON.stringify(result)).not.toContain('"html"');
  });

  it("returns empty sections to a verified student without progress records", async () => {
    session.mockResolvedValueOnce({
      id: "synthetic-empty-owner",
      name: "Fixture name",
    });
    expect(await getStudentProgress()).toEqual({
      version: 1,
      status: "ready",
      progress: {
        roadmap: { status: "no-data" },
        assessment: { status: "no-data" },
        skills: { status: "no-data" },
      },
    });
  });

  it("returns a safe unavailable response when the database fails", async () => {
    session.mockResolvedValueOnce({ id: owner, name: "Fixture name" });
    database.mockImplementationOnce(() => {
      throw new Error("synthetic private database details");
    });
    expect(await getStudentProgress()).toEqual({ version: 1, status: "unavailable" });
  });
});

describe("recent learning activity on disposable PostgreSQL", () => {
  it("uses saved timestamps, excludes drafts and carry-forward rows, and breaks timestamp ties deterministically", async () => {
    session.mockResolvedValueOnce({ id: owner, name: "Fixture name" });
    const activity = await getRecentLearningActivity();
    expect(activity).toMatchObject({ status: "ready" });
    if (activity.status !== "ready") throw new Error("Expected activity.");
    expect(activity.value.map((event) => event.kind)).toEqual([
      "diagnostic-submitted",
      "roadmap-saved",
      "roadmap-saved",
      "roadmap-saved",
      "diagnostic-submitted",
      "diagnostic-submitted",
      "task-completed",
    ]);
    expect(activity.value.filter(({ kind }) => kind === "roadmap-saved")).toEqual(
      [7, 2, 1].map((revision) => ({
        kind: "roadmap-saved",
        occurredAt: new Date(yesterday.getTime() + revision * 60_000).toISOString(),
        roleLabel: "Frontend Developer",
        revision,
      })),
    );
    expect(activity.value.at(-1)).toEqual({
      kind: "task-completed",
      occurredAt: yesterday.toISOString(),
      skillLabel: "HTML",
    });
    expect(JSON.stringify(activity)).not.toMatch(
      /private-answer-marker|synthetic-progress-|example\.test|Fixture name|ownerId|taskId|signedTicket/,
    );
    session.mockResolvedValueOnce({ id: owner, name: "Fixture name" });
    expect(await getRecentLearningActivity()).toEqual(activity);
  });

  it("only returns each verified owner's events and handles empty and unauthorized reads", async () => {
    session.mockResolvedValueOnce({ id: other, name: "Fixture name" });
    const result = await getRecentLearningActivity();
    expect(result).toMatchObject({
      status: "ready",
      value: [
        { kind: "diagnostic-submitted" },
        { kind: "task-completed", skillLabel: "JavaScript" },
        { kind: "roadmap-saved", revision: 8 },
      ],
    });
    session.mockResolvedValueOnce({
      id: "synthetic-empty-owner",
      name: "Fixture name",
    });
    expect(await getRecentLearningActivity()).toEqual({ status: "no-data" });
    session.mockResolvedValueOnce(null);
    database.mockClear();
    expect(await getRecentLearningActivity()).toEqual({ status: "unavailable" });
    expect(database).not.toHaveBeenCalled();
  });

  it("returns exactly the newest 25 events even when older data exists", async () => {
    const id = "synthetic-progress-activity-limit";
    await db.insert(user).values({
      id,
      name: "Fixture name",
      email: `${id}@example.test`,
      emailVerified: true,
    });
    await db.insert(studentProfiles).values({
      userId: id,
      educationLevel: "undergraduate",
      program: "Synthetic program",
      academicStatus: "year-2",
    });
    const roadmapId = await plan(id);
    await db.insert(roadmapVersions).values(
      Array.from({ length: 30 }, (_, index) => ({
        ownerId: id,
        roadmapId,
        revision: index + 1,
        planningVersion: 1,
        catalogVersion: 1,
        targetRoleLabel: "Frontend Developer",
        generatedAt: yesterday,
        createdAt: new Date(yesterday.getTime() + index * 60_000),
        contentHash: "a".repeat(64),
        saveRequestId: randomUUID(),
      })),
    );
    session.mockResolvedValueOnce({ id, name: "Fixture name" });
    const result = await getRecentLearningActivity();
    if (result.status !== "ready") throw new Error("Expected activity.");
    expect(
      result.value.map((event) => event.kind === "roadmap-saved" && event.revision),
    ).toEqual(Array.from({ length: 25 }, (_, index) => 30 - index));
  });
});
