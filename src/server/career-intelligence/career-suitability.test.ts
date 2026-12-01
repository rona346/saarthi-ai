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
import { getStudentCareerSuitability } from "./career-suitability";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ requireVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => db) }));

const local = new PGlite();
const db = drizzle({ client: local });
const session = vi.mocked(requireVerifiedStudent);
const submittedAt = new Date("2026-12-01T09:00:00.000Z");

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  for (const id of ["strong", "partial", "limited", "goal-only", "empty"]) {
    await db
      .insert(user)
      .values({ id, email: `${id}@example.test`, name: id, emailVerified: true });
    if (id === "empty") continue;
    await saveStudentOnboarding(db, id, {
      step: "1",
      educationLevel: "undergraduate",
      program: "BCA",
      academicStatus: "year-2",
    });
    await saveStudentOnboarding(db, id, {
      step: "2",
      targetRole: "frontend-developer",
      interests: id === "strong" ? ["backend-developer"] : [],
    });
    await saveStudentOnboarding(db, id, {
      step: "3",
      selection: { mode: "rate", ratings: [{ skillSlug: "react", confidence: 4 }] },
    });
    if (id === "goal-only") continue;
    const [attempt] = await db
      .insert(assessmentAttempts)
      .values({
        userId: id,
        versionId: "frontend-v1",
        attemptNumber: 1,
        submittedAt,
        totalPoints: id === "strong" ? 10 : id === "partial" ? 3 : 1,
        maxPoints: 10,
      })
      .returning({ id: assessmentAttempts.id });
    const evidence =
      id === "strong"
        ? [
            { skillSlug: "html", awardedPoints: 3, maxPoints: 3, questionCount: 2 },
            { skillSlug: "css", awardedPoints: 2, maxPoints: 2, questionCount: 2 },
            {
              skillSlug: "javascript",
              awardedPoints: 3,
              maxPoints: 3,
              questionCount: 2,
            },
            {
              skillSlug: "accessibility",
              awardedPoints: 2,
              maxPoints: 2,
              questionCount: 2,
            },
          ]
        : [
            id === "partial"
              ? { skillSlug: "html", awardedPoints: 3, maxPoints: 3, questionCount: 2 }
              : { skillSlug: "html", awardedPoints: 1, maxPoints: 1, questionCount: 1 },
          ];
    await db
      .insert(assessmentSkillEvidence)
      .values(evidence.map((skill) => ({ ...skill, attemptId: attempt.id })));
  }
}, 30_000);

afterAll(() => local.close());
beforeEach(() => vi.resetAllMocks());

describe("authenticated career suitability", () => {
  it("evaluates all five roles with one snapshot and separates goal, interest, and academic context", async () => {
    session.mockResolvedValueOnce({ id: "strong", name: "Strong fixture" });
    const roles = await getStudentCareerSuitability();
    expect(roles?.map(({ targetRole }) => targetRole.slug)).toEqual([
      "frontend-developer",
      "backend-developer",
      "data-analyst",
      "product-designer",
      "software-tester",
    ]);
    expect(roles?.[0]).toMatchObject({
      catalogVersion: 1,
      status: "strong-evidence-alignment",
      signals: {
        statedGoal: true,
        statedInterest: false,
        academicContext: { program: "BCA" },
      },
      coverage: {
        diagnosticScope: "same-role",
        core: { total: 4, observed: 4, demonstratedInRole: 4 },
        supporting: { total: 2, observed: 0, demonstratedInRole: 0 },
      },
    });
    expect(roles?.[1]).toMatchObject({
      status: "interest-or-goal-alignment-limited-skill-evidence",
      signals: {
        statedGoal: false,
        statedInterest: true,
        academicContext: { program: "BCA" },
      },
      coverage: {
        diagnosticScope: "different-role",
        core: { observed: 1, demonstratedInRole: 0 },
      },
      diagnostic: {
        source: "assessment-verified",
        sourceRole: "frontend-developer",
        assessmentVersion: { id: "frontend-v1", number: 1 },
        submittedAt: submittedAt.toISOString(),
      },
      uncertainty: expect.arrayContaining([
        expect.stringContaining("Shared skills are context only"),
      ]),
    });
    expect(roles?.[2]?.signals.academicContext).toBeNull();
    expect(roles?.[4]?.status).toBe("insufficient-evidence");
    expect(session).toHaveBeenCalledTimes(1);
    expect(getDatabase).toHaveBeenCalledTimes(1);
  });

  it("reports partial evidence and keeps self-reported confidence separate", async () => {
    session.mockResolvedValueOnce({ id: "partial", name: "Partial fixture" });
    const result = (await getStudentCareerSuitability("frontend-developer"))?.[0];
    expect(result).toMatchObject({
      status: "partial-evidence-alignment",
      coverage: { core: { total: 4, observed: 1, demonstratedInRole: 1 } },
      signals: { selfReportedSkillSlugs: ["react"] },
      uncertainty: expect.arrayContaining([
        expect.stringContaining("no assessment evidence"),
      ]),
    });
    expect(result?.skills.find(({ skillSlug }) => skillSlug === "react")).toMatchObject(
      {
        classification: "self-reported-only",
        assessmentEvidence: null,
        selfReportedEvidence: { confidence: 4, source: "self-reported" },
      },
    );
  });

  it("keeps single-question evidence limited even at full marks", async () => {
    session.mockResolvedValueOnce({ id: "limited", name: "Limited fixture" });
    const result = (await getStudentCareerSuitability("frontend-developer"))?.[0];
    expect(result).toMatchObject({
      status: "interest-or-goal-alignment-limited-skill-evidence",
      coverage: { core: { observed: 1, demonstratedInRole: 0 } },
      uncertainty: expect.arrayContaining([
        expect.stringContaining("Single-question evidence"),
      ]),
    });
    expect(result?.skills[0].assessmentEvidence).toMatchObject({
      awardedPoints: 1,
      questionCount: 1,
    });
  });

  it("reports goal alignment with self-reports and no submitted diagnostic", async () => {
    session.mockResolvedValueOnce({ id: "goal-only", name: "Goal-only fixture" });
    const result = (await getStudentCareerSuitability("frontend-developer"))?.[0];
    expect(result).toMatchObject({
      status: "interest-or-goal-alignment-limited-skill-evidence",
      diagnostic: null,
      signals: {
        statedGoal: true,
        statedInterest: false,
        selfReportedSkillSlugs: ["react"],
      },
      coverage: {
        diagnosticScope: "no-submission",
        supporting: { demonstratedInRole: 0 },
      },
    });
  });

  it("keeps a second student's empty profile private and reports insufficient evidence", async () => {
    session.mockResolvedValueOnce({ id: "strong", name: "Strong fixture" });
    expect((await getStudentCareerSuitability("frontend-developer"))?.[0]?.status).toBe(
      "strong-evidence-alignment",
    );
    session.mockResolvedValueOnce({ id: "empty", name: "Empty fixture" });
    const result = (await getStudentCareerSuitability("frontend-developer"))?.[0];
    expect(result).toMatchObject({
      status: "insufficient-evidence",
      diagnostic: null,
      signals: {
        statedGoal: false,
        statedInterest: false,
        academicContext: null,
        selfReportedSkillSlugs: [],
      },
      coverage: {
        diagnosticScope: "no-submission",
        core: { observed: 0, demonstratedInRole: 0 },
      },
    });
    expect(
      result?.skills.every(
        ({ classification }) => classification === "no-available-evidence",
      ),
    ).toBe(true);
  });

  it("rejects invalid selectors and requires a verified session for student data", async () => {
    await expect(getStudentCareerSuitability("strong")).resolves.toBeNull();
    expect(session).not.toHaveBeenCalled();
    session.mockRejectedValueOnce(new Error("Verification required"));
    await expect(getStudentCareerSuitability("frontend-developer")).rejects.toThrow(
      "Verification required",
    );
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it("returns identical results for identical inputs", async () => {
    session.mockResolvedValue({ id: "strong", name: "Strong fixture" });
    expect(await getStudentCareerSuitability()).toEqual(
      await getStudentCareerSuitability(),
    );
  });
});
