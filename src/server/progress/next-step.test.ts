import { beforeEach, expect, it, vi } from "vitest";
import { readLatestSubmittedAssessmentEvidence } from "@/server/assessment/store";
import { getVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import {
  assessmentAttempts,
  assessmentVersions,
  studentProfiles,
} from "@/server/db/schema";
import { roadmapPreviewSchema } from "@/server/roadmap/contract";
import { getStudentActiveRoadmap } from "@/server/roadmap/persistence";
import { loadTutorWorkspace } from "@/server/tutor/context";
import { isTutorPracticeAvailable } from "@/server/tutor/practice";
import { getStudentNextStep } from "./next-step";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => ({ transaction })) }));
vi.mock(import("@/server/assessment/store"), async (original) => ({
  ...(await original()),
  readLatestSubmittedAssessmentEvidence: vi.fn(),
}));
vi.mock("@/server/roadmap/persistence", () => ({ getStudentActiveRoadmap: vi.fn() }));
vi.mock("@/server/tutor/context", () => ({ loadTutorWorkspace: vi.fn() }));
vi.mock("@/server/tutor/practice", () => ({ isTutorPracticeAvailable: vi.fn() }));

const owner = "synthetic-progress-owner";
const createdAt = new Date("2026-12-01T00:00:00Z");
const html = "frontend-developer:html:gather-evidence";
const css = "frontend-developer:css:gather-evidence";
const preview = roadmapPreviewSchema.parse({
  targetRole: {
    slug: "frontend-developer",
    label: "Frontend Developer",
    source: "saved-career-goal",
  },
  planningVersion: 1,
  catalogVersion: 1,
  milestones: [
    {
      id: "core",
      position: 1,
      goal: "Synthetic goal",
      tasks: ["css", "html"].map((skillSlug, index) => ({
        id: `frontend-developer:${skillSlug}:gather-evidence`,
        skillSlug,
        priority: "core",
        purpose: "gather-evidence",
        position: index + 1,
        status: "planned",
        objective: "Synthetic objective",
        activity: "Synthetic activity",
        completionCriteria: ["Synthetic criteria"],
        evidence: {
          assessment: null,
          selfReported: null,
          limitation: "no-assessment-evidence",
        },
        explanation: {
          roleRationale: "Synthetic rationale",
          source: { title: "Synthetic source", url: "https://example.test" },
          evidenceReason: "Synthetic reason",
        },
      })),
    },
  ],
});

const active = vi.mocked(getStudentActiveRoadmap);
const workspace = vi.mocked(loadTutorWorkspace);
const diagnostic = vi.mocked(readLatestSubmittedAssessmentEvidence);
let goal: string | null;
let used: number;
let step: number;
const tx = {
  select: () => ({
    from: (table: unknown) => {
      const rows =
        table === studentProfiles
          ? [{ goal, step }]
          : table === assessmentVersions
            ? [{ id: "frontend-v1" }]
            : table === assessmentAttempts
              ? [{ used }]
              : [];
      const query = { where: queryWhere };
      return { leftJoin: () => query, ...query };
      function queryWhere() {
        return Object.assign(Promise.resolve(rows), { limit: async () => rows });
      }
    },
  }),
};
const transaction = vi.fn((read: (db: typeof tx) => unknown) => read(tx));

function saved(completedTaskKeys: string[]) {
  active.mockResolvedValue({
    roadmap: {
      id: "synthetic-roadmap",
      createdAt,
      archivedAt: null,
      targetRoleSlug: "frontend-developer",
    },
    versions: [],
    preview,
    completedTaskKeys,
  });
}

function tutorChoices(...slugs: string[]) {
  workspace.mockResolvedValue({
    ok: true,
    choices: slugs.map((skillSlug) => ({
      target: { kind: "skill", skillSlug },
      context: {
        basis: "saved-goal-skill",
        skillSlug,
        skillLabel: skillSlug.toUpperCase(),
        objective: "Synthetic objective",
      },
    })),
  });
}

function submitted(roleSlug: string, skillSlug: string, questionCount: number) {
  diagnostic.mockResolvedValue({
    versionId: "synthetic-diagnostic",
    version: 1,
    roleSlug,
    submittedAt: createdAt.toISOString(),
    skills: [
      { skillSlug, skill: skillSlug, awardedPoints: 0, maxPoints: 4, questionCount },
    ],
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  goal = "frontend-developer";
  step = 3;
  used = 0;
  vi.mocked(getVerifiedStudent).mockResolvedValue({
    id: owner,
    name: "Private synthetic name",
  });
  vi.mocked(isTutorPracticeAvailable).mockReturnValue(false);
  active.mockResolvedValue(null);
  diagnostic.mockResolvedValue(null);
  tutorChoices();
});

it("recommends existing roadmap review before other actions when the goal changed", async () => {
  goal = "data-analyst";
  saved([]);
  expect(await getStudentNextStep()).toMatchObject({
    status: "ready",
    value: {
      kind: "review-roadmap",
      reason: "saved-goal-mismatch",
      basis: "saved-goal-and-active-roadmap",
      href: "/dashboard/roadmap?review=updates",
    },
  });
  expect(workspace).not.toHaveBeenCalled();
});

it("reuses sequence order and skips saved completions deterministically", async () => {
  saved([]);
  const first = await getStudentNextStep();
  expect(first).toMatchObject({
    status: "ready",
    value: { kind: "continue-task", taskKey: html, href: "/dashboard/roadmap" },
  });
  expect(await getStudentNextStep()).toEqual(first);
  saved([html]);
  expect(await getStudentNextStep()).toMatchObject({ value: { taskKey: css } });
  expect(JSON.stringify(first)).not.toMatch(
    /synthetic-progress-owner|Private synthetic name|objective|signedTicket/,
  );
});

it("recommends the existing diagnostic for missing or limited evidence when eligible", async () => {
  expect(await getStudentNextStep()).toMatchObject({
    status: "ready",
    value: {
      kind: "gather-evidence",
      reason: "no-submitted-diagnostic",
      href: "/assessment",
    },
  });
  submitted("frontend-developer", "html", 1);
  used = 1;
  expect(await getStudentNextStep()).toMatchObject({
    value: { kind: "gather-evidence", reason: "limited-diagnostic-sample" },
  });
  used = 3;
  expect(await getStudentNextStep()).toMatchObject({
    value: { kind: "preview-roadmap", href: "/dashboard/roadmap?preview=first" },
  });
});

it("recommends only verified, covered Tutor topics, preferring a same-role practice priority", async () => {
  vi.mocked(isTutorPracticeAvailable).mockReturnValue(true);
  submitted("frontend-developer", "css", 2);
  tutorChoices("javascript", "python", "html", "css");
  const preferred = await getStudentNextStep();
  expect(preferred).toMatchObject({
    status: "ready",
    value: {
      kind: "tutor-practice",
      reason: "assessed-practice-priority",
      href: "/dashboard/tutor",
      explanation: expect.stringContaining("CSS"),
    },
  });
  tutorChoices("javascript", "python", "html");
  expect(await getStudentNextStep()).toMatchObject({
    value: {
      reason: "eligible-reviewed-practice",
      explanation: expect.stringContaining("HTML"),
    },
  });
  submitted("data-analyst", "html", 2);
  expect(await getStudentNextStep()).toMatchObject({
    value: { reason: "eligible-reviewed-practice" },
  });
  tutorChoices("javascript", "python");
  expect(await getStudentNextStep()).toMatchObject({
    value: { kind: "preview-roadmap" },
  });
});

it("returns no recommendation when there is no supported goal or actionable work", async () => {
  goal = null;
  expect(await getStudentNextStep()).toEqual({ status: "no-data" });
  goal = "frontend-developer";
  used = 3;
  saved([html, css]);
  expect(await getStudentNextStep()).toEqual({ status: "no-data" });
});

it("stops before querying data without a verified session and sanitizes failures", async () => {
  vi.mocked(getVerifiedStudent).mockResolvedValueOnce(null);
  expect(await getStudentNextStep()).toEqual({ status: "unavailable" });
  expect(getDatabase).not.toHaveBeenCalled();
  expect(active).not.toHaveBeenCalled();
  active.mockRejectedValueOnce(new Error("Private synthetic failure"));
  expect(await getStudentNextStep()).toEqual({ status: "unavailable" });
});
