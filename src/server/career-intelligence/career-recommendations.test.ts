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
import { getStudentCareerRecommendations } from "./career-recommendations";
import { getStudentCareerSuitability } from "./career-suitability";
import { careerRoleCatalogV1 } from "./role-catalog";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ requireVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => db) }));

const local = new PGlite();
const db = drizzle({ client: local });
const session = vi.mocked(requireVerifiedStudent);
const studentA = { id: "student-a", name: "Student A" };
const studentB = { id: "student-b", name: "Student B" };
const submittedAt = new Date("2026-12-01T09:00:00.000Z");

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(user).values(
    [studentA, studentB].map((student) => ({
      ...student,
      email: `${student.id}@example.test`,
      emailVerified: true,
    })),
  );
  await saveStudentOnboarding(db, studentA.id, {
    step: "1",
    educationLevel: "undergraduate",
    program: "BCA",
    academicStatus: "year-2",
  });
  await saveStudentOnboarding(db, studentA.id, {
    step: "2",
    targetRole: "frontend-developer",
    interests: ["backend-developer"],
  });
  await saveStudentOnboarding(db, studentA.id, {
    step: "3",
    selection: {
      mode: "rate",
      ratings: [
        { skillSlug: "react", confidence: 4 },
        { skillSlug: "css", confidence: 4 },
      ],
    },
  });
  const [attempt] = await db
    .insert(assessmentAttempts)
    .values({
      userId: studentA.id,
      versionId: "frontend-v1",
      attemptNumber: 1,
      submittedAt,
      totalPoints: 8,
      maxPoints: 10,
    })
    .returning({ id: assessmentAttempts.id });
  await db.insert(assessmentSkillEvidence).values(
    [
      { skillSlug: "html", awardedPoints: 3, maxPoints: 3, questionCount: 2 },
      { skillSlug: "css", awardedPoints: 1, maxPoints: 3, questionCount: 2 },
      { skillSlug: "javascript", awardedPoints: 3, maxPoints: 3, questionCount: 2 },
      { skillSlug: "accessibility", awardedPoints: 1, maxPoints: 1, questionCount: 1 },
    ].map((skill) => ({ ...skill, attemptId: attempt.id })),
  );
}, 30_000);

afterAll(() => local.close());
beforeEach(() => vi.resetAllMocks());

describe("authenticated career recommendations", () => {
  it("returns the five catalog roles in catalog order with explainable decisions", async () => {
    session.mockResolvedValueOnce(studentA);
    const results = await getStudentCareerRecommendations();
    expect(results?.map(({ targetRole }) => targetRole.slug)).toEqual(
      careerRoleCatalogV1.roles.map(({ roleSlug }) => roleSlug),
    );
    expect(results?.map(({ recommendation }) => recommendation)).toEqual([
      "recommended",
      "worth-exploring",
      "insufficient-evidence",
      "insufficient-evidence",
      "insufficient-evidence",
    ]);
    expect(results?.[0]).toMatchObject({
      reason: expect.stringContaining("demonstrated some role skills"),
      signals: { statedGoal: true, statedInterest: false },
      explanation: {
        demonstratedSkillSlugs: ["html", "javascript"],
        selfReportedSkillSlugs: ["css", "react"],
        sharedSkillsDemonstratedInAnotherRole: [],
      },
    });
    expect(results?.[1]).toMatchObject({
      signals: { statedGoal: false, statedInterest: true },
      explanation: {
        demonstratedSkillSlugs: [],
        sharedSkillsDemonstratedInAnotherRole: ["javascript"],
        corePracticeSkillSlugs: [],
        evidenceLimitations: expect.arrayContaining([
          { skillSlug: "javascript", limitation: "different-role-diagnostic" },
          { skillSlug: "sql", limitation: "no-assessment-evidence" },
        ]),
      },
    });
    expect(session).toHaveBeenCalledTimes(1);
  });

  it("separates next practice steps from opportunities to gather evidence", async () => {
    session.mockResolvedValueOnce(studentA);
    const result = (await getStudentCareerRecommendations("frontend-developer"))?.[0];
    expect(result?.explanation.corePracticeSkillSlugs).toEqual(["css"]);
    expect(result?.nextSkillSuggestions).toEqual([
      {
        skillSlug: "css",
        action: "practice",
        limitation: null,
        exercise: expect.stringContaining("card layout"),
        rationale: result?.skills.find(({ skillSlug }) => skillSlug === "css")
          ?.rationale,
      },
      {
        skillSlug: "accessibility",
        action: "gather-evidence",
        limitation: "single-question",
        exercise: expect.stringContaining("keyboard"),
        rationale: result?.skills.find(({ skillSlug }) => skillSlug === "accessibility")
          ?.rationale,
      },
    ]);
    expect(result?.skills.find(({ skillSlug }) => skillSlug === "css")).toMatchObject({
      selfReportedEvidence: { source: "self-reported", confidence: 4 },
      assessmentEvidence: { awardedPoints: 1, maxPoints: 3, questionCount: 2 },
    });
    expect(
      result?.skills.find(({ skillSlug }) => skillSlug === "react")?.assessmentEvidence,
    ).toBeNull();
  });

  it("preserves all suitability fields and exact assessment provenance", async () => {
    session.mockResolvedValue(studentA);
    const evaluations = await getStudentCareerSuitability();
    const results = await getStudentCareerRecommendations();
    expect(results).toHaveLength(5);
    evaluations?.forEach((evaluation, index) => {
      expect(results?.[index]).toMatchObject(evaluation);
    });
    expect(results?.[1]?.diagnostic).toEqual({
      source: "assessment-verified",
      sourceRole: "frontend-developer",
      assessmentVersion: { id: "frontend-v1", number: 1 },
      submittedAt: submittedAt.toISOString(),
    });
  });

  it("keeps missing evidence neutral and only reads the verified student's records", async () => {
    session.mockResolvedValueOnce(studentA);
    const previous = (await getStudentCareerRecommendations("frontend-developer"))?.[0];
    expect(previous?.recommendation).toBe("recommended");
    session.mockResolvedValueOnce(studentB);
    const result = (await getStudentCareerRecommendations("frontend-developer"))?.[0];
    expect(result).toMatchObject({
      recommendation: "insufficient-evidence",
      diagnostic: null,
      signals: { statedGoal: false, statedInterest: false },
      explanation: {
        demonstratedSkillSlugs: [],
        selfReportedSkillSlugs: [],
        corePracticeSkillSlugs: [],
      },
    });
    expect(
      result?.nextSkillSuggestions.map(({ action, limitation }) => [
        action,
        limitation,
      ]),
    ).toEqual(
      Array.from({ length: 4 }, () => ["gather-evidence", "no-assessment-evidence"]),
    );
  });

  it("rejects unknown roles and caller-supplied identity and requires a verified session", async () => {
    await expect(getStudentCareerRecommendations("unknown")).resolves.toBeNull();
    await expect(
      Reflect.apply(getStudentCareerRecommendations, undefined, [
        { studentId: studentA.id },
      ]),
    ).resolves.toBeNull();
    expect(session).not.toHaveBeenCalled();
    session.mockRejectedValueOnce(new Error("Verification required"));
    await expect(getStudentCareerRecommendations("frontend-developer")).rejects.toThrow(
      "Verification required",
    );
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it("is deterministic and emits no ranking, suitability percentage or readiness claim", async () => {
    session.mockResolvedValue(studentA);
    const results = await getStudentCareerRecommendations();
    expect(results).toEqual(await getStudentCareerRecommendations());
    expect(JSON.stringify(results)).not.toMatch(
      /%|percentage|rank|job[- ]readiness|job[- ]ready|guarantee|employment/i,
    );
  });
});
