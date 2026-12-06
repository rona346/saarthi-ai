import { describe, expect, it, vi } from "vitest";
import {
  calculateStudentProgress,
  type ProgressInput,
  type SubmittedAttempt,
} from "./calculate";

vi.mock("server-only", () => ({}));

const empty: ProgressInput = {
  roadmap: null,
  savedGoal: null,
  attempts: [],
  latestEvidence: [],
  selfReported: [],
};

const roadmap: NonNullable<ProgressInput["roadmap"]> = {
  roleSlug: "frontend-developer",
  revision: 2,
  milestoneIds: ["core", "supporting", "empty"],
  tasks: [
    {
      id: "first",
      milestoneId: "core",
      skillSlug: "html",
      label: "HTML",
      completion: "carried-forward",
    },
    {
      id: "second",
      milestoneId: "core",
      skillSlug: "css",
      label: "CSS",
      completion: "recorded",
    },
    {
      id: "third",
      milestoneId: "supporting",
      skillSlug: "css",
      label: "CSS",
      completion: null,
    },
  ],
};

const earlier: SubmittedAttempt = {
  version: { id: "frontend-v1", number: 1, roleSlug: "frontend-developer" },
  attemptNumber: 1,
  submittedAt: new Date("2026-12-01T10:00:00Z"),
  awardedPoints: 2,
  maxPoints: 5,
};

const latest: SubmittedAttempt = {
  ...earlier,
  attemptNumber: 2,
  submittedAt: new Date("2026-12-02T10:00:00Z"),
  awardedPoints: 4,
};

describe("deterministic student progress calculations", () => {
  it("counts unique tasks and fully completed nonempty milestones, including carried-forward state", () => {
    const progress = calculateStudentProgress({
      ...empty,
      roadmap: { ...roadmap, tasks: [...roadmap.tasks, roadmap.tasks[0]] },
    });
    expect(progress.roadmap).toEqual({
      status: "ready",
      roleSlug: "frontend-developer",
      revision: 2,
      tasks: { source: "student-marked", completed: 2, total: 3, carriedForward: 1 },
      milestones: { completed: 1, total: 3 },
    });
    expect(progress.skills).toMatchObject({
      status: "ready",
      items: [
        { skillSlug: "css", tasks: { completed: 1, total: 2, carriedForward: 0 } },
        { skillSlug: "html", tasks: { completed: 1, total: 1, carriedForward: 1 } },
      ],
    });
    expect(progress).not.toHaveProperty("activity");
  });

  it("distinguishes missing or empty plans from a saved plan with zero completed work", () => {
    expect(calculateStudentProgress(empty)).toEqual({
      roadmap: { status: "no-data" },
      assessment: { status: "no-data" },
      skills: { status: "no-data" },
    });
    expect(
      calculateStudentProgress({ ...empty, roadmap: { ...roadmap, tasks: [] } })
        .roadmap,
    ).toEqual({ status: "no-data" });
    expect(
      calculateStudentProgress({
        ...empty,
        roadmap: {
          ...roadmap,
          tasks: roadmap.tasks.map((task) => ({ ...task, completion: null })),
        },
      }).roadmap,
    ).toMatchObject({ status: "ready", tasks: { completed: 0, total: 3 } });
  });

  it("compares submitted points within the same version and denominator deterministically", () => {
    const expected = calculateStudentProgress({
      ...empty,
      attempts: [latest, earlier],
    });
    expect(expected.assessment).toMatchObject({
      status: "ready",
      latest: { awardedPoints: 4, maxPoints: 5 },
      comparison: {
        status: "ready",
        pointChange: 2,
        previous: { awardedPoints: 2, maxPoints: 5 },
      },
    });
    expect(calculateStudentProgress({ ...empty, attempts: [earlier, latest] })).toEqual(
      expected,
    );
  });

  it.each([
    { ...earlier, version: { ...earlier.version, id: "frontend-v2", number: 2 } },
    { ...earlier, maxPoints: 8 },
  ])("returns limited evidence for an incomparable earlier score", (incomparable) => {
    expect(
      calculateStudentProgress({ ...empty, attempts: [latest, incomparable] })
        .assessment,
    ).toMatchObject({ status: "ready", comparison: { status: "limited-evidence" } });
  });

  it("keeps single-question, cross-role assessment, self-report, and roadmap completion separate", () => {
    const progress = calculateStudentProgress({
      ...empty,
      roadmap,
      savedGoal: "data-analyst",
      attempts: [latest],
      selfReported: [{ skillSlug: "html", label: "HTML", confidence: 4 }],
      latestEvidence: [
        {
          skillSlug: "html",
          label: "HTML",
          awardedPoints: 0,
          maxPoints: 2,
          questionCount: 1,
        },
      ],
    });
    expect(progress.skills).toMatchObject({
      status: "ready",
      items: [
        { skillSlug: "css", assessment: null, confidence: null },
        {
          skillSlug: "html",
          tasks: { source: "student-marked", completed: 1, total: 1 },
          assessment: {
            source: "assessment-verified",
            status: "limited-evidence",
            roleRelevance: "different-role",
            awardedPoints: 0,
            maxPoints: 2,
            questionCount: 1,
          },
          confidence: { source: "self-reported", rating: 4, maxRating: 4 },
        },
      ],
    });
  });
});
