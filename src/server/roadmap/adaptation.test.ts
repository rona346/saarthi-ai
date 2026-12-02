import { describe, expect, it, vi } from "vitest";
import { careerRoleCatalogV1 } from "@/server/career-intelligence/role-catalog";
import { evaluateRoadmapAdaptation, roadmapAdaptationPolicyV1 } from "./adaptation";
import { roadmapPreviewSchema, type RoadmapPreview } from "./contract";

vi.mock("server-only", () => ({}));

type Role = (typeof careerRoleCatalogV1.roles)[number];
type Task = RoadmapPreview["milestones"][number]["tasks"][number];
type Assessment = NonNullable<Task["evidence"]["assessment"]>;
const frontend = careerRoleCatalogV1.roles[0];
const analyst = careerRoleCatalogV1.roles[2];
const earlier = "2026-12-01T09:00:00.000Z";
const later = "2026-12-02T09:00:00.000Z";

function assessment(overrides: Partial<Assessment> = {}): Assessment {
  return {
    source: "assessment-verified",
    scope: "same-role",
    sourceRole: frontend.roleSlug,
    assessmentVersion: { id: "synthetic-v1", number: 1 },
    submittedAt: later,
    questionCount: 2,
    awardedPoints: 2,
    maxPoints: 4,
    ...overrides,
  };
}

type Spec = {
  skillSlug: Task["skillSlug"];
  assessment?: Assessment;
  purpose?: Task["purpose"];
  selfReported?: Task["evidence"]["selfReported"];
  objective?: string;
  activity?: string;
  criteria?: string[];
};

function preview(specs: readonly Spec[], role: Role = frontend): RoadmapPreview {
  let position = 0;
  return {
    targetRole: { slug: role.roleSlug, label: role.label, source: "saved-career-goal" },
    planningVersion: 1,
    catalogVersion: 1,
    milestones: (["core", "supporting"] as const).flatMap((priority, index) => {
      const tasks = specs.flatMap((spec): Task[] => {
        const skill = role.skills.find(
          (item) => item.skillSlug === spec.skillSlug && item.priority === priority,
        );
        if (!skill) return [];
        const evidence = spec.assessment ?? null;
        const limitation = !evidence
          ? "no-assessment-evidence"
          : evidence.scope === "different-role"
            ? "different-role-diagnostic"
            : evidence.questionCount === 1
              ? "single-question"
              : null;
        const purpose = spec.purpose ?? (limitation ? "gather-evidence" : "practice");
        return [
          {
            id: `${role.roleSlug}:${spec.skillSlug}:${purpose}`,
            position: ++position,
            skillSlug: spec.skillSlug,
            priority,
            purpose,
            status: "planned",
            objective: spec.objective ?? `Practise ${spec.skillSlug}.`,
            activity: spec.activity ?? "Work through one example.",
            completionCriteria: spec.criteria ?? [
              "Record the input.",
              "Record the result.",
            ],
            evidence: {
              assessment: evidence,
              selfReported: spec.selfReported ?? null,
              limitation,
            },
            explanation: {
              roleRationale: skill.rationale,
              source: careerRoleCatalogV1.sources[skill.source],
              evidenceReason: "Synthetic exercise evidence.",
            },
          },
        ];
      });
      return tasks.length
        ? [
            {
              id: priority,
              position: index + 1,
              goal: `Practise ${priority} skills.`,
              tasks,
            },
          ]
        : [];
    }),
  };
}

function decide(
  current: unknown,
  candidate: unknown = current,
  completedTaskKeys: readonly string[] = [],
  policyVersion: number = roadmapAdaptationPolicyV1.version,
) {
  return evaluateRoadmapAdaptation({
    current,
    candidate,
    completedTaskKeys,
    policyVersion,
  });
}

function taskKey(skill: string, purpose = "gather-evidence") {
  return `${frontend.roleSlug}:${skill}:${purpose}`;
}

describe("evaluateRoadmapAdaptation", () => {
  it("keeps completion-only changes and returns the earliest unfinished parallel stage", () => {
    const current = preview([
      { skillSlug: "html" },
      { skillSlug: "css" },
      { skillSlug: "javascript" },
      { skillSlug: "git" },
    ]);
    expect(
      decide(current, current, [taskKey("html"), taskKey("git"), "unknown-task"]),
    ).toEqual({
      status: "keep",
      reason: "learning-plan-unchanged",
      policyVersion: 1,
      skillChanges: [],
      nextWork: { stage: 1, taskKeys: [taskKey("javascript")] },
    });
    expect(
      decide(current, current, [
        taskKey("html"),
        taskKey("javascript"),
        taskKey("git"),
      ]),
    ).toMatchObject({
      status: "keep",
      nextWork: { stage: 2, taskKeys: [taskKey("css")] },
    });
    expect(
      decide(current, current, [
        taskKey("html"),
        taskKey("javascript"),
        taskKey("git"),
        taskKey("css"),
      ]),
    ).toMatchObject({
      status: "keep",
      reason: "all-tasks-complete",
      nextWork: null,
    });
  });

  it("keeps equivalent retakes and score changes that do not change learning work", () => {
    const old = assessment({ submittedAt: earlier });
    const current = preview([{ skillSlug: "html", assessment: old }]);
    for (const awardedPoints of [2, 1]) {
      const result = decide(
        current,
        preview([{ skillSlug: "html", assessment: assessment({ awardedPoints }) }]),
      );
      expect(result).toMatchObject({
        status: "keep",
        reason: "learning-plan-unchanged",
        skillChanges: [
          {
            skillSlug: "html",
            decision: "keep",
            reason: "learning-unchanged",
            learningChanges: [],
            previous: [{ evidence: { assessment: old } }],
            candidate: [{ evidence: { assessment: { submittedAt: later } } }],
          },
        ],
      });
    }
  });

  it("proposes targeted work for meaningful new same-role evidence without inferring completion", () => {
    const current = preview([{ skillSlug: "html" }, { skillSlug: "css" }]);
    const sampled = assessment({ awardedPoints: 4 });
    const candidate = preview([
      { skillSlug: "html" },
      { skillSlug: "css", assessment: sampled, purpose: "apply" },
    ]);
    const result = decide(current, candidate, [taskKey("html"), taskKey("css")]);
    expect(result).toMatchObject({
      status: "propose-revision",
      reason: "new-same-role-evidence",
      progress: {
        eligibleTaskKeys: [taskKey("html")],
        historyOnlyTaskKeys: [taskKey("css")],
      },
      nextWork: { stage: 2, taskKeys: [taskKey("css", "apply")] },
      skillChanges: [
        {
          skillSlug: "css",
          decision: "revise",
          learningChanges: ["task-purpose-changed"],
          previous: [{ evidence: { limitation: "no-assessment-evidence" } }],
          candidate: [
            { purpose: "apply", evidence: { assessment: sampled, limitation: null } },
          ],
        },
      ],
    });
    if (result.status !== "propose-revision")
      throw new Error("Expected a proposed roadmap.");
    expect(roadmapPreviewSchema.parse(result.candidate)).toEqual(candidate);
    expect(
      result.candidate.milestones[0].tasks.every(({ status }) => status === "planned"),
    ).toBe(true);
  });

  it("keeps earlier tasks and provenance where the new submission has limited or missing coverage", () => {
    const old = assessment({ submittedAt: earlier });
    const current = preview([
      { skillSlug: "html", assessment: old },
      { skillSlug: "javascript", assessment: old },
      { skillSlug: "css" },
    ]);
    const candidate = preview([
      { skillSlug: "javascript" },
      { skillSlug: "html", assessment: assessment({ questionCount: 1 }) },
      { skillSlug: "css", assessment: assessment() },
    ]);
    const result = decide(current, candidate, [
      taskKey("html", "practice"),
      taskKey("javascript", "practice"),
    ]);
    expect(result).toMatchObject({
      status: "propose-revision",
      skillChanges: [
        {
          skillSlug: "html",
          decision: "keep",
          reason: "insufficient-new-evidence",
          candidate: [{ evidence: { limitation: "single-question" } }],
        },
        {
          skillSlug: "javascript",
          decision: "keep",
          reason: "insufficient-new-evidence",
          candidate: [{ evidence: { limitation: "no-assessment-evidence" } }],
        },
        { skillSlug: "css", decision: "revise" },
      ],
      progress: {
        eligibleTaskKeys: [
          taskKey("html", "practice"),
          taskKey("javascript", "practice"),
        ],
        historyOnlyTaskKeys: [],
      },
    });
    if (result.status !== "propose-revision")
      throw new Error("Expected a proposed roadmap.");
    expect(result.candidate.milestones[0].tasks.slice(0, 2)).toEqual(
      current.milestones[0].tasks.slice(0, 2),
    );
  });

  it.each([
    { selfReported: { source: "self-reported" as const, confidence: 4 } },
    { assessment: assessment({ questionCount: 1 }) },
    {
      assessment: assessment({
        sourceRole: "backend-developer",
        scope: "different-role",
      }),
    },
    {},
  ])(
    "keeps the plan when only weak or missing evidence accompanies a different exercise (%j)",
    (spec) => {
      const current = preview([{ skillSlug: "html" }]);
      expect(
        decide(
          current,
          preview([
            { skillSlug: "html", ...spec, activity: "Use a different exercise." },
          ]),
        ),
      ).toMatchObject({
        status: "keep",
        skillChanges: [
          {
            decision: "keep",
            reason: "insufficient-new-evidence",
            learningChanges: ["exercise-changed"],
          },
        ],
      });
    },
  );

  it("does not use an older role submission to advance a previously unsampled skill", () => {
    const current = preview([
      { skillSlug: "html", assessment: assessment() },
      { skillSlug: "css" },
    ]);
    const candidate = preview([
      { skillSlug: "html" },
      { skillSlug: "css", assessment: assessment({ submittedAt: earlier }) },
    ]);
    expect(decide(current, candidate)).toMatchObject({
      status: "keep",
      skillChanges: [{ decision: "keep" }, { decision: "keep" }],
    });
  });

  it("proposes a relative learning priority change supported by new same-role evidence", () => {
    const before = assessment({ submittedAt: earlier });
    const current = preview([
      { skillSlug: "javascript", assessment: before },
      { skillSlug: "html", assessment: before },
    ]);
    const candidate = preview([
      { skillSlug: "html", assessment: assessment({ awardedPoints: 1 }) },
      { skillSlug: "javascript", assessment: assessment() },
    ]);
    const result = decide(current, candidate);
    expect(result).toMatchObject({
      status: "propose-revision",
      skillChanges: [
        { skillSlug: "javascript", decision: "keep" },
        {
          skillSlug: "html",
          decision: "revise",
          learningChanges: ["relative-order-changed"],
        },
      ],
    });
    if (result.status !== "propose-revision")
      throw new Error("Expected a proposed roadmap.");
    expect(
      result.candidate.milestones[0].tasks.map(({ id, position }) => [id, position]),
    ).toEqual([
      [taskKey("html", "practice"), 1],
      [taskKey("javascript", "practice"), 2],
    ]);
  });

  it("keeps the plan when a proposed reorder cannot change the saved order", () => {
    const old = assessment({ submittedAt: earlier });
    const current = preview([
      { skillSlug: "html", assessment: old },
      { skillSlug: "css", assessment: old },
      { skillSlug: "javascript", assessment: old },
    ]);
    const candidate = preview([
      { skillSlug: "css", assessment: assessment() },
      { skillSlug: "javascript", assessment: assessment({ awardedPoints: 1 }) },
      { skillSlug: "html", assessment: assessment() },
    ]);
    expect(decide(current, candidate)).toMatchObject({
      status: "keep",
      skillChanges: expect.arrayContaining([
        expect.objectContaining({
          skillSlug: "javascript",
          decision: "keep",
          reason: "preserved-saved-order",
        }),
      ]),
    });
  });

  it("offers a supported new goal without carrying any old goal progress", () => {
    const current = preview([{ skillSlug: "html" }]);
    const candidate = preview([{ skillSlug: "sql" }], analyst);
    expect(decide(current, candidate, [taskKey("html")])).toMatchObject({
      status: "propose-revision",
      reason: "career-goal-changed",
      candidate,
      progress: { eligibleTaskKeys: [], historyOnlyTaskKeys: [taskKey("html")] },
      nextWork: { stage: 1, taskKeys: ["data-analyst:sql:gather-evidence"] },
    });
  });

  it("reports exact carry-forward for task keys, normalized objectives, and ordered criteria", () => {
    const before = assessment({ submittedAt: earlier });
    const after = assessment({ awardedPoints: 1 });
    const current = preview([
      { skillSlug: "html", assessment: before },
      { skillSlug: "css", assessment: before },
      { skillSlug: "javascript", assessment: before },
    ]);
    const candidate = preview([
      {
        skillSlug: "html",
        assessment: after,
        objective: "   Practise html. ",
        activity: "Try another input.",
      },
      {
        skillSlug: "css",
        assessment: after,
        criteria: ["Record the result.", "Record the input."],
      },
      {
        skillSlug: "javascript",
        assessment: after,
        objective: "Check an output against a given value.",
      },
    ]);
    expect(
      decide(current, candidate, [
        taskKey("css", "practice"),
        taskKey("html", "practice"),
        taskKey("javascript", "practice"),
        "unowned-task",
      ]),
    ).toMatchObject({
      status: "propose-revision",
      progress: {
        eligibleTaskKeys: [taskKey("html", "practice")],
        historyOnlyTaskKeys: [
          taskKey("css", "practice"),
          taskKey("javascript", "practice"),
        ],
      },
    });
  });

  it("is deterministic across normalized previews and completion-key order without mutating inputs", () => {
    const current = preview([{ skillSlug: "html" }, { skillSlug: "css" }]);
    const candidate = preview([
      { skillSlug: "html" },
      { skillSlug: "css", assessment: assessment() },
    ]);
    const baseline = structuredClone({ current, candidate });
    const spaced = structuredClone(candidate);
    spaced.milestones[0].tasks[1].objective = "  Practise css.  ";
    const result = decide(current, candidate, [taskKey("css"), taskKey("html")]);
    expect(
      decide(current, spaced, [taskKey("html"), taskKey("css"), taskKey("html")]),
    ).toEqual(result);
    expect({ current, candidate }).toEqual(baseline);
  });

  it("returns safe unavailable reasons for missing, unsupported, or invalid previews and policy versions", () => {
    const current = preview([{ skillSlug: "html" }]);
    for (const [decision, reason] of [
      [decide(null, current), "no-active-roadmap"],
      [decide(current, null), "unsupported-goal"],
      [
        decide(current, {
          ...current,
          targetRole: { ...current.targetRole, slug: "unknown-role" },
        }),
        "unsupported-goal",
      ],
      [decide(current, { ...current, planningVersion: 2 }), "incompatible-versions"],
      [decide({ ...current, catalogVersion: 2 }, current), "incompatible-versions"],
      [decide(current, current, [], 2), "incompatible-versions"],
      [decide(current, { ...current, milestones: [] }), "invalid-preview"],
      [decide({ ownerId: "private" }, current), "invalid-preview"],
    ])
      expect(decision).toEqual({ status: "unavailable", reason, policyVersion: 1 });
  });
});
