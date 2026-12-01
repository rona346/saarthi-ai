import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentSkillEvidence,
} from "@/server/db/schema/assessment";
import { user } from "@/server/db/schema/auth";
import { saveStudentOnboarding } from "@/server/onboarding/store";
import { getCareerRoleDefinition } from "./role-catalog";
import { getStudentSkillGapAnalysis } from "./skill-gap";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ requireVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => db) }));

const local = new PGlite();
const db = drizzle({ client: local });
const verifiedStudent = vi.mocked(requireVerifiedStudent);
const submittedAt = new Date("2026-12-01T09:00:00.000Z");

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  for (const id of ["student-a", "student-b", "student-c"]) {
    await db
      .insert(user)
      .values({ id, email: `${id}@example.test`, name: id, emailVerified: true });
    await saveStudentOnboarding(db, id, {
      step: "1",
      educationLevel: "undergraduate",
      program: "BCA",
      academicStatus: "year-2",
    });
  }
  await saveStudentOnboarding(db, "student-a", {
    step: "2",
    targetRole: "frontend-developer",
    interests: [],
  });
  await saveStudentOnboarding(db, "student-a", {
    step: "3",
    selection: {
      mode: "rate",
      ratings: [
        { skillSlug: "css", confidence: 4 },
        { skillSlug: "git", confidence: 3 },
      ],
    },
  });
  const [attempt, draft] = await db
    .insert(assessmentAttempts)
    .values([
      {
        userId: "student-a",
        versionId: "frontend-v1",
        attemptNumber: 1,
        submittedAt,
        totalPoints: 5,
        maxPoints: 10,
      },
      { userId: "student-b", versionId: "frontend-v1", attemptNumber: 1 },
      {
        userId: "student-c",
        versionId: "frontend-v1",
        attemptNumber: 1,
        submittedAt,
        totalPoints: 5,
        maxPoints: 10,
      },
    ])
    .returning({ id: assessmentAttempts.id });
  await db.insert(assessmentSkillEvidence).values([
    {
      attemptId: attempt.id,
      skillSlug: "html",
      awardedPoints: 3,
      maxPoints: 4,
      questionCount: 2,
    },
    {
      attemptId: attempt.id,
      skillSlug: "css",
      awardedPoints: 1,
      maxPoints: 3,
      questionCount: 2,
    },
    {
      attemptId: attempt.id,
      skillSlug: "javascript",
      awardedPoints: 1,
      maxPoints: 1,
      questionCount: 1,
    },
    {
      attemptId: draft.id,
      skillSlug: "html",
      awardedPoints: 4,
      maxPoints: 4,
      questionCount: 2,
    },
  ]);
}, 30_000);

afterAll(() => local.close());
beforeEach(() => vi.resetAllMocks());

describe("authenticated skill gap analysis", () => {
  it("classifies assessed, reported, limited and unobserved skills separately", async () => {
    verifiedStudent.mockResolvedValueOnce({ id: "student-a", name: "Student A" });
    const result = await getStudentSkillGapAnalysis("frontend-developer");
    expect(
      result?.skills.map(({ skillSlug, classification }) => [
        skillSlug,
        classification,
      ]),
    ).toEqual([
      ["html", "demonstrated"],
      ["css", "practice-priority"],
      ["javascript", "limited-assessment-evidence"],
      ["accessibility", "no-available-evidence"],
      ["react", "no-available-evidence"],
      ["git", "self-reported-only"],
    ]);
    expect(result?.skills.find(({ skillSlug }) => skillSlug === "css")).toMatchObject({
      assessmentEvidence: {
        skillSlug: "css",
        awardedPoints: 1,
        maxPoints: 3,
        questionCount: 2,
      },
      selfReportedEvidence: {
        source: "self-reported",
        skillSlug: "css",
        confidence: 4,
      },
    });
    expect(result?.skills.find(({ skillSlug }) => skillSlug === "git")).toMatchObject({
      selfReportedEvidence: { source: "self-reported", confidence: 3 },
      assessmentEvidence: null,
    });
    expect(
      result?.skills.find(({ skillSlug }) => skillSlug === "javascript"),
    ).toMatchObject({
      assessmentEvidence: { awardedPoints: 1, maxPoints: 1, questionCount: 1 },
      selfReportedEvidence: null,
    });
  });

  it("uses the requested role and catalog priorities while retaining the source assessment role", async () => {
    verifiedStudent.mockResolvedValue({ id: "student-a", name: "Student A" });
    const backend = await getStudentSkillGapAnalysis("backend-developer");
    const tester = await getStudentSkillGapAnalysis("software-tester");
    expect(backend).toMatchObject({
      catalogVersion: 1,
      targetRole: { slug: "backend-developer", label: "Backend Developer" },
      diagnostic: {
        source: "assessment-verified",
        assessmentVersion: { id: "frontend-v1", number: 1 },
        sourceRole: "frontend-developer",
        submittedAt: submittedAt.toISOString(),
      },
    });
    expect(
      backend?.skills.find(({ skillSlug }) => skillSlug === "javascript"),
    ).toMatchObject({
      priority: "core",
      rationale: getCareerRoleDefinition("backend-developer")?.skills[0].rationale,
      rationaleSource: {
        title: expect.any(String),
        url: expect.stringMatching(/^https:/),
      },
    });
    expect(backend?.skills.find(({ skillSlug }) => skillSlug === "sql")).toMatchObject({
      priority: "core",
      classification: "no-available-evidence",
      assessmentEvidence: null,
    });
    expect(backend?.skills.some(({ skillSlug }) => skillSlug === "html")).toBe(false);
    expect(
      tester?.skills.find(({ skillSlug }) => skillSlug === "javascript"),
    ).toMatchObject({
      priority: "supporting",
      classification: "limited-assessment-evidence",
    });
  });

  it("preserves submission provenance even if the submission has no skill rows", async () => {
    verifiedStudent.mockResolvedValueOnce({ id: "student-c", name: "Student C" });
    const result = await getStudentSkillGapAnalysis("frontend-developer");
    expect(result?.diagnostic?.assessmentVersion.id).toBe("frontend-v1");
    expect(
      result?.skills.every(
        ({ classification }) => classification === "no-available-evidence",
      ),
    ).toBe(true);
  });

  it("only reads the signed-in student's evidence and ignores drafts", async () => {
    verifiedStudent.mockResolvedValueOnce({ id: "student-a", name: "Student A" });
    expect(
      (await getStudentSkillGapAnalysis("frontend-developer"))?.skills[0],
    ).toMatchObject({
      skillSlug: "html",
      classification: "demonstrated",
    });
    verifiedStudent.mockResolvedValueOnce({ id: "student-b", name: "Student B" });
    const result = await getStudentSkillGapAnalysis("frontend-developer");
    expect(result?.diagnostic).toBeNull();
    expect(result?.skills).toHaveLength(6);
    for (const skill of result?.skills ?? []) {
      expect(skill).toMatchObject({
        classification: "no-available-evidence",
        selfReportedEvidence: null,
        assessmentEvidence: null,
      });
    }
  });

  it("requires a verified session before accessing student data", async () => {
    verifiedStudent.mockRejectedValueOnce(new Error("Verification required"));
    await expect(getStudentSkillGapAnalysis("frontend-developer")).rejects.toThrow(
      "Verification required",
    );
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it("rejects unknown targets without reading student data", async () => {
    await expect(getStudentSkillGapAnalysis("unknown-role")).resolves.toBeNull();
    expect(verifiedStudent).not.toHaveBeenCalled();
    expect(getDatabase).not.toHaveBeenCalled();
  });
});
