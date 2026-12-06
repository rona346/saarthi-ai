import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  assessmentQuestions,
  assessmentSkillEvidence,
  assessmentVersions,
} from "../db/schema/assessment";
import { user } from "../db/schema/auth";
import { studentSelfReportedSkills } from "../db/schema/student";
import { saveStudentOnboarding } from "../onboarding/store";
import { bankFingerprint, getBank, questionPoints } from "./bank";
import { gradeAssessment, readAnswers } from "./evaluation";
import {
  assessmentHome,
  loadAssessmentOverview,
  ownedAssessment,
  saveAssessment,
  startAssessment,
} from "./store";

import { seedSyntheticBank, syntheticBank } from "./synthetic-bank";

vi.mock("server-only", () => ({}));
vi.mock(import("@/server/assessment/bank"), async (importOriginal) => ({
  ...(await importOriginal()),
  getBank: vi.fn((id: string) => (id === syntheticBank.id ? syntheticBank : null)),
}));

function completeAnswers() {
  const form = new FormData();
  for (const [key, value] of Object.entries({
    "fixture-markup.structure": "valid-node",
    "fixture-theme.tint": "amber",
    "fixture-transform.operation": "collect",
    "fixture-control.behavior": "silent",
    "fixture-timing.timing": "later",
    "fixture-caption.relationship": "paired",
    "fixture-layout.declaration": "GAP : 7px;",
    "fixture-layout.preview": "compact",
    "fixture-signal.control": "switch",
    "fixture-signal.name": "Toggle   demo music.",
  })) {
    form.set(`answer.${key}`, value);
  }
  return form;
}

function grade(form: FormData) {
  const result = readAnswers(syntheticBank, form, true);
  if (!result.ok) throw new Error(result.error);
  return gradeAssessment(syntheticBank, result.answers);
}

it("scores all question types, inclusive formatting, and partial credit deterministically", () => {
  const form = completeAnswers();
  expect(grade(form)).toMatchObject({ totalPoints: 10, maxPoints: 10 });
  form.set("answer.fixture-markup.structure", "wrong-node");
  form.set("answer.fixture-layout.declaration", "gap: 7px; width: 100%;");
  form.set("answer.fixture-signal.name", "Fixture wrong label");
  const result = grade(form);
  expect(result.totalPoints).toBe(7);
  expect(result.evidence).toEqual([
    { skillSlug: "html", awardedPoints: 1, maxPoints: 2, questionCount: 2 },
    { skillSlug: "css", awardedPoints: 2, maxPoints: 3, questionCount: 2 },
    { skillSlug: "javascript", awardedPoints: 2, maxPoints: 2, questionCount: 2 },
    { skillSlug: "accessibility", awardedPoints: 2, maxPoints: 3, questionCount: 2 },
  ]);
  expect(result.responses[6].feedback.map((field) => field.awarded)).toEqual([0, 1]);
  expect(result.responses[6].feedback[0].explanation).toContain(
    "Synthetic text rubric",
  );
  expect(grade(form)).toEqual(result);
});

it("rejects unknown, duplicated, non-text, oversized, and missing final answers", () => {
  const invalidEntries: [string, string | Blob][] = [
    ["answer.tampered.field", "anything"],
    ["answer.fixture-markup.structure", "forged-option"],
    ["answer.fixture-timing.timing", new Blob(["file"])],
    ["answer.fixture-signal.name", "x".repeat(161)],
  ];
  for (const [key, value] of invalidEntries) {
    const form = completeAnswers();
    form.set(key, value);
    expect(readAnswers(syntheticBank, form, false).ok).toBe(false);
  }
  const form = completeAnswers();
  form.append("answer.fixture-markup.structure", "valid-node");
  expect(readAnswers(syntheticBank, form, false).ok).toBe(false);
  form.delete("answer.fixture-markup.structure");
  expect(readAnswers(syntheticBank, form, true)).toMatchObject({
    ok: false,
    error: expect.stringContaining("every part"),
    missingQuestionId: "fixture-markup",
  });
  form.set("answer.fixture-markup.structure", "");
  expect(readAnswers(syntheticBank, form, false).ok).toBe(true);
  expect(readAnswers(syntheticBank, form, true).ok).toBe(false);
});

describe("assessment against disposable PostgreSQL", () => {
  const local = new PGlite();
  const db = drizzle({ client: local });

  async function prepare(id: string, goal: string, finish: boolean) {
    expect(
      await saveStudentOnboarding(db, id, {
        step: "1",
        educationLevel: "undergraduate",
        program: "Computer Science",
        academicStatus: "year-3",
      }),
    ).toEqual({ ok: true });
    if (!finish) return;
    expect(
      await saveStudentOnboarding(db, id, {
        step: "2",
        targetRole: goal,
        interests: [],
      }),
    ).toEqual({ ok: true });
    expect(
      await saveStudentOnboarding(db, id, {
        step: "3",
        selection: { mode: "rate", ratings: [{ skillSlug: "html", confidence: 3 }] },
      }),
    ).toEqual({ ok: true });
  }

  beforeAll(async () => {
    await migrate(db, { migrationsFolder: "drizzle" });
    await seedSyntheticBank(db);
    await db.insert(user).values(
      [
        "owner",
        "other",
        "retakes",
        "incomplete",
        "other-role",
        "overview",
        "no-profile",
        "trend",
      ].map((id) => ({
        id,
        name: "Synthetic student",
        email: `${id}@example.test`,
        emailVerified: true,
      })),
    );
    await prepare("owner", "frontend-developer", true);
    await prepare("other", "frontend-developer", true);
    await prepare("retakes", "frontend-developer", true);
    await prepare("incomplete", "frontend-developer", false);
    await prepare("other-role", "data-analyst", true);
    await prepare("overview", "frontend-developer", true);
    await prepare("trend", "frontend-developer", true);
  }, 30_000);

  afterAll(() => local.close());

  async function start(owner: string) {
    const result = await startAssessment(db, owner);
    if (!result.ok) throw new Error(result.error);
    return result.id;
  }

  it("uses a disposable version and eight synthetic question records without answer keys", async () => {
    expect(await db.select().from(assessmentVersions)).toEqual([
      {
        id: syntheticBank.id,
        version: 1,
        roleSlug: syntheticBank.role,
        fingerprint: bankFingerprint(syntheticBank),
      },
    ]);
    expect(
      await db.select().from(assessmentQuestions).orderBy(assessmentQuestions.position),
    ).toEqual(
      syntheticBank.questions.map((question, index) => ({
        versionId: syntheticBank.id,
        questionId: question.id,
        skillSlug: question.skill,
        position: index + 1,
        kind: question.kind,
        maxPoints: questionPoints(question),
      })),
    );
  });

  it("requires completed onboarding and the supported target role for a new attempt", async () => {
    expect(await startAssessment(db, "incomplete")).toMatchObject({
      ok: false,
      error: expect.stringContaining("onboarding"),
    });
    expect(await startAssessment(db, "other-role")).toMatchObject({
      ok: false,
      error: expect.stringContaining("target role"),
    });
  });

  it("resumes private drafts without leaking rubrics, rejects unauthorized access, and preserves data on invalid submissions", async () => {
    const id = await start("owner");
    expect(await start("owner")).toBe(id);
    expect(await assessmentHome(db, "other")).toMatchObject({ history: [], used: 0 });
    expect(await ownedAssessment(db, "other", id, "draft")).toBeNull();
    expect(await ownedAssessment(db, "other", id, "results")).toBeNull();
    expect(await ownedAssessment(db, "owner", "invalid-id", "draft")).toBeNull();
    expect(
      await saveAssessment(db, "other", id, completeAnswers(), true),
    ).toMatchObject({ ok: false, error: "Assessment attempt not found." });
    expect(await saveAssessment(db, "other", id, new FormData(), false)).toMatchObject({
      ok: false,
    });
    expect(await ownedAssessment(db, "owner", id, "results")).toEqual({
      state: "draft",
    });

    const draft = new FormData();
    draft.set("answer.fixture-control.behavior", "loud");
    expect(await saveAssessment(db, "owner", id, draft, false)).toEqual({
      ok: true,
      submitted: false,
    });
    expect(await saveAssessment(db, "owner", id, new FormData(), true)).toMatchObject({
      ok: false,
      missingQuestionId: syntheticBank.questions[0].id,
    });
    expect(await ownedAssessment(db, "owner", id, "results")).toEqual({
      state: "draft",
    });
    const resume = await ownedAssessment(db, "owner", id, "draft");
    expect(resume).toMatchObject({
      state: "form",
      answers: { "fixture-control": { behavior: "loud" } },
    });
    if (resume?.state !== "form") throw new Error("Missing draft");
    expect(resume.questions).toHaveLength(8);
    expect(JSON.stringify(resume)).not.toMatch(
      /"accepted"|"explanation"|"points"|"feedback"|"correct"/,
    );
    expect(await db.select().from(assessmentSkillEvidence)).toEqual([]);
  });

  it("enforces the database's single-open-attempt and version/response constraints", async () => {
    const id = await start("other");
    await expect(
      db.execute(
        sql`insert into assessment_attempts (user_id, version_id, attempt_number) values ('other', 'frontend-v1', 2)`,
      ),
    ).rejects.toThrow();
    await expect(
      db.execute(
        sql`insert into assessment_responses (attempt_id, version_id, question_id, answers) values (${id}, 'frontend-v1', 'missing', '{}')`,
      ),
    ).rejects.toThrow();
  });

  it("finalizes an attempt once, keeps evidence distinct, and only exposes feedback to its owner", async () => {
    const id = await start("owner");
    expect(await saveAssessment(db, "owner", id, completeAnswers(), true)).toEqual({
      ok: true,
      submitted: true,
    });
    expect(await ownedAssessment(db, "owner", id, "draft")).toEqual({
      state: "submitted",
    });
    expect(await ownedAssessment(db, "other", id, "results")).toBeNull();
    const first = await ownedAssessment(db, "owner", id, "results");
    expect(first).toMatchObject({
      state: "results",
      totalPoints: 10,
      maxPoints: 10,
      evidence: expect.arrayContaining([
        expect.objectContaining({ skill: "HTML", awardedPoints: 2, questionCount: 2 }),
      ]),
      questions: expect.arrayContaining([
        expect.objectContaining({
          id: "fixture-markup",
          feedback: [
            expect.objectContaining({
              label: "Node",
              answer: "valid-node",
              awarded: 1,
              maximum: 1,
            }),
          ],
        }),
      ]),
    });
    expect(JSON.stringify(first)).not.toMatch(
      /"accepted"|"explanation"|Synthetic choice rubric/,
    );
    expect(await saveAssessment(db, "owner", id, new FormData(), true)).toEqual({
      ok: true,
      submitted: true,
    });
    expect(await saveAssessment(db, "owner", id, new FormData(), false)).toMatchObject({
      ok: false,
    });
    expect(await ownedAssessment(db, "owner", id, "results")).toEqual(first);
    expect(await db.select().from(assessmentSkillEvidence)).toHaveLength(4);
    expect(await db.select().from(studentSelfReportedSkills)).toEqual(
      expect.arrayContaining([{ userId: "owner", skillSlug: "html", confidence: 3 }]),
    );
  });

  it("fails closed when the loaded bank is absent or does not match the stored fingerprint", async () => {
    const id = await start("other");
    vi.mocked(getBank).mockReturnValueOnce(null);
    await expect(startAssessment(db, "other")).rejects.toThrow("does not match");
    vi.mocked(getBank).mockReturnValueOnce({
      ...syntheticBank,
      title: "Changed fixture",
    });
    await expect(ownedAssessment(db, "other", id, "draft")).rejects.toThrow(
      "does not match",
    );
    vi.mocked(getBank).mockReturnValueOnce({
      ...syntheticBank,
      title: "Changed fixture",
    });
    await expect(
      saveAssessment(db, "other", id, completeAnswers(), true),
    ).rejects.toThrow("does not match");
    expect(await ownedAssessment(db, "other", id, "results")).toEqual({
      state: "draft",
    });
  });

  it("preserves all submitted attempts and enforces the three-attempt limit", async () => {
    const ids: string[] = [];
    for (const number of [1, 2, 3]) {
      const id = await start("retakes");
      ids.unshift(id);
      const data = await assessmentHome(db, "retakes");
      expect(data.active).toMatchObject({ id, attemptNumber: number });
      expect(await saveAssessment(db, "retakes", id, completeAnswers(), true)).toEqual({
        ok: true,
        submitted: true,
      });
    }
    expect(await startAssessment(db, "retakes")).toMatchObject({
      ok: false,
      error: expect.stringContaining("three"),
    });
    const data = await assessmentHome(db, "retakes");
    expect(data.used).toBe(3);
    expect(data.active).toBeUndefined();
    expect(data.history.map(({ id, totalPoints }) => ({ id, totalPoints }))).toEqual(
      ids.map((id) => ({ id, totalPoints: 10 })),
    );
  });

  it("loads a dashboard empty state without inventing results or skill evidence", async () => {
    expect(await loadAssessmentOverview(db, "no-profile")).toMatchObject({
      onboardingStarted: false,
      complete: false,
      history: [],
      latest: undefined,
      evidence: [],
      selfReported: [],
    });
    expect(await loadAssessmentOverview(db, "incomplete")).toMatchObject({
      onboardingStarted: true,
      complete: false,
      latest: undefined,
    });
  });

  it("shows only the student's latest submitted evidence while keeping an active retake and profile ratings separate", async () => {
    const firstId = await start("overview");
    const answers = completeAnswers();
    answers.set("answer.fixture-markup.structure", "wrong-node");
    expect(await saveAssessment(db, "overview", firstId, answers, true)).toEqual({
      ok: true,
      submitted: true,
    });
    const draft = await start("overview");
    const dashboard = await loadAssessmentOverview(db, "overview");
    expect(dashboard).toMatchObject({
      latest: { id: firstId, totalPoints: 9, maxPoints: 10 },
      active: { id: draft, submittedAt: null },
      evidence: expect.arrayContaining([
        {
          skillSlug: "html",
          skill: "HTML",
          awardedPoints: 1,
          maxPoints: 2,
          questionCount: 2,
        },
      ]),
      selfReported: [{ skillSlug: "html", skill: "HTML", confidence: 3 }],
    });
    expect(dashboard.history.map(({ id }) => id)).toEqual([draft, firstId]);
    expect(JSON.stringify(dashboard)).not.toMatch(
      /"answers"|"feedback"|"accepted"|"explanation"/,
    );
    const otherDashboard = await loadAssessmentOverview(db, "other");
    expect(otherDashboard.latest).toBeUndefined();
    expect(otherDashboard.evidence).toEqual([]);
    expect(
      otherDashboard.history.some(({ id }) => id === draft || id === firstId),
    ).toBe(false);
  });

  it("links only an owner's immediately previous submitted result and retains its original evidence after a retake", async () => {
    const earlierId = await start("trend");
    const earlierAnswers = completeAnswers();
    earlierAnswers.set("answer.fixture-markup.structure", "wrong-node");
    expect(await saveAssessment(db, "trend", earlierId, earlierAnswers, true)).toEqual({
      ok: true,
      submitted: true,
    });
    const retakeId = await start("trend");
    expect(await ownedAssessment(db, "trend", retakeId, "results")).toEqual({
      state: "draft",
    });
    expect(
      await saveAssessment(db, "trend", retakeId, completeAnswers(), true),
    ).toEqual({ ok: true, submitted: true });
    expect(await ownedAssessment(db, "trend", retakeId, "results")).toMatchObject({
      state: "results",
      totalPoints: 10,
      previous: { id: earlierId, attemptNumber: 1, totalPoints: 9, maxPoints: 10 },
    });
    expect(await ownedAssessment(db, "trend", earlierId, "results")).toMatchObject({
      totalPoints: 9,
      previous: undefined,
      evidence: expect.arrayContaining([
        expect.objectContaining({ skillSlug: "html", awardedPoints: 1 }),
      ]),
    });
    expect(await loadAssessmentOverview(db, "trend")).toMatchObject({
      latest: { id: retakeId, totalPoints: 10 },
      active: undefined,
      evidence: expect.arrayContaining([
        expect.objectContaining({ skillSlug: "html", awardedPoints: 2 }),
      ]),
    });
    expect(await ownedAssessment(db, "other", retakeId, "results")).toBeNull();
  });

  it("isolates two students' answers and treats foreign and missing attempts alike", async () => {
    const studentA = "synthetic-assessment-student-a";
    const studentB = "synthetic-assessment-student-b";
    for (const id of [studentA, studentB]) {
      await db.insert(user).values({
        id,
        name: "Synthetic student",
        email: `${id}@example.test`,
        emailVerified: true,
      });
      await prepare(id, "frontend-developer", true);
    }

    const attemptA = await start(studentA);
    const attemptB = await start(studentB);
    const missing = randomUUID();
    const answersA = completeAnswers();
    const answersB = completeAnswers();
    answersA.set("answer.fixture-signal.name", "student-a-answer-marker");
    answersB.set("answer.fixture-signal.name", "student-b-answer-marker");
    expect(await saveAssessment(db, studentA, attemptA, answersA, false)).toMatchObject(
      {
        ok: true,
      },
    );
    expect(await saveAssessment(db, studentB, attemptB, answersB, true)).toMatchObject({
      ok: true,
      submitted: true,
    });

    const draft = await ownedAssessment(db, studentA, attemptA, "draft");
    const results = await ownedAssessment(db, studentB, attemptB, "results");
    expect(draft?.state).toBe("form");
    expect(results?.state).toBe("results");
    expect(JSON.stringify(draft)).toContain("student-a-answer-marker");
    expect(JSON.stringify(results)).toContain("student-b-answer-marker");
    expect(JSON.stringify(draft)).not.toMatch(
      /student-b-answer-marker|example\.test|"accepted"/,
    );
    expect(JSON.stringify(results)).not.toMatch(
      /student-a-answer-marker|example\.test|"accepted"|Synthetic choice rubric/,
    );

    for (const view of ["draft", "results"] as const) {
      expect(await ownedAssessment(db, studentA, attemptB, view)).toBeNull();
      expect(await ownedAssessment(db, studentB, attemptA, view)).toBeNull();
      expect(await ownedAssessment(db, studentB, missing, view)).toBeNull();
    }
    const denied = { ok: false, error: "Assessment attempt not found." };
    expect(await saveAssessment(db, studentB, attemptA, answersB, true)).toEqual(
      denied,
    );
    expect(await saveAssessment(db, studentB, missing, answersB, true)).toEqual(denied);
    expect(await ownedAssessment(db, studentA, attemptA, "draft")).toStrictEqual(draft);
    expect(await ownedAssessment(db, studentB, attemptB, "results")).toStrictEqual(
      results,
    );
  });
});
