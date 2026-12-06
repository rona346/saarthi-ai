import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentVersions,
  roadmapVersions,
  studentCareerGoals,
  studentProfiles,
  studentRoadmaps,
  user,
} from "@/server/db/schema";
import { getDashboardCareerContext } from "./career-context";

const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: "synthetic" }),
}));
vi.mock("@/server/auth", () => ({ getAuth: () => ({ api: { getSession } }) }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => db) }));

const local = new PGlite();
const db = drizzle({ client: local });
const matched = "synthetic-matched";
const mismatched = "synthetic-mismatched";
const empty = "synthetic-empty";
const historical = "synthetic-historical";
const date = new Date("2026-12-04T00:00:00Z");
let olderAttempt: string;
let draftAttempt: string;

function session(id: string, emailVerified = true) {
  getSession.mockResolvedValueOnce({
    user: { id, emailVerified, name: "Synthetic private name" },
  });
}

async function addRoadmap(
  ownerId: string,
  targetRoleSlug: string,
  labels: string[],
  archivedAt: Date | null = null,
) {
  const [roadmap] = await db
    .insert(studentRoadmaps)
    .values({
      ownerId,
      targetRoleSlug,
      createdAt: date,
      archivedAt,
    })
    .returning({ id: studentRoadmaps.id });
  await db.insert(roadmapVersions).values(
    labels.map((targetRoleLabel, index) => ({
      ownerId,
      roadmapId: roadmap.id,
      targetRoleLabel,
      revision: index + 1,
      planningVersion: 1,
      catalogVersion: 1,
      generatedAt: date,
      contentHash: "a".repeat(64),
      saveRequestId: randomUUID(),
    })),
  );
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  for (const id of [matched, mismatched, empty, historical]) {
    await db.insert(user).values({
      id,
      name: "Synthetic private name",
      email: `${id}@example.test`,
      emailVerified: true,
    });
    await db.insert(studentProfiles).values({
      userId: id,
      program: "Synthetic private program",
      educationLevel: "undergraduate",
      academicStatus: "year-2",
    });
  }
  await db.insert(studentCareerGoals).values([
    { userId: matched, roleSlug: "frontend-developer" },
    { userId: mismatched, roleSlug: "data-analyst" },
    { userId: historical, roleSlug: "frontend-developer" },
  ]);
  await addRoadmap(matched, "frontend-developer", [
    "Earlier saved label",
    "Frontend Developer",
  ]);
  await addRoadmap(mismatched, "frontend-developer", ["Frontend Developer"]);
  await addRoadmap(historical, "data-analyst", ["Archived role label"], date);
  await db.insert(assessmentVersions).values({
    id: "synthetic-data-v1",
    roleSlug: "data-analyst",
    version: 1,
    fingerprint: "synthetic",
  });
  const [older, , draft] = await db
    .insert(assessmentAttempts)
    .values([
      {
        userId: mismatched,
        versionId: "frontend-v1",
        attemptNumber: 1,
        submittedAt: date,
        totalPoints: 1,
        maxPoints: 5,
      },
      {
        userId: mismatched,
        versionId: "synthetic-data-v1",
        attemptNumber: 1,
        submittedAt: new Date(date.getTime() + 1_000),
        totalPoints: 2,
        maxPoints: 5,
      },
      { userId: mismatched, versionId: "frontend-v1", attemptNumber: 2 },
    ])
    .returning({ id: assessmentAttempts.id });
  olderAttempt = older.id;
  draftAttempt = draft.id;
}, 30_000);
afterAll(() => local.close());

it("denies unverified or absent sessions before reading the dashboard database", async () => {
  const database = vi.mocked(getDatabase);
  database.mockClear();
  session(matched, false);
  expect(await getDashboardCareerContext()).toEqual({ status: "unavailable" });
  getSession.mockResolvedValueOnce(null);
  expect(await getDashboardCareerContext()).toEqual({ status: "unavailable" });
  expect(database).not.toHaveBeenCalled();
});

it("uses the latest owned active roadmap version and keeps foreign attempt metadata private", async () => {
  session(matched);
  expect(await getDashboardCareerContext(olderAttempt)).toEqual({
    status: "ready",
    goalLabel: "Frontend Developer",
    roadmap: { status: "matches-goal", roleLabel: "Frontend Developer" },
    diagnostic: null,
  });
});

it("attributes the exact submitted attempt and reports both role mismatches", async () => {
  session(mismatched);
  const result = await getDashboardCareerContext(olderAttempt);
  expect(result).toEqual({
    status: "ready",
    goalLabel: "Data Analyst",
    roadmap: { status: "different-goal", roleLabel: "Frontend Developer" },
    diagnostic: { roleLabel: "Frontend Developer", relation: "different-goal" },
  });
  expect(JSON.stringify(result)).not.toMatch(
    /synthetic-|private|answers|email|userId|attemptId|totalPoints/,
  );
  session(mismatched);
  expect(await getDashboardCareerContext(draftAttempt)).toMatchObject({
    diagnostic: null,
  });
});

it("distinguishes missing goal and roadmap while excluding archived plans", async () => {
  session(historical);
  expect(await getDashboardCareerContext()).toMatchObject({
    goalLabel: "Frontend Developer",
    roadmap: { status: "none" },
  });
  session(empty);
  expect(await getDashboardCareerContext()).toEqual({
    status: "ready",
    goalLabel: null,
    roadmap: { status: "none" },
    diagnostic: null,
  });
});

it("returns a safe unavailable state if the read fails", async () => {
  session(matched);
  vi.mocked(getDatabase).mockImplementationOnce(() => {
    throw new Error("Synthetic private error details");
  });
  expect(await getDashboardCareerContext()).toEqual({ status: "unavailable" });
});
