import { describe, expect, it } from "vitest";
import { demoSprint, summarizeSprint } from "./demo-sprint";

describe("summarizeSprint", () => {
  it("derives progress and the next day from the sample tasks", () => {
    expect(summarizeSprint(demoSprint.tasks)).toMatchObject({
      total: 7,
      completed: 3,
      percent: 43,
      next: { day: 4, title: "Build a responsive card" },
    });
  });

  it("has no next task for empty or completed sprints", () => {
    expect(summarizeSprint([])).toEqual({
      total: 0,
      completed: 0,
      percent: 0,
      next: null,
    });
    expect(
      summarizeSprint(demoSprint.tasks.map((task) => ({ ...task, completed: true }))),
    ).toMatchObject({
      percent: 100,
      next: null,
    });
  });
});
