import { beforeEach, describe, expect, it, vi } from "vitest";
import { readLatestSubmittedAssessmentEvidence } from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { getDatabase } from "@/server/db/client";
import { readStudentOnboardingInputs } from "@/server/onboarding/store";
import { roadmapPreviewSchema } from "./contract";
import { getStudentRoadmapPreview } from "./preview";

vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ requireVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: vi.fn(() => ({ transaction })) }));
vi.mock("@/server/onboarding/store", () => ({ readStudentOnboardingInputs: vi.fn() }));
vi.mock("@/server/assessment/store", () => ({
  readLatestSubmittedAssessmentEvidence: vi.fn(),
}));

const transaction = vi.fn((read: (tx: object) => unknown) => read(tx));
const tx = {};
const session = vi.mocked(requireVerifiedStudent);
const onboarding = vi.mocked(readStudentOnboardingInputs);
const assessment = vi.mocked(readLatestSubmittedAssessmentEvidence);
const submittedAt = "2026-12-01T09:00:00.000Z";

function skill(skillSlug: string, awardedPoints: number, questionCount = 2) {
  return { skillSlug, skill: skillSlug, awardedPoints, maxPoints: 4, questionCount };
}

function submit(...skills: ReturnType<typeof skill>[]) {
  assessment.mockResolvedValue({
    versionId: "synthetic-frontend-v1",
    version: 1,
    roleSlug: "frontend-developer",
    submittedAt,
    skills,
  });
}

function chooseGoal(
  targetRole?: string,
  ratings: Awaited<ReturnType<typeof readStudentOnboardingInputs>>["ratings"] = [],
) {
  onboarding.mockResolvedValue({
    profile: {
      educationLevel: "undergraduate",
      program: "BCA",
      academicStatus: "year-2",
      completedStep: targetRole ? 3 : 1,
      skillsSkipped: targetRole ? ratings.length === 0 : null,
    },
    // @ts-expect-error The inferred store result omits undefined for a missing goal row.
    targetRole,
    interests: ["frontend-developer", "data-analyst"],
    ratings,
  });
}

async function preview() {
  const result = await getStudentRoadmapPreview();
  if (result.status !== "ready") throw new Error("Expected a roadmap preview.");
  return result.preview;
}

beforeEach(() => {
  vi.clearAllMocks();
  session.mockResolvedValue({ id: "owner-fixture", name: "Private fixture name" });
  assessment.mockResolvedValue(null);
  chooseGoal("frontend-developer");
});

describe("deterministic student roadmap preview", () => {
  it("uses strong same-role evidence for application tasks while leaving every task planned", async () => {
    submit(
      skill("html", 4),
      skill("css", 4),
      skill("javascript", 4),
      skill("accessibility", 4),
    );
    const result = await preview();
    expect(result).toMatchObject({
      targetRole: {
        slug: "frontend-developer",
        label: "Frontend Developer",
        source: "saved-career-goal",
      },
      planningVersion: 1,
      catalogVersion: 1,
    });
    expect(result.milestones[0].tasks.every(({ purpose }) => purpose === "apply")).toBe(
      true,
    );
    expect(
      result.milestones
        .flatMap(({ tasks }) => tasks)
        .every(({ status }) => status === "planned"),
    ).toBe(true);
    expect(result.milestones[1].tasks.map(({ purpose }) => purpose)).toEqual([
      "gather-evidence",
      "gather-evidence",
    ]);
  });

  it("uses partial evidence for targeted practice and keeps exact assessment provenance", async () => {
    submit(skill("html", 4), skill("css", 1));
    const [html, css, javascript] = (await preview()).milestones[0].tasks;
    expect(html.purpose).toBe("apply");
    expect(css).toMatchObject({
      purpose: "practice",
      evidence: {
        assessment: {
          source: "assessment-verified",
          scope: "same-role",
          assessmentVersion: { id: "synthetic-frontend-v1", number: 1 },
          sourceRole: "frontend-developer",
          submittedAt,
          awardedPoints: 1,
          maxPoints: 4,
          questionCount: 2,
        },
        limitation: null,
      },
      explanation: {
        roleRationale: expect.any(String),
        source: { title: expect.any(String), url: expect.stringMatching(/^https:/) },
        evidenceReason: expect.stringContaining("practice priority"),
      },
      activity: expect.stringContaining("card layout"),
      completionCriteria: [expect.stringContaining("viewport widths")],
    });
    expect(javascript.evidence.limitation).toBe("no-assessment-evidence");
  });

  it("distinguishes self-reported confidence from missing assessment evidence", async () => {
    chooseGoal("frontend-developer", [{ skillSlug: "html", confidence: 4 }]);
    const [html, css] = (await preview()).milestones[0].tasks;
    expect(html).toMatchObject({
      purpose: "gather-evidence",
      evidence: {
        assessment: null,
        selfReported: { source: "self-reported", confidence: 4 },
        limitation: "no-assessment-evidence",
      },
      explanation: { evidenceReason: expect.stringContaining("self-reported") },
    });
    expect(css).toMatchObject({
      purpose: "gather-evidence",
      evidence: {
        assessment: null,
        selfReported: null,
        limitation: "no-assessment-evidence",
      },
      explanation: { evidenceReason: expect.stringContaining("unavailable") },
    });
  });

  it("gathers more evidence for a single question even when it received full points", async () => {
    submit(skill("html", 4, 1));
    expect((await preview()).milestones[0].tasks[0]).toMatchObject({
      purpose: "gather-evidence",
      evidence: {
        assessment: { questionCount: 1, awardedPoints: 4 },
        limitation: "single-question",
      },
      explanation: { evidenceReason: expect.stringContaining("one question") },
    });
  });

  it("uses the saved goal over interests and retains cross-role evidence as context", async () => {
    chooseGoal("backend-developer");
    submit(skill("javascript", 4));
    const result = await preview();
    expect(result.targetRole.slug).toBe("backend-developer");
    expect(result.milestones[0].tasks[0]).toMatchObject({
      skillSlug: "javascript",
      purpose: "gather-evidence",
      evidence: {
        assessment: { scope: "different-role", sourceRole: "frontend-developer" },
        limitation: "different-role-diagnostic",
      },
      explanation: { evidenceReason: expect.stringContaining("another role") },
    });

    chooseGoal("product-designer");
    const designer = await preview();
    expect(designer.targetRole.slug).toBe("product-designer");
    expect(designer.milestones.map(({ id }) => id)).toEqual(["core"]);
    expect(designer.milestones[0].tasks.map(({ skillSlug }) => skillSlug)).toEqual([
      "wireframing",
      "accessibility",
    ]);
  });

  it("orders core milestones and foundational skills first and produces identical output for identical inputs", async () => {
    const first = await preview();
    expect(first.milestones.map(({ id, position }) => [id, position])).toEqual([
      ["core", 1],
      ["supporting", 2],
    ]);
    expect(
      first.milestones.flatMap(({ tasks }) =>
        tasks.map(({ skillSlug, position }) => [skillSlug, position]),
      ),
    ).toEqual([
      ["html", 1],
      ["css", 2],
      ["javascript", 3],
      ["accessibility", 4],
      ["react", 5],
      ["git", 6],
    ]);
    expect(JSON.stringify(await preview())).toBe(JSON.stringify(first));
    expect(JSON.stringify(first)).not.toMatch(
      /owner-fixture|Private fixture name|"answers"|"rubric"/,
    );
  });

  it("handles an absent or unsupported saved role and validates the output contract", async () => {
    for (const targetRole of [undefined, "unsupported-fixture"]) {
      chooseGoal(targetRole);
      await expect(getStudentRoadmapPreview()).resolves.toEqual({
        status: "no-supported-saved-goal",
      });
    }
    chooseGoal("frontend-developer");
    const valid = await preview();
    expect(roadmapPreviewSchema.safeParse(valid).success).toBe(true);
    expect(
      roadmapPreviewSchema.safeParse({
        ...valid,
        targetRole: { ...valid.targetRole, slug: "unsupported-fixture" },
      }).success,
    ).toBe(false);
    expect(
      roadmapPreviewSchema.safeParse({
        ...valid,
        milestones: [...valid.milestones].reverse(),
      }).success,
    ).toBe(false);
  });

  it("keeps the foundation first and brings remaining core gaps ahead of application tasks", async () => {
    submit(skill("html", 4), skill("css", 4), skill("accessibility", 1));
    const result = await preview();
    expect(
      result.milestones[0].tasks.map(({ skillSlug, purpose, position }) => [
        skillSlug,
        purpose,
        position,
      ]),
    ).toEqual([
      ["html", "apply", 1],
      ["javascript", "gather-evidence", 2],
      ["accessibility", "practice", 3],
      ["css", "apply", 4],
    ]);
    expect(result.milestones[1].tasks[0].position).toBe(5);
  });

  it("returns a Zod failure for empty milestones without throwing", async () => {
    const result = await preview();
    expect(roadmapPreviewSchema.safeParse({ ...result, milestones: [] })).toMatchObject(
      {
        success: false,
        error: {
          issues: expect.arrayContaining([
            expect.objectContaining({ path: ["milestones"] }),
          ]),
        },
      },
    );
  });

  it.each(["apply", "practice"] as const)(
    "rejects %s tasks without assessment provenance",
    async (purpose) => {
      chooseGoal("frontend-developer", [{ skillSlug: "html", confidence: 4 }]);
      const result = await preview();
      expect(roadmapPreviewSchema.safeParse(result).success).toBe(true);
      const task = result.milestones[0].tasks[0];
      task.id = `frontend-developer:html:${purpose}`;
      task.purpose = purpose;
      expect(roadmapPreviewSchema.safeParse(result)).toMatchObject({
        success: false,
        error: {
          issues: expect.arrayContaining([
            expect.objectContaining({ path: ["milestones", 0, "tasks", 0, "purpose"] }),
          ]),
        },
      });
    },
  );

  it("rejects an assessment scope that contradicts its source role", async () => {
    chooseGoal("backend-developer");
    submit(skill("javascript", 4));
    const result = await preview();
    const evidence = result.milestones[0].tasks[0].evidence.assessment;
    if (!evidence) throw new Error("Expected synthetic assessment provenance.");
    evidence.scope = "same-role";
    expect(roadmapPreviewSchema.safeParse(result)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({
            path: ["milestones", 0, "tasks", 0, "evidence", "assessment", "scope"],
          }),
        ]),
      },
    });
  });

  it("rejects a single-question limitation when the assessment covers multiple questions", async () => {
    submit(skill("html", 4, 1));
    const result = await preview();
    const evidence = result.milestones[0].tasks[0].evidence.assessment;
    if (!evidence) throw new Error("Expected synthetic assessment provenance.");
    evidence.questionCount = 3;
    expect(roadmapPreviewSchema.safeParse(result)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({
            path: ["milestones", 0, "tasks", 0, "evidence", "limitation"],
          }),
        ]),
      },
    });
  });

  it("rejects a mismatched role label and a skill from another catalog role", async () => {
    const result = await preview();
    result.targetRole.label = "Data Analyst";
    const task = result.milestones[0].tasks[0];
    task.id = "frontend-developer:sql:gather-evidence";
    task.skillSlug = "sql";
    expect(roadmapPreviewSchema.safeParse(result)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ["targetRole", "label"] }),
          expect.objectContaining({ path: ["milestones", 0, "tasks", 0, "skillSlug"] }),
        ]),
      },
    });
  });

  it("rejects a supporting skill placed in the core milestone", async () => {
    const result = await preview();
    const task = result.milestones[0].tasks[0];
    const supportingTask = result.milestones[1].tasks[0];
    [task.id, supportingTask.id] = [supportingTask.id, task.id];
    [task.skillSlug, supportingTask.skillSlug] = [
      supportingTask.skillSlug,
      task.skillSlug,
    ];
    expect(roadmapPreviewSchema.safeParse(result)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ["milestones", 0, "tasks", 0, "skillSlug"] }),
        ]),
      },
    });
  });

  it("rejects task IDs that do not match the task role, skill and purpose", async () => {
    const result = await preview();
    result.milestones[0].tasks[0].id = "frontend-developer:html:apply";
    expect(roadmapPreviewSchema.safeParse(result)).toMatchObject({
      success: false,
      error: {
        issues: expect.arrayContaining([
          expect.objectContaining({ path: ["milestones", 0, "tasks", 0, "id"] }),
        ]),
      },
    });
  });

  it("reads one verified owner-scoped snapshot and propagates authorization failures", async () => {
    await preview();
    expect(session).toHaveBeenCalledTimes(1);
    expect(transaction).toHaveBeenCalledExactlyOnceWith(expect.any(Function), {
      isolationLevel: "repeatable read",
      accessMode: "read only",
    });
    expect(onboarding).toHaveBeenCalledExactlyOnceWith(tx, "owner-fixture");
    expect(assessment).toHaveBeenCalledExactlyOnceWith(tx, "owner-fixture");
    vi.clearAllMocks();
    const denied = new Error("Synthetic session denial");
    session.mockRejectedValueOnce(denied);
    await expect(getStudentRoadmapPreview()).rejects.toBe(denied);
    expect(getDatabase).not.toHaveBeenCalled();
  });
});
