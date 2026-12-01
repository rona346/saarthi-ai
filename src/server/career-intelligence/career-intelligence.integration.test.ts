import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { headers } from "next/headers";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { saveAssessment, startAssessment } from "@/server/assessment/store";
import { getAuth } from "@/server/auth";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentSkillEvidence,
  assessmentVersions,
} from "@/server/db/schema/assessment";
import { account, user } from "@/server/db/schema/auth";
import { saveStudentOnboarding } from "@/server/onboarding/store";
import { getStudentCareerRecommendations } from "./career-recommendations";
import { careerRoleCatalogV1 } from "./role-catalog";

import { seedSyntheticBank, syntheticBank } from "@/server/assessment/synthetic-bank";

vi.mock("server-only", () => ({}));
vi.mock(import("@/server/assessment/bank"), async (importOriginal) => ({
  ...(await importOriginal()),
  getBank: (id: string) => (id === syntheticBank.id ? syntheticBank : null),
}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => db) }));
vi.mock("@/server/env", () => ({
  getAuthEnv: () => ({ BETTER_AUTH_URL: origin, BETTER_AUTH_SECRET: secret }),
}));
vi.mock("@/server/auth/mail", () => ({
  deliverAuthEmail: () => {
    throw new Error("Email delivery is disabled for this fixture.");
  },
}));

const origin = "https://career-intelligence.example.test";
const secret = randomBytes(32).toString("hex");
const password = randomBytes(24).toString("hex");
const local = new PGlite();
const db = drizzle({ client: local });
const requestHeaders = vi.mocked(headers);
const studentA = {
  id: "integration-a",
  name: "Private Student A",
  email: "a@example.test",
};
const studentB = {
  id: "integration-b",
  name: "Private Student B",
  email: "b@example.test",
};
const privateAnswer = "Private assessment response marker";
let cookieA: string;
let cookieB: string;
let submittedAt: string;
let submittedId: string;

async function signIn(email: string) {
  const response = await getAuth().api.signInEmail({
    body: { email, password },
    headers: new Headers({ origin }),
    asResponse: true,
  });
  expect(response.status).toBe(200);
  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(";")[0])
    .join("; ");
  expect(Boolean(cookie)).toBe(true);
  return cookie;
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedSyntheticBank(db);
  const auth = getAuth();
  const hash = await (await auth.$context).password.hash(password);
  for (const student of [studentA, studentB]) {
    await db.insert(user).values({ ...student, emailVerified: true });
    await db.insert(account).values({
      id: `credential-${student.id}`,
      accountId: student.id,
      providerId: "credential",
      userId: student.id,
      password: hash,
    });
    expect(
      await saveStudentOnboarding(db, student.id, {
        step: "1",
        educationLevel: "undergraduate",
        program: "BCA",
        academicStatus: "year-2",
      }),
    ).toEqual({ ok: true });
  }
  expect(
    await saveStudentOnboarding(db, studentA.id, {
      step: "2",
      targetRole: "frontend-developer",
      interests: ["backend-developer"],
    }),
  ).toEqual({ ok: true });
  expect(
    await saveStudentOnboarding(db, studentA.id, {
      step: "3",
      selection: { mode: "rate", ratings: [{ skillSlug: "react", confidence: 4 }] },
    }),
  ).toEqual({ ok: true });
  const attempt = await startAssessment(db, studentA.id);
  if (!attempt.ok) throw new Error(attempt.error);
  submittedId = attempt.id;
  const form = new FormData();
  for (const [key, value] of Object.entries({
    "fixture-markup.structure": "wrong-node",
    "fixture-theme.tint": "amber",
    "fixture-transform.operation": "collect",
    "fixture-control.behavior": "silent",
    "fixture-timing.timing": "later",
    "fixture-caption.relationship": "paired",
    "fixture-layout.declaration": "gap: 7px;",
    "fixture-layout.preview": "compact",
    "fixture-signal.control": "switch",
    "fixture-signal.name": privateAnswer,
  })) {
    form.set(`answer.${key}`, value);
  }
  expect(await saveAssessment(db, studentA.id, attempt.id, form, true)).toEqual({
    ok: true,
    submitted: true,
  });
  const [submitted] = await db
    .select({ submittedAt: assessmentAttempts.submittedAt })
    .from(assessmentAttempts)
    .where(eq(assessmentAttempts.id, attempt.id));
  const draft = await startAssessment(db, studentA.id);
  if (!submitted?.submittedAt || !draft.ok)
    throw new Error("Missing submission or draft fixture.");
  submittedAt = submitted.submittedAt.toISOString();
  expect(await saveAssessment(db, studentA.id, draft.id, form, false)).toEqual({
    ok: true,
    submitted: false,
  });

  // Synthetic second source role tests provenance without expanding the assessment bank.
  await db.insert(assessmentVersions).values({
    id: "data-integration-v1",
    roleSlug: "data-analyst",
    version: 1,
    fingerprint: "fixture-only",
  });
  const [partial] = await db
    .insert(assessmentAttempts)
    .values({
      userId: studentB.id,
      versionId: "data-integration-v1",
      attemptNumber: 1,
      submittedAt: new Date("2026-12-01T09:00:00.000Z"),
      totalPoints: 1,
      maxPoints: 1,
    })
    .returning({ id: assessmentAttempts.id });
  await db.insert(assessmentSkillEvidence).values({
    attemptId: partial.id,
    skillSlug: "sql",
    awardedPoints: 1,
    maxPoints: 1,
    questionCount: 1,
  });
  cookieA = await signIn(studentA.email);
  cookieB = await signIn(studentB.email);
}, 30_000);

afterAll(() => local.close());
beforeEach(() => {
  vi.clearAllMocks();
  requestHeaders.mockResolvedValue(new Headers({ cookie: cookieA }));
});

describe("career intelligence engine integration", () => {
  it("traces a graded submission through the five role recommendations in one profile read", async () => {
    const results = await getStudentCareerRecommendations();
    expect(getDatabase).toHaveBeenCalledTimes(1);
    expect(results?.map(({ targetRole }) => targetRole.slug)).toEqual(
      careerRoleCatalogV1.roles.map(({ roleSlug }) => roleSlug),
    );
    expect(results?.every(({ catalogVersion }) => catalogVersion === 1)).toBe(true);
    expect(results?.[0]).toMatchObject({
      diagnostic: {
        assessmentVersion: { id: "frontend-v1", number: 1 },
        sourceRole: "frontend-developer",
        source: "assessment-verified",
        submittedAt,
      },
      signals: { statedGoal: true, academicContext: { program: "BCA" } },
      status: "partial-evidence-alignment",
      recommendation: "recommended",
      coverage: {
        diagnosticScope: "same-role",
        core: { observed: 4, demonstratedInRole: 2 },
      },
      explanation: {
        demonstratedSkillSlugs: ["css", "javascript"],
        selfReportedSkillSlugs: ["react"],
        corePracticeSkillSlugs: ["html", "accessibility"],
      },
    });
    expect(
      results?.[0]?.skills.find(({ skillSlug }) => skillSlug === "html"),
    ).toMatchObject({
      assessmentEvidence: { awardedPoints: 1, maxPoints: 2, questionCount: 2 },
      priority: "core",
    });
    expect(results?.[1]).toMatchObject({
      recommendation: "worth-exploring",
      signals: { statedInterest: true },
      coverage: { diagnosticScope: "different-role", core: { demonstratedInRole: 0 } },
      uncertainty: expect.arrayContaining([
        expect.stringContaining("Shared skills are context only"),
      ]),
      explanation: { sharedSkillsDemonstratedInAnotherRole: ["javascript"] },
    });
    expect(results?.slice(2).map(({ recommendation }) => recommendation)).toEqual(
      Array.from({ length: 3 }, () => "insufficient-evidence"),
    );
    const output = JSON.stringify(results);
    for (const value of [
      studentA.email,
      studentA.id,
      studentA.name,
      privateAnswer,
      submittedId,
    ]) {
      expect(output.includes(value)).toBe(false);
    }
    expect(output).not.toMatch(
      /"(?:answers|accepted|feedback|password|token|email)"\s*:/i,
    );
    expect(await getStudentCareerRecommendations()).toEqual(results);
  });

  it("keeps the separate verified session and partial alternate-source evidence isolated", async () => {
    requestHeaders.mockResolvedValue(new Headers({ cookie: cookieB }));
    const results = await getStudentCareerRecommendations();
    expect(results?.[0]).toMatchObject({
      recommendation: "insufficient-evidence",
      explanation: { demonstratedSkillSlugs: [], selfReportedSkillSlugs: [] },
      coverage: { diagnosticScope: "different-role", core: { observed: 0 } },
    });
    expect(results?.[2]).toMatchObject({
      recommendation: "insufficient-evidence",
      diagnostic: {
        sourceRole: "data-analyst",
        assessmentVersion: { id: "data-integration-v1" },
      },
      coverage: {
        diagnosticScope: "same-role",
        core: { observed: 1, demonstratedInRole: 0 },
      },
      nextSkillSuggestions: [
        { skillSlug: "sql", limitation: "single-question", action: "gather-evidence" },
      ],
    });
    expect(JSON.stringify(results)).not.toContain("frontend-v1");
  });

  it("rejects missing and revoked sessions before profile reads", async () => {
    const revokedCookie = await signIn(studentA.email);
    await getAuth().api.signOut({
      headers: new Headers({ origin, cookie: revokedCookie }),
    });
    const loginRedirect = {
      digest: expect.stringMatching(/^NEXT_REDIRECT;.*;\/login;/),
    };
    for (const input of [new Headers(), new Headers({ cookie: revokedCookie })]) {
      requestHeaders.mockResolvedValue(input);
      await expect(getStudentCareerRecommendations()).rejects.toMatchObject(
        loginRedirect,
      );
    }
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it("rejects invalid role inputs and propagates a storage failure without producing recommendations", async () => {
    await expect(getStudentCareerRecommendations("unknown-role")).resolves.toBeNull();
    await expect(
      Reflect.apply(getStudentCareerRecommendations, undefined, [
        { studentId: studentB.id },
      ]),
    ).resolves.toBeNull();
    expect(requestHeaders).not.toHaveBeenCalled();
    const failure = new Error("Synthetic database failure");
    vi.mocked(getDatabase).mockImplementationOnce(() => {
      throw failure;
    });
    await expect(getStudentCareerRecommendations("frontend-developer")).rejects.toBe(
      failure,
    );
  });
});
