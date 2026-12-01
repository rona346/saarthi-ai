import { describe, expect, it } from "vitest";
import { describeSkill, scoreChange } from "./results-summary";

describe("assessment result summaries", () => {
  it("reports an attempt-specific strength and does not recommend remedial practice", () => {
    expect(
      describeSkill({
        skillSlug: "css",
        awardedPoints: 3,
        maxPoints: 4,
        questionCount: 2,
      }),
    ).toEqual({
      status: "Strength in this attempt",
      practice: null,
    });
  });

  it("gives topic-specific practice guidance below the strength threshold", () => {
    expect(
      describeSkill({
        skillSlug: "javascript",
        awardedPoints: 1,
        maxPoints: 2,
        questionCount: 2,
      }),
    ).toMatchObject({
      status: "Practice priority",
      practice: expect.stringContaining("async"),
    });
  });

  it("does not infer a strength from a single question and supports an unrecognized topic", () => {
    expect(
      describeSkill({
        skillSlug: "another-topic",
        awardedPoints: 1,
        maxPoints: 1,
        questionCount: 1,
      }),
    ).toEqual({
      status: "Limited evidence",
      practice: expect.stringContaining("similar example"),
    });
  });

  it("shows signed changes only when both comparable scores are available", () => {
    const score = (totalPoints: number | null, maxPoints = 10) => ({
      totalPoints,
      maxPoints,
    });
    expect(scoreChange(score(10), score(8))).toBe(2);
    expect(scoreChange(score(0), score(1))).toBe(-1);
    expect(scoreChange(score(8), score(8))).toBe(0);
    expect(scoreChange(score(8, 12), score(8))).toBeNull();
    expect(scoreChange(score(null), score(8))).toBeNull();
  });
});
