import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  tutorError,
  tutorMaxRequestBytes,
  tutorRequestSchema,
  tutorResponseSchema,
  tutorTeachingContextSchema,
} from "./contract";

vi.mock("server-only", () => ({}));

const envelope = { version: 1, requestId: randomUUID() };
const skill = { kind: "skill", skillSlug: "html" };
const task = {
  kind: "roadmap-task",
  versionId: randomUUID(),
  taskKey: "frontend-developer:html:practice",
};
const explain = {
  ...envelope,
  operation: "explain",
  target: skill,
  language: "hinglish",
  question: "  Semantic HTML kya hai?  ",
};

describe("tutor request contract", () => {
  it("accepts each operation, both languages, and both target variants", () => {
    expect(tutorRequestSchema.parse(explain).operation).toBe("explain");
    expect(tutorRequestSchema.parse(explain)).toMatchObject({
      question: "Semantic HTML kya hai?",
    });
    expect(
      tutorRequestSchema.parse({
        ...envelope,
        operation: "start-practice",
        target: task,
        language: "en",
      }),
    ).toMatchObject({ target: task });
    expect(
      tutorRequestSchema.parse({
        ...envelope,
        operation: "grade-practice",
        ticket: "opaque-example.signature",
        selectedOptionId: "d",
      }),
    ).toMatchObject({ operation: "grade-practice" });
  });

  it.each([
    ["studentId", "student"],
    ["targetRole", "frontend-developer"],
    ["objective", "override"],
    ["grade", 100],
    ["rubric", "override"],
    ["model", "override"],
    ["messages", []],
  ])("rejects unknown request field %s", (key, value) => {
    expect(tutorRequestSchema.safeParse({ ...explain, [key]: value }).success).toBe(
      false,
    );
  });

  it.each([
    { version: 2 },
    { requestId: "not-a-uuid" },
    { language: "hi" },
    { question: " " },
    { question: "a".repeat(1201) },
    { target: { ...skill, studentId: "forged" } },
    { target: { ...skill, skillSlug: "bad/slug" } },
    { target: { ...skill, skillSlug: "a".repeat(81) } },
    { target: { ...task, versionId: "bad" } },
    { target: { ...task, taskKey: "frontend-developer:html:unknown" } },
    { target: { ...task, taskKey: `frontend-developer:${"a".repeat(180)}:practice` } },
  ])("rejects invalid overrides %#", (override) => {
    expect(tutorRequestSchema.safeParse({ ...explain, ...override }).success).toBe(
      false,
    );
  });

  it("rejects operation fields that belong to another request and bounds grading input", () => {
    expect(
      tutorRequestSchema.safeParse({ ...explain, operation: "start-practice" }).success,
    ).toBe(false);
    const grade = {
      ...envelope,
      operation: "grade-practice",
      ticket: "opaque",
      selectedOptionId: "a",
    };
    for (const change of [
      { ticket: "" },
      { ticket: "a".repeat(2049) },
      { ticket: "not opaque" },
      { selectedOptionId: "e" },
      { target: skill },
    ]) {
      expect(tutorRequestSchema.safeParse({ ...grade, ...change }).success).toBe(false);
    }
  });

  it("bounds UTF-8 bytes before trimming even when the normalized question is short", () => {
    const input = { ...explain, question: "　".repeat(4100) + "HTML?" };
    expect(JSON.stringify(input).length).toBeLessThan(tutorMaxRequestBytes);
    expect(Buffer.byteLength(JSON.stringify(input), "utf8")).toBeGreaterThan(
      tutorMaxRequestBytes,
    );
    expect(tutorRequestSchema.safeParse(input).success).toBe(false);
    expect(
      tutorRequestSchema.safeParse({ ...input, question: "　HTML?　" }).success,
    ).toBe(true);
  });
});

describe("tutor response and context contracts", () => {
  const expression = {
    kind: "explanation",
    source: "ai-generated",
    contextBasis: "saved-goal-skill",
    explanation: "Use semantic tags.",
    example: "Use a label with an input.",
    nextStep: "Try a form.",
  };
  const practice = {
    kind: "practice",
    source: "practice-only",
    contextBasis: "saved-roadmap-task",
    prompt: "Choose an option.",
    options: ["a", "b", "c", "d"].map((id) => ({ id, label: `Option ${id}` })),
    hint: "Think about forms.",
    ticket: "opaque",
  };
  const feedback = {
    kind: "practice-feedback",
    source: "practice-only",
    outcome: "correct",
    explanation: "That matches the concept.",
    nextStep: "Try another question.",
  };
  const success = (payload: unknown) =>
    tutorResponseSchema.safeParse({ ...envelope, ok: true, payload }).success;

  it("keeps AI explanations separate from bounded practice and feedback", () => {
    for (const payload of [expression, practice, feedback])
      expect(success(payload)).toBe(true);
    expect(success({ ...expression, source: "practice-only" })).toBe(false);
    expect(success({ ...feedback, source: "assessment-verified" })).toBe(false);
    expect(success({ ...expression, example: "x".repeat(1201) })).toBe(false);
    expect(success({ ...practice, options: practice.options.slice(1) })).toBe(false);
    expect(
      success({
        ...practice,
        options: [practice.options[0], ...practice.options.slice(0, 3)],
      }),
    ).toBe(false);
    expect(
      success({
        ...practice,
        options: practice.options.map((option) => ({ ...option, label: "Duplicate" })),
      }),
    ).toBe(false);
    expect(success({ ...practice, rubric: "private" })).toBe(false);
    expect(
      success({
        ...practice,
        options: practice.options.map((option) => ({ ...option, correct: true })),
      }),
    ).toBe(false);
  });

  it("uses safe error text, validates rate-limit intervals, and restricts guidance links", () => {
    const response = {
      ...envelope,
      ok: false,
      error: { ...tutorError("rate-limited"), retryAfterSeconds: 30 },
    };
    expect(tutorResponseSchema.safeParse(response).success).toBe(true);
    expect(
      tutorResponseSchema.safeParse({
        ...response,
        error: { ...response.error, retryAfterSeconds: 86_401 },
      }).success,
    ).toBe(false);
    expect(
      tutorResponseSchema.safeParse({
        ...response,
        error: { ...tutorError("stale-context"), retryAfterSeconds: 30 },
      }).success,
    ).toBe(false);
    expect(
      tutorResponseSchema.safeParse({
        ...response,
        error: { ...response.error, message: "Internal failure" },
      }).success,
    ).toBe(false);
    expect(
      tutorResponseSchema.safeParse({
        ...response,
        guidance: { kind: "create-roadmap", href: "/dashboard/roadmap?preview=first" },
      }).success,
    ).toBe(true);
    expect(
      tutorResponseSchema.safeParse({
        ...response,
        guidance: { kind: "create-roadmap", href: "https://example.test" },
      }).success,
    ).toBe(false);
  });

  it("projects only teaching fields and requires a task reference for roadmap context", () => {
    const fields = {
      skillSlug: "html",
      skillLabel: "HTML",
      objective: "Learn semantic labels.",
    };
    expect(
      tutorTeachingContextSchema.safeParse({ ...fields, basis: "saved-goal-skill" })
        .success,
    ).toBe(true);
    expect(
      tutorTeachingContextSchema.safeParse({
        ...fields,
        basis: "saved-roadmap-task",
        task,
      }).success,
    ).toBe(true);
    expect(
      tutorTeachingContextSchema.safeParse({ ...fields, basis: "saved-roadmap-task" })
        .success,
    ).toBe(false);
    expect(
      tutorTeachingContextSchema.safeParse({
        ...fields,
        basis: "saved-goal-skill",
        studentId: "private",
      }).success,
    ).toBe(false);
  });
});
