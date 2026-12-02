import { afterEach, describe, expect, it, vi } from "vitest";
import { careerRoleCatalogV1 } from "@/server/career-intelligence/role-catalog";
import type { RoadmapPreview } from "./contract";
import { skillDevelopmentSequenceSchema } from "./skill-sequence";
import { deriveSkillDevelopmentSequence } from "./skill-sequence-derive";
import { skillSequencePolicyV1 } from "./skill-sequence-policy";

vi.mock("server-only", () => ({}));

const overrides = vi.hoisted(() => ({
  frontendEdges: null as unknown[] | null,
  omitCssEffort: false,
}));
vi.mock(import("./skill-sequence-policy"), async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    get skillSequencePolicyV1() {
      const policy = original.skillSequencePolicyV1;
      if (!overrides.frontendEdges && !overrides.omitCssEffort) return policy;
      const effortBySkill = { ...policy.effortBySkill };
      if (overrides.omitCssEffort) Reflect.deleteProperty(effortBySkill, "css");
      return {
        ...policy,
        effortBySkill,
        dependenciesByRole: {
          ...policy.dependenciesByRole,
          "frontend-developer": (overrides.frontendEdges ??
            policy.dependenciesByRole[
              "frontend-developer"
            ]) as (typeof policy.dependenciesByRole)["frontend-developer"],
        },
      };
    },
  };
});

afterEach(() => {
  overrides.frontendEdges = null;
  overrides.omitCssEffort = false;
});

type Role = (typeof careerRoleCatalogV1.roles)[number];
type Task = RoadmapPreview["milestones"][number]["tasks"][number];
const frontend = careerRoleCatalogV1.roles[0];

function fixture(
  role: Role = frontend,
  skillSlugs = role.skills.map(({ skillSlug }) => skillSlug),
): RoadmapPreview {
  let taskPosition = 0;
  return {
    targetRole: { slug: role.roleSlug, label: role.label, source: "saved-career-goal" },
    planningVersion: 1,
    catalogVersion: 1,
    milestones: (["core", "supporting"] as const).flatMap((priority, index) => {
      const tasks = skillSlugs.flatMap((skillSlug): Task[] => {
        const skill = role.skills.find(
          (item) => item.skillSlug === skillSlug && item.priority === priority,
        );
        if (!skill) return [];
        return [
          {
            id: `${role.roleSlug}:${skillSlug}:gather-evidence`,
            position: ++taskPosition,
            skillSlug,
            priority,
            purpose: "gather-evidence",
            status: "planned",
            objective: `Practise ${skillSlug}.`,
            activity: "Use a synthetic example.",
            completionCriteria: ["Save one example."],
            evidence: {
              assessment: null,
              selfReported: null,
              limitation: "no-assessment-evidence",
            },
            explanation: {
              roleRationale: skill.rationale,
              source: careerRoleCatalogV1.sources[skill.source],
              evidenceReason: "No assessment evidence is available for this exercise.",
            },
          },
        ];
      });
      return tasks.length > 0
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

function derive(input: unknown) {
  const result = deriveSkillDevelopmentSequence(input);
  if (result.status !== "ready")
    throw new Error(`Expected a sequence, received ${result.reason}`);
  return result.sequence;
}

function assessment(
  sourceRole: string,
  questionCount: number,
): NonNullable<Task["evidence"]["assessment"]> {
  return {
    source: "assessment-verified",
    scope: sourceRole === frontend.roleSlug ? "same-role" : "different-role",
    sourceRole,
    assessmentVersion: { id: "synthetic-v1", number: 1 },
    submittedAt: "2026-12-01T09:00:00.000Z",
    questionCount,
    awardedPoints: 1,
    maxPoints: 2,
  };
}

describe("deriveSkillDevelopmentSequence", () => {
  it.each(careerRoleCatalogV1.roles)(
    "returns a valid preview sequence for $roleSlug",
    (role) => {
      const sequence = derive(fixture(role));
      expect(skillDevelopmentSequenceSchema.safeParse(sequence).success).toBe(true);
      expect(sequence.role.slug).toBe(role.roleSlug);
      expect(sequence.roadmapSource).toBe("preview");
      expect(sequence.skills.map(({ skillSlug }) => skillSlug).sort()).toEqual(
        role.skills.map(({ skillSlug }) => skillSlug).sort(),
      );
      expect(
        sequence.skills.flatMap(({ taskReferences }) =>
          taskReferences.map(({ completion }) => completion),
        ),
      ).toEqual(role.skills.map(() => ({ status: "not-saved" })));
    },
  );

  it("builds dependency layers, groups parallel skills, and preserves priority and saved task order inside a layer", () => {
    const roadmap = fixture(frontend, [
      "javascript",
      "accessibility",
      "css",
      "html",
      "react",
      "git",
    ]);
    const before = structuredClone(roadmap);
    const sequence = derive(roadmap);
    expect(sequence.stages).toEqual([
      { position: 1, skillSlugs: ["javascript", "html", "git"] },
      { position: 2, skillSlugs: ["accessibility", "css", "react"] },
    ]);
    expect(sequence.skills.map(({ skillSlug }) => skillSlug)).toEqual(
      sequence.stages.flatMap(({ skillSlugs }) => skillSlugs),
    );
    expect(
      sequence.dependencies.every(({ predecessorInSequence }) => predecessorInSequence),
    ).toBe(true);
    expect(derive(structuredClone(roadmap))).toEqual(sequence);
    expect(roadmap).toEqual(before);
  });

  it("keeps guidance for a missing predecessor in a partial roadmap without creating a task", () => {
    const sequence = derive(fixture(frontend, ["css"]));
    expect(sequence.stages).toEqual([{ position: 1, skillSlugs: ["css"] }]);
    expect(sequence.dependencies).toEqual([
      {
        edge: skillSequencePolicyV1.dependenciesByRole["frontend-developer"][0],
        predecessorInSequence: false,
      },
    ]);
    expect(sequence.skills[0].taskReferences).toHaveLength(1);
    expect(sequence.skills[0].taskReferences[0].completion).toEqual({
      status: "not-saved",
    });
  });

  it("groups multiple tasks without changing order, evidence, or purpose and leaves combined effort unknown", () => {
    const roadmap = fixture(frontend, ["html", "css", "javascript"]);
    const milestone = roadmap.milestones[0];
    const [html, css, javascript] = milestone.tasks;
    html.evidence.selfReported = { source: "self-reported", confidence: 4 };
    css.evidence = {
      assessment: assessment("frontend-developer", 1),
      limitation: "single-question",
      selfReported: null,
    };
    javascript.evidence = {
      assessment: assessment("backend-developer", 2),
      limitation: "different-role-diagnostic",
      selfReported: null,
    };
    const apply: Task = {
      ...html,
      id: "frontend-developer:html:apply",
      purpose: "apply",
      position: 4,
      evidence: {
        assessment: assessment("frontend-developer", 2),
        limitation: null,
        selfReported: null,
      },
    };
    milestone.tasks.push(apply);
    const sequence = derive(roadmap);
    for (const skill of sequence.skills) {
      expect(skill.taskReferences).toEqual(
        milestone.tasks
          .filter(({ skillSlug }) => skillSlug === skill.skillSlug)
          .map((task) => ({
            milestoneId: milestone.id,
            taskKey: task.id,
            purpose: task.purpose,
            evidence: task.evidence,
            completion: { status: "not-saved" },
          })),
      );
    }
    expect(
      sequence.skills.find(({ skillSlug }) => skillSlug === "html")?.effort,
    ).toBeNull();
  });

  it("uses only the per-activity policy effort and preserves missing and unknown estimates", () => {
    const roadmap = fixture(frontend);
    const sequence = derive(roadmap);
    expect(
      sequence.skills.find(({ skillSlug }) => skillSlug === "css")?.effort,
    ).toEqual(skillSequencePolicyV1.effortBySkill.css);
    expect(
      sequence.skills.find(({ skillSlug }) => skillSlug === "react")?.effort,
    ).toBeNull();
    overrides.omitCssEffort = true;
    expect(
      derive(roadmap).skills.find(({ skillSlug }) => skillSlug === "css")?.effort,
    ).toBeNull();
  });

  it.each([
    [
      "cycles outside the partial roadmap",
      [
        ["html", "css"],
        ["css", "html"],
      ],
    ],
    ["self-dependencies", [["html", "html"]]],
    [
      "duplicate edges",
      [
        ["html", "css"],
        ["html", "css"],
      ],
    ],
    ["unknown skills", [["unknown-skill", "html"]]],
    ["out-of-role skills", [["sql", "html"]]],
  ])("rejects invalid policy edges: %s", (_name, pairs) => {
    overrides.frontendEdges = pairs.map(([fromSkillSlug, toSkillSlug]) => ({
      fromSkillSlug,
      toSkillSlug,
      kind: "recommended-before",
      rationale: "Synthetic dependency.",
    }));
    expect(deriveSkillDevelopmentSequence(fixture(frontend, ["javascript"]))).toEqual({
      status: "unavailable",
      reason: "invalid-policy",
    });
  });

  it.each([
    [2, 1],
    [1, 2],
    [2, 2],
  ])(
    "returns a safe unavailable result for planning %s / catalog %s",
    (planningVersion, catalogVersion) => {
      expect(
        deriveSkillDevelopmentSequence({
          ...fixture(),
          planningVersion,
          catalogVersion,
        }),
      ).toEqual({ status: "unavailable", reason: "unsupported-version" });
    },
  );

  it("returns a safe unavailable result for empty and invalid previews", () => {
    const roadmap = fixture();
    const malformed = structuredClone(roadmap);
    malformed.milestones[0].tasks[0].status = "completed" as never;
    const wrongRoleSkill = structuredClone(roadmap);
    wrongRoleSkill.milestones[0].tasks[0].skillSlug = "sql";
    const emptyMilestone = structuredClone(roadmap);
    emptyMilestone.milestones[0].tasks = [];
    for (const invalid of [
      null,
      {},
      { ...roadmap, planningVersion: "1" },
      { ...roadmap, milestones: [] },
      emptyMilestone,
      wrongRoleSkill,
      malformed,
    ]) {
      expect(deriveSkillDevelopmentSequence(invalid)).toEqual({
        status: "unavailable",
        reason: "invalid-roadmap",
      });
    }
  });
});
