import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { tutorError } from "@/server/tutor/contract";
import {
  explainTutorAction,
  gradeTutorPracticeAction,
  startTutorPracticeAction,
} from "./actions";

const { session, explain, start, grade } = vi.hoisted(() => ({
  session: vi.fn(),
  explain: vi.fn(),
  start: vi.fn(),
  grade: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getVerifiedStudent: session }));
vi.mock("@/server/tutor/offline-explanation", () => ({ explainTutorOffline: explain }));
vi.mock("@/server/tutor/practice", () => ({
  startTutorPractice: start,
  gradeTutorPractice: grade,
}));

const base = { version: 1, requestId: randomUUID() };
const target = { kind: "skill", skillSlug: "html" };
const explanation = {
  ...base,
  operation: "explain",
  target,
  language: "en",
  question: "Why use labels?",
};
const practice = { ...base, operation: "start-practice", target, language: "hinglish" };
const grading = {
  ...base,
  operation: "grade-practice",
  ticket: "opaque.ticket",
  selectedOptionId: "b",
};

beforeEach(() => {
  vi.resetAllMocks();
  session.mockResolvedValue({ id: "synthetic-owner" });
});

describe("Tutor Server Actions", () => {
  it("authenticates all three boundaries before dispatching", async () => {
    session.mockResolvedValue(null);
    expect(await explainTutorAction(explanation)).toMatchObject({
      error: tutorError("unauthenticated"),
    });
    expect(await startTutorPracticeAction(practice)).toMatchObject({
      error: tutorError("unauthenticated"),
    });
    expect(await gradeTutorPracticeAction(grading)).toMatchObject({
      error: tutorError("unauthenticated"),
    });
    expect(session).toHaveBeenCalledTimes(3);
    for (const call of [explain, start, grade]) expect(call).not.toHaveBeenCalled();
  });

  it("rejects wrong operations, corrupted fields and client-authoritative values", async () => {
    for (const result of [
      await explainTutorAction({ ...explanation, model: "client-model" }),
      await explainTutorAction({
        ...explanation,
        target: { ...target, ownerId: "other" },
      }),
      await explainTutorAction({ ...explanation, question: "x".repeat(1201) }),
      await explainTutorAction({ ...explanation, question: "   " }),
      await startTutorPracticeAction(explanation),
      await startTutorPracticeAction({ ...practice, objective: "forged" }),
      await gradeTutorPracticeAction({ ...grading, grade: "correct" }),
      await gradeTutorPracticeAction({ ...grading, selectedOptionId: "z" }),
    ])
      expect(result).toMatchObject({ ok: false, error: tutorError("invalid-input") });
    for (const call of [explain, start, grade]) expect(call).not.toHaveBeenCalled();
  });

  it("dispatches normalized explanation input and passes safe domain errors", async () => {
    const unavailable = {
      ...base,
      ok: false,
      error: tutorError("feature-unavailable"),
    };
    explain.mockResolvedValue(unavailable);
    expect(
      await explainTutorAction({ ...explanation, question: "  Why use labels? " }),
    ).toEqual(unavailable);
    expect(explain).toHaveBeenCalledWith(explanation);
    start.mockResolvedValue({
      ...base,
      ok: false,
      error: tutorError("unsupported-skill"),
    });
    expect(await startTutorPracticeAction(practice)).toMatchObject({
      error: tutorError("unsupported-skill"),
    });
    expect(start).toHaveBeenCalledWith(practice);
    grade.mockResolvedValue({
      ...base,
      ok: false,
      error: tutorError("invalid-practice-ticket"),
    });
    expect(await gradeTutorPracticeAction(grading)).toMatchObject({
      error: tutorError("invalid-practice-ticket"),
    });
    expect(grade).toHaveBeenCalledWith(grading);
  });

  it("returns valid public responses and rejects output containing private or unrelated fields", async () => {
    const payload = {
      kind: "offline-explanation",
      source: "offline",
      contextBasis: "saved-goal-skill",
      explanation: "A label identifies a control.",
      example: "Use a label on a name field.",
      takeaway: "Match for to id.",
    };
    const success = { ...base, ok: true, payload };
    explain.mockResolvedValueOnce(success).mockResolvedValueOnce({
      ...success,
      payload: { ...payload, ownerId: "synthetic-private" },
    });
    expect(await explainTutorAction(explanation)).toEqual(success);
    expect(await explainTutorAction(explanation)).toMatchObject({
      error: tutorError("feature-unavailable"),
    });
    start.mockResolvedValue({
      ...success,
      payload: {
        kind: "practice",
        source: "practice-only",
        contextBasis: "saved-goal-skill",
        prompt: "Pick one.",
        hint: "Think about labels.",
        ticket: "opaque.ticket",
        options: ["a", "b", "c", "d"].map((id) => ({
          id,
          label: id,
          correct: id === "b",
        })),
      },
    });
    expect(await startTutorPracticeAction(practice)).toMatchObject({
      error: tutorError("feature-unavailable"),
    });
    grade.mockResolvedValue(success);
    expect(await gradeTutorPracticeAction(grading)).toMatchObject({
      error: tutorError("feature-unavailable"),
    });
  });

  it("maps thrown dependencies and mismatched response IDs safely", async () => {
    explain
      .mockRejectedValueOnce(new Error("Private provider detail"))
      .mockResolvedValueOnce({
        ...base,
        requestId: randomUUID(),
        ok: false,
        error: tutorError("provider-unavailable"),
      });
    for (let i = 0; i < 2; i++) {
      const result = await explainTutorAction(explanation);
      expect(result).toMatchObject({ error: tutorError("feature-unavailable") });
      expect(JSON.stringify(result)).not.toContain("Private provider detail");
    }
  });
});
