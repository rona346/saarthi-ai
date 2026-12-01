import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentResponses,
  assessmentSkillEvidence,
} from "@/server/db/schema/assessment";
import { user } from "@/server/db/schema/auth";
import { saveStudentOnboarding } from "@/server/onboarding/store";
import { getStudentIntelligenceProfile } from "./student-profile";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ requireVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => db) }));

const local = new PGlite();
const db = drizzle({ client: local });
const submittedAt = new Date("2026-12-01T09:00:00Z");
const requireStudent = vi.mocked(requireVerifiedStudent);

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await db.insert(user).values(
    ["owner", "other", "empty"].map((id) => ({
      id,
      name: "Private fixture name",
      email: `${id}@example.test`,
      emailVerified: true,
    })),
  );
  for (const id of ["owner", "other"]) {
    await saveStudentOnboarding(db, id, {
      step: "1",
      educationLevel: "undergraduate",
      program: id === "owner" ? "BCA" : "BBA",
      academicStatus: "year-2",
    });
  }
  await saveStudentOnboarding(db, "owner", {
    step: "2",
    targetRole: "data-analyst",
    interests: ["frontend-developer"],
  });
  await saveStudentOnboarding(db, "owner", {
    step: "3",
    selection: { mode: "rate", ratings: [{ skillSlug: "html", confidence: 4 }] },
  });

  const [earlier, latest, draft] = await db
    .insert(assessmentAttempts)
    .values([
      {
        userId: "owner",
        versionId: "frontend-v1",
        attemptNumber: 1,
        submittedAt: new Date("2026-11-30T09:00:00Z"),
        totalPoints: 1,
        maxPoints: 2,
      },
      {
        userId: "owner",
        versionId: "frontend-v1",
        attemptNumber: 2,
        submittedAt,
        totalPoints: 0,
        maxPoints: 2,
      },
      { userId: "owner", versionId: "frontend-v1", attemptNumber: 3 },
    ])
    .returning({ id: assessmentAttempts.id });
  await db.insert(assessmentSkillEvidence).values([
    {
      attemptId: earlier.id,
      skillSlug: "css",
      awardedPoints: 1,
      maxPoints: 2,
      questionCount: 2,
    },
    {
      attemptId: latest.id,
      skillSlug: "html",
      awardedPoints: 0,
      maxPoints: 2,
      questionCount: 2,
    },
  ]);
  await db.insert(assessmentResponses).values({
    attemptId: draft.id,
    versionId: "frontend-v1",
    questionId: "semantic-article",
    answers: { element: "Private fixture response" },
  });
}, 30_000);

afterAll(() => local.close());
beforeEach(() => vi.clearAllMocks());

describe("student intelligence profile", () => {
  it("uses latest submitted evidence with provenance while keeping confidence distinct", async () => {
    requireStudent.mockResolvedValueOnce({ id: "owner", name: "Private fixture name" });
    expect(await getStudentIntelligenceProfile()).toEqual({
      academicBackground: {
        educationLevel: "undergraduate",
        program: "BCA",
        academicStatus: "year-2",
      },
      onboarding: { completedStep: 3, skillsSkipped: false },
      careerInterests: ["frontend-developer"],
      targetRole: "data-analyst",
      selfReportedSkills: [
        { source: "self-reported", skillSlug: "html", confidence: 4 },
      ],
      verifiedDiagnostic: {
        source: "assessment-verified",
        assessmentVersion: { id: "frontend-v1", number: 1 },
        sourceRole: "frontend-developer",
        submittedAt: submittedAt.toISOString(),
        skills: [
          { skillSlug: "html", awardedPoints: 0, maxPoints: 2, questionCount: 2 },
        ],
      },
    });
  });

  it("scopes incomplete profiles and missing evidence to the signed-in student", async () => {
    requireStudent.mockResolvedValueOnce({ id: "other", name: "Private fixture name" });
    expect(await getStudentIntelligenceProfile()).toEqual({
      academicBackground: {
        educationLevel: "undergraduate",
        program: "BBA",
        academicStatus: "year-2",
      },
      onboarding: { completedStep: 1, skillsSkipped: null },
      careerInterests: [],
      targetRole: null,
      selfReportedSkills: [],
      verifiedDiagnostic: null,
    });
  });

  it("returns explicit empty data when the student has not started onboarding", async () => {
    requireStudent.mockResolvedValueOnce({ id: "empty", name: "Private fixture name" });
    expect(await getStudentIntelligenceProfile()).toEqual({
      academicBackground: null,
      onboarding: { completedStep: 0, skillsSkipped: null },
      careerInterests: [],
      targetRole: null,
      selfReportedSkills: [],
      verifiedDiagnostic: null,
    });
  });

  it("requires a verified session before accessing the database", async () => {
    const redirect = new Error("Sign-in required");
    requireStudent.mockRejectedValueOnce(redirect);
    await expect(getStudentIntelligenceProfile()).rejects.toBe(redirect);
    expect(getDatabase).not.toHaveBeenCalled();
  });
});
