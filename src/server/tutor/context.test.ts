import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { headers } from "next/headers";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { seedSyntheticBank, syntheticBank } from "@/server/assessment/synthetic-bank";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentResponses,
  assessmentSkillEvidence,
} from "@/server/db/schema/assessment";
import { user } from "@/server/db/schema/auth";
import { careerRoles } from "@/server/db/schema/student";
import { saveStudentOnboarding } from "@/server/onboarding/store";
import { getRecentLearningActivity } from "@/server/progress/activity";
import { getStudentProgress } from "@/server/progress/read-model";
import {
  completeStudentRoadmapTask,
  getStudentActiveRoadmap,
  getStudentRoadmapVersion,
  reviseStudentRoadmap,
  saveStudentInitialRoadmap,
} from "@/server/roadmap/persistence";
import { tutorError } from "./contract";
import {
  explainTutorAction,
  gradeTutorPracticeAction,
  startTutorPracticeAction,
} from "@/features/tutor/actions";
import { loadTutorWorkspace, resolveTutorContext } from "./context";
import { explainTutor } from "./service";

const { getSession, providerTransport } = vi.hoisted(() => ({
  getSession: vi.fn(),
  providerTransport: vi.fn<typeof fetch>(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: vi.fn() }));
vi.mock("@/server/auth", () => ({ getAuth: () => ({ api: { getSession } }) }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => db) }));
vi.mock(import("./service"), async (importOriginal) => {
  const service = await importOriginal();
  return {
    ...service,
    explainTutor: service.createTutorExplanationService({
      transport: providerTransport,
      env: {
        TUTOR_ENABLED: "true",
        TUTOR_PRIMARY_PROVIDER: "openrouter",
        OPENROUTER_API_KEY: "synthetic-fixture-auth",
        OPENROUTER_MODEL: "fixture/tutor",
        TUTOR_STUDENT_DAILY_LIMIT: "10",
        TUTOR_APPLICATION_DAILY_LIMIT: "100",
        TUTOR_ADMISSION_LEASE_MS: "300000",
        TUTOR_DISPATCH_DEADLINE_MS: "12000",
      },
    }),
  };
});

const local = new PGlite();
const logQuery = vi.fn<(sql: string) => void>();
const db = drizzle({ client: local, logger: { logQuery } });
const frontend = "frontend-developer";
const backend = "backend-developer";
const ownerA = "synthetic-tutor-a";
const ownerB = "synthetic-tutor-b";
const otherRoadmapOwner = "synthetic-tutor-other-roadmap";
const mismatchedOwner = "synthetic-tutor-mismatch";
const missingGoalOwner = "synthetic-tutor-missing";
const unsupportedGoalOwner = "synthetic-tutor-unsupported";
const skill = { kind: "skill", skillSlug: "html" };
const createRoadmap = {
  kind: "create-roadmap",
  href: "/dashboard/roadmap?preview=first",
};
const chooseCareerGoal = { kind: "choose-career-goal", href: "/onboarding?step=2" };
let archivedVersionId: string;
let staleVersionId: string;
let currentTask: { kind: "roadmap-task"; versionId: string; taskKey: string };
let objective: string;

function authenticate(id: string, emailVerified = true) {
  vi.mocked(headers).mockResolvedValue(
    new Headers({ cookie: "session=synthetic-fixture" }),
  );
  getSession.mockResolvedValue({
    user: {
      id,
      emailVerified,
      name: "Synthetic Private Student",
      email: `${id}@example.test`,
    },
  });
}

async function setGoal(id: string, goal: string) {
  const result = await saveStudentOnboarding(db, id, {
    step: "2",
    targetRole: goal,
    interests: [],
  });
  expect(result).toEqual({ ok: true });
}

async function setupStudent(id: string) {
  await db.insert(user).values({
    id,
    name: "Synthetic Private Student",
    email: `${id}@example.test`,
    emailVerified: true,
  });
  const result = await saveStudentOnboarding(db, id, {
    step: "1",
    educationLevel: "undergraduate",
    program: "BCA",
    academicStatus: "year-2",
  });
  expect(result).toEqual({ ok: true });
}

async function saveVersion(expectedCurrentVersionId?: string) {
  const requestId = randomUUID();
  const result = expectedCurrentVersionId
    ? await reviseStudentRoadmap({ requestId, expectedCurrentVersionId })
    : await saveStudentInitialRoadmap({ requestId });
  if (result.status !== "saved")
    throw new Error(`Fixture roadmap save failed: ${result.status}`);
  return result.version.id;
}

beforeAll(async () => {
  await migrate(db, { migrationsFolder: "drizzle" });
  await seedSyntheticBank(db);
  for (const owner of [
    ownerA,
    ownerB,
    otherRoadmapOwner,
    mismatchedOwner,
    missingGoalOwner,
    unsupportedGoalOwner,
  ]) {
    await setupStudent(owner);
  }
  await db
    .insert(careerRoles)
    .values({ slug: "synthetic-unsupported", label: "Synthetic Unsupported Role" });
  await setGoal(unsupportedGoalOwner, "synthetic-unsupported");
  await setGoal(ownerB, frontend);
  await setGoal(otherRoadmapOwner, frontend);
  authenticate(otherRoadmapOwner);
  await saveVersion();
  await setGoal(mismatchedOwner, frontend);
  authenticate(mismatchedOwner);
  await saveVersion();
  await setGoal(mismatchedOwner, backend);

  await setGoal(ownerA, frontend);
  expect(
    await saveStudentOnboarding(db, ownerA, {
      step: "3",
      selection: { mode: "rate", ratings: [{ skillSlug: "html", confidence: 4 }] },
    }),
  ).toEqual({ ok: true });
  const [attempt] = await db
    .insert(assessmentAttempts)
    .values({
      userId: ownerA,
      versionId: syntheticBank.id,
      attemptNumber: 1,
      submittedAt: new Date("2026-01-02T00:00:00Z"),
      totalPoints: 1,
      maxPoints: 2,
    })
    .returning();
  await db.insert(assessmentResponses).values({
    attemptId: attempt.id,
    versionId: syntheticBank.id,
    questionId: syntheticBank.questions[0].id,
    answers: { example: "synthetic private answer" },
    awardedPoints: 1,
    feedback: [],
  });
  await db.insert(assessmentSkillEvidence).values({
    attemptId: attempt.id,
    skillSlug: "html",
    awardedPoints: 1,
    maxPoints: 2,
    questionCount: 2,
  });
  authenticate(ownerA);
  archivedVersionId = await saveVersion();
  await setGoal(ownerA, backend);
  const backendVersionId = await saveVersion(archivedVersionId);
  await setGoal(ownerA, frontend);
  staleVersionId = await saveVersion(backendVersionId);
  const currentVersionId = await saveVersion(staleVersionId);
  const saved = await getStudentActiveRoadmap();
  const task = saved?.preview.milestones
    .flatMap(({ tasks }) => tasks)
    .find(({ skillSlug }) => skillSlug === "html");
  if (!task) throw new Error("Missing HTML task in synthetic active roadmap");
  objective = task.objective;
  currentTask = { kind: "roadmap-task", versionId: currentVersionId, taskKey: task.id };
  expect(
    await completeStudentRoadmapTask({ versionId: currentVersionId, taskKey: task.id }),
  ).toMatchObject({ status: "completed" });
}, 30_000);

const externalFetch = vi.fn(() => {
  throw new Error("Network is disabled for this fixture");
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("fetch", externalFetch);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  expect(externalFetch).not.toHaveBeenCalled();
});
afterAll(() => local.close());

describe("verified student tutor context", () => {
  it("rejects a signed-out request before data access", async () => {
    vi.mocked(headers).mockResolvedValue(new Headers());
    expect(await resolveTutorContext(skill)).toEqual({
      ok: false,
      error: tutorError("unauthenticated"),
    });
    expect(getSession).not.toHaveBeenCalled();
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it("rejects an unverified session before data access", async () => {
    authenticate(ownerA, false);
    expect(await resolveTutorContext(skill)).toEqual({
      ok: false,
      error: tutorError("unauthenticated"),
    });
    expect(getSession).toHaveBeenCalledOnce();
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it("denies missing and unverified sessions at the Roadmap and Progress read boundaries", async () => {
    for (const verified of [undefined, false]) {
      if (verified === undefined) vi.mocked(headers).mockResolvedValue(new Headers());
      else authenticate(ownerA, verified);
      await expect(
        getStudentRoadmapVersion(currentTask.versionId),
      ).rejects.toMatchObject({
        digest: expect.stringContaining("/login"),
      });
      expect(await getStudentProgress()).toEqual({
        version: 1,
        status: "unauthorized",
      });
      expect(await getRecentLearningActivity()).toEqual({ status: "unavailable" });
    }
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it("isolates Roadmap and Progress across a Student A, B, A session switch", async () => {
    authenticate(ownerA);
    const version = await getStudentRoadmapVersion(currentTask.versionId);
    expect(version?.version.id).toBe(currentTask.versionId);
    const progressA = await getStudentProgress();
    const activityA = await getRecentLearningActivity();
    expect(progressA).toMatchObject({
      status: "ready",
      progress: { roadmap: { status: "ready" }, assessment: { status: "ready" } },
    });
    expect(activityA.status).toBe("ready");

    authenticate(ownerB);
    expect(await getStudentRoadmapVersion(currentTask.versionId)).toBeNull();
    expect(await getStudentRoadmapVersion(randomUUID())).toBeNull();
    const progressB = await getStudentProgress();
    const activityB = await getRecentLearningActivity();
    expect(progressB).toMatchObject({
      status: "ready",
      progress: { roadmap: { status: "no-data" }, assessment: { status: "no-data" } },
    });
    expect(activityB).toEqual({ status: "no-data" });

    authenticate(ownerA);
    expect(await getStudentProgress()).toStrictEqual(progressA);
    expect(await getRecentLearningActivity()).toStrictEqual(activityA);
    expect(JSON.stringify([progressA, progressB, activityA, activityB])).not.toMatch(
      /synthetic-tutor-|example\.test|Synthetic Private Student|synthetic private answer|"ownerId"|"answers"|"ticket"/,
    );
  });

  it("enforces the parent task's owner when inserting a completion in the disposable database", async () => {
    const { rows } = await local.query<{ id: string }>(
      "select id from roadmap_tasks where owner_id = $1 and version_id = $2 and task_key = $3",
      [ownerA, currentTask.versionId, currentTask.taskKey],
    );
    expect(rows).toHaveLength(1);
    await expect(
      local.query(
        "insert into roadmap_task_completions (owner_id, task_id) values ($1, $2)",
        [ownerB, rows[0].id],
      ),
    ).rejects.toMatchObject({
      code: "23503",
      constraint: "roadmap_completions_owner_task_fk",
    });
  });

  it("rejects forged identity and malformed task selectors before loading context", async () => {
    authenticate(ownerA);
    expect(await resolveTutorContext({ ...skill, studentId: ownerB })).toEqual({
      ok: false,
      error: tutorError("invalid-input"),
    });
    expect(await resolveTutorContext({ ...currentTask, versionId: "bad" })).toEqual({
      ok: false,
      error: tutorError("invalid-input"),
    });
    expect(getDatabase).not.toHaveBeenCalled();
  });

  it("loads the current owned task and returns only the teaching projection", async () => {
    authenticate(ownerA);
    const expected = {
      ok: true,
      context: {
        basis: "saved-roadmap-task",
        skillSlug: "html",
        skillLabel: "HTML",
        objective,
        task: currentTask,
      },
    };
    expect(await resolveTutorContext(currentTask)).toStrictEqual(expected);
    expect(await resolveTutorContext(skill)).toStrictEqual(expected);
  });

  it("returns the same stale error for old, archived, missing and foreign selectors", async () => {
    authenticate(ownerA);
    const hidden = { ok: false, error: tutorError("stale-context") };
    for (const selection of [
      { ...currentTask, versionId: staleVersionId },
      { ...currentTask, versionId: archivedVersionId },
      { ...currentTask, versionId: randomUUID() },
      { ...currentTask, taskKey: "frontend-developer:missing:practice" },
    ]) {
      expect(await resolveTutorContext(selection)).toEqual(hidden);
    }
    authenticate(otherRoadmapOwner);
    expect(await resolveTutorContext(skill)).toMatchObject({
      ok: true,
      context: { basis: "saved-roadmap-task" },
    });
    expect(await resolveTutorContext(currentTask)).toEqual(hidden);
    authenticate(ownerB);
    expect(await resolveTutorContext(currentTask)).toEqual({
      ...hidden,
      guidance: createRoadmap,
    });
    expect(
      await resolveTutorContext({ ...currentTask, versionId: randomUUID() }),
    ).toEqual({ ...hidden, guidance: createRoadmap });
  });

  it("allows eligible saved-goal study without a roadmap and returns the existing preview link", async () => {
    authenticate(ownerB);
    expect(await resolveTutorContext(skill)).toStrictEqual({
      ok: true,
      context: {
        basis: "saved-goal-skill",
        skillSlug: "html",
        skillLabel: "HTML",
        objective:
          "Study HTML for your saved career goal. Semantic markup gives pages and forms a meaningful structure.",
      },
      guidance: createRoadmap,
    });
    expect(await getStudentActiveRoadmap()).toBeNull();
  });

  it("rejects unknown and out-of-role skills", async () => {
    authenticate(ownerB);
    for (const skillSlug of ["unknown-skill", "python"]) {
      expect(await resolveTutorContext({ ...skill, skillSlug })).toEqual({
        ok: false,
        error: tutorError("unsupported-skill"),
        guidance: createRoadmap,
      });
    }
  });

  it("links to career-goal selection for missing or unsupported goals", async () => {
    for (const owner of [missingGoalOwner, unsupportedGoalOwner]) {
      authenticate(owner);
      expect(await resolveTutorContext(skill)).toEqual({
        ok: false,
        error: tutorError("context-unavailable"),
        guidance: chooseCareerGoal,
      });
    }
  });

  it("rejects skill and task requests when the active roadmap role differs from the saved goal", async () => {
    authenticate(mismatchedOwner);
    expect(await resolveTutorContext({ ...skill, skillSlug: "python" })).toEqual({
      ok: false,
      error: tutorError("stale-context"),
    });
    expect(await resolveTutorContext(currentTask)).toEqual({
      ok: false,
      error: tutorError("stale-context"),
    });
  });

  it("lists only owned current tasks and allows saved-goal topics without a roadmap", async () => {
    authenticate(ownerA);
    const workspace = await loadTutorWorkspace();
    if (!workspace.ok) throw new Error("Expected owned topics.");
    expect(workspace.choices).toContainEqual({
      target: currentTask,
      context: {
        basis: "saved-roadmap-task",
        skillSlug: "html",
        skillLabel: "HTML",
        objective,
        task: currentTask,
      },
    });
    const output = JSON.stringify(workspace);
    for (const hidden of [
      staleVersionId,
      archivedVersionId,
      ownerA,
      "synthetic private answer",
      "confidence",
      "studentId",
    ])
      expect(output).not.toContain(hidden);
    authenticate(ownerB);
    const fallback = await loadTutorWorkspace();
    expect(fallback).toMatchObject({ ok: true, guidance: createRoadmap });
    if (!fallback.ok) throw new Error("Expected fallback topics.");
    expect(
      fallback.choices.every(({ context }) => context.basis === "saved-goal-skill"),
    ).toBe(true);
    authenticate(missingGoalOwner);
    expect(await loadTutorWorkspace()).toMatchObject({
      ok: false,
      guidance: chooseCareerGoal,
    });
  });

  it("preserves verified ownership and saved context on the separately injected provider service", async () => {
    const lessons = {
      en: {
        explanation: "A label identifies a form control.",
        example: "Use Email as the name of an email field.",
        nextStep: "Label a checkbox.",
      },
      hinglish: {
        explanation: "Label se form control ka naam pata chalta hai.",
        example: "Email field ke liye Email label use karo.",
        nextStep: "Ek checkbox ko label karke dekho.",
      },
    };
    const request = {
      version: 1,
      operation: "explain",
      question: "How do labels help?",
    };
    authenticate(ownerB);
    expect(
      await explainTutor({
        ...request,
        requestId: randomUUID(),
        language: "en",
        target: currentTask,
      }),
    ).toMatchObject({ ok: false, error: tutorError("stale-context") });
    expect(providerTransport).not.toHaveBeenCalled();

    for (const language of ["en", "hinglish"] as const) {
      const owner = language === "en" ? ownerA : ownerB;
      const target = language === "en" ? currentTask : skill;
      const requestId = randomUUID();
      authenticate(owner);
      providerTransport.mockResolvedValueOnce(
        Response.json({
          choices: [
            {
              finish_reason: "stop",
              message: { content: JSON.stringify(lessons[language]) },
            },
          ],
        }),
      );
      const result = await explainTutor({
        ...request,
        requestId,
        language,
        target,
      });
      expect(result).toEqual({
        version: 1,
        requestId,
        ok: true,
        payload: {
          kind: "explanation",
          source: "ai-generated",
          contextBasis: language === "en" ? "saved-roadmap-task" : "saved-goal-skill",
          ...lessons[language],
        },
        ...(language === "hinglish" && { guidance: createRoadmap }),
      });
      const body = String(providerTransport.mock.lastCall?.[1]?.body);
      const { messages } = JSON.parse(body);
      expect(messages[0].content).toContain(
        language === "en" ? "simple English" : "Hinglish",
      );
      expect(JSON.parse(messages[1].content)).toEqual({
        skill: "HTML",
        objective:
          language === "en" ? objective : expect.stringContaining("saved career goal"),
        question: request.question,
      });
      for (const field of [
        owner,
        currentTask.versionId,
        "synthetic private answer",
        "assessment",
        "confidence",
      ]) {
        expect(messages[1].content).not.toContain(field);
      }
    }
    expect(providerTransport).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["html", "en", "  HOW do I link a label to an input? ", "unique id"],
    ["html", "hinglish", 'type="button" kya karta hai?', "form submit"],
    [
      "css",
      "en",
      "What is the difference between padding and margin?",
      "outside the border",
    ],
    ["css", "hinglish", "CSS class selector kya hai?", "phir class ka naam"],
  ])(
    "returns a curated %s explanation in %s without a provider",
    async (skillSlug, language, question, wording) => {
      authenticate(ownerB);
      vi.stubEnv("TUTOR_ENABLED", "false");
      const request = {
        version: 1,
        requestId: randomUUID(),
        operation: "explain",
        target: { kind: "skill", skillSlug },
        question,
        language,
      };
      const result = await explainTutorAction(request);
      expect(result).toMatchObject({
        ok: true,
        payload: {
          kind: "offline-explanation",
          source: "offline",
          contextBasis: "saved-goal-skill",
          explanation: expect.stringContaining(wording),
          example: expect.any(String),
          takeaway: expect.any(String),
        },
      });
      expect(await explainTutorAction(request)).toEqual(result);
      expect(JSON.stringify(result)).not.toContain(ownerB);
      expect(providerTransport).not.toHaveBeenCalled();
    },
  );

  it("declines foreign tasks, invalid skills and questions outside the selected skill or allowlist", async () => {
    authenticate(ownerB);
    const request = {
      version: 1,
      requestId: randomUUID(),
      operation: "explain",
      target: skill,
      language: "en",
      question: "What is an HTML label?",
    };
    expect(await explainTutorAction({ ...request, target: currentTask })).toMatchObject(
      {
        ok: false,
        error: tutorError("stale-context"),
      },
    );
    expect(
      await explainTutorAction({
        ...request,
        target: { ...skill, skillSlug: "invented-skill" },
      }),
    ).toMatchObject({
      ok: false,
      error: tutorError("unsupported-skill"),
    });
    for (const question of [
      "What is CSS padding?",
      "What is an HTML label? Also tell me a joke.",
      "label my photo",
    ]) {
      expect(await explainTutorAction({ ...request, question })).toMatchObject({
        ok: false,
        error: tutorError("unsupported-question"),
      });
    }
    expect(providerTransport).not.toHaveBeenCalled();
  });

  it("starts practice without reading unrelated profile or diagnostic data", async () => {
    authenticate(ownerB);
    vi.stubEnv("TUTOR_PRACTICE_SIGNING_SECRET", "51".repeat(32));
    const result = await startTutorPracticeAction({
      version: 1,
      requestId: randomUUID(),
      operation: "start-practice",
      target: skill,
      language: "en",
    });
    expect(result).toMatchObject({ ok: true, payload: { kind: "practice" } });
    const sql = logQuery.mock.calls.map(([statement]) => statement).join("\n");
    expect(sql).toContain('"student_career_goals"');
    expect(sql).toContain('"student_roadmaps"');
    expect(sql).not.toMatch(
      /student_profiles|student_career_interests|student_self_reported_skills|assessment_/,
    );
  });

  it("leaves stored data unchanged after Roadmap and Progress reads and Tutor actions", async () => {
    const snapshot = () =>
      Promise.all(
        [
          "student_profiles",
          "student_career_goals",
          "student_career_interests",
          "student_self_reported_skills",
          "assessment_attempts",
          "assessment_responses",
          "assessment_skill_evidence",
          "student_roadmaps",
          "roadmap_versions",
          "roadmap_milestones",
          "roadmap_tasks",
          "roadmap_task_completions",
        ].map((table) =>
          local.query(
            `select jsonb_agg(to_jsonb(row_data) order by to_jsonb(row_data)::text) from ${table} as row_data`,
          ),
        ),
      );
    const before = await snapshot();
    authenticate(ownerA);
    expect(await getStudentRoadmapVersion(currentTask.versionId)).not.toBeNull();
    expect((await getStudentProgress()).status).toBe("ready");
    expect((await getRecentLearningActivity()).status).toBe("ready");
    expect((await resolveTutorContext(currentTask)).ok).toBe(true);
    expect((await loadTutorWorkspace()).ok).toBe(true);
    vi.stubEnv("TUTOR_PRACTICE_SIGNING_SECRET", "51".repeat(32));
    const issued = await startTutorPracticeAction({
      version: 1,
      requestId: randomUUID(),
      operation: "start-practice",
      target: currentTask,
      language: "en",
    });
    if (!issued.ok || issued.payload.kind !== "practice")
      throw new Error("Expected a practice ticket for the current roadmap task.");
    const grade = {
      version: 1,
      requestId: randomUUID(),
      operation: "grade-practice",
      selectedOptionId: "a",
      ticket: issued.payload.ticket,
    };
    const feedback = await gradeTutorPracticeAction(grade);
    expect(feedback).toMatchObject({
      ok: true,
      payload: { kind: "practice-feedback" },
    });
    expect(await gradeTutorPracticeAction(grade)).toEqual(feedback);
    authenticate(ownerB);
    expect((await resolveTutorContext(skill)).ok).toBe(true);
    expect((await resolveTutorContext(currentTask)).ok).toBe(false);
    expect(await gradeTutorPracticeAction(grade)).toMatchObject({
      ok: false,
      error: tutorError("invalid-practice-ticket"),
    });
    expect(await snapshot()).toStrictEqual(before);
  });
});
