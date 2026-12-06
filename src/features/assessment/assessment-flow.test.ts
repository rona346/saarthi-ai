import { createElement, useActionState, useRef, useState, type FormEvent } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { redirect } from "next/navigation";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AssessmentAttemptPage from "@/app/(student)/assessment/[attemptId]/page";
import AssessmentPage from "@/app/(student)/assessment/page";
import AssessmentResultsPage from "@/app/(student)/assessment/results/[attemptId]/page";
import {
  assessmentHome,
  ownedAssessment,
  saveAssessment,
} from "@/server/assessment/store";
import { requireVerifiedStudent } from "@/server/auth/session";
import { saveDiagnostic } from "./actions";
import { AttemptForm } from "./assessment-forms";
import type { QuestionPrompt } from "./model";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/server/auth/session", () => ({ requireVerifiedStudent: vi.fn() }));
vi.mock("@/server/db/client", () => ({ getDatabase: () => ({}) }));
vi.mock("@/server/assessment/store", () => ({
  assessmentHome: vi.fn(),
  ownedAssessment: vi.fn(),
  saveAssessment: vi.fn(),
  attemptLimit: 3,
}));
vi.mock("react", async (original) => {
  const React = await original<typeof import("react")>();
  return {
    ...React,
    useActionState: vi.fn(React.useActionState),
    useRef: vi.fn(React.useRef),
    useState: vi.fn(React.useState),
  };
});

const id = "538169df-cf42-4aca-8be4-360d7ab7ceb5";
const date = new Date("2026-12-04T00:00:00Z");
const question: QuestionPrompt = {
  id: "fixture-question",
  kind: "practical",
  title: "Fixture question",
  prompt: "Enter a sample.",
  fields: [{ id: "field", label: "Answer", type: "text" }],
};
const form = {
  id,
  questions: [question],
  answers: { [question.id]: { field: "Saved response" } },
};
const home = {
  history: [],
  active: undefined,
  used: 0,
  complete: true,
  onboardingStarted: true,
  skillsSkipped: false,
  eligible: true,
};
const submitted = {
  id,
  version: 1,
  versionId: "frontend-v1",
  attemptNumber: 1,
  startedAt: date,
  submittedAt: date,
  totalPoints: 1,
  maxPoints: 2,
};
const homeRead = vi.mocked(assessmentHome);
const read = vi.mocked(ownedAssessment);
const save = vi.mocked(saveAssessment);
const authenticate = vi.mocked(requireVerifiedStudent);

beforeEach(() => {
  vi.clearAllMocks();
  authenticate.mockResolvedValue({
    id: "synthetic-assessment-owner",
    name: "Synthetic student",
  });
  homeRead.mockResolvedValue(home);
});
afterEach(() => vi.unstubAllGlobals());

async function html(element: ReturnType<typeof createElement>, errors: unknown[] = []) {
  const stream = await renderToReadableStream(element, {
    onError: (error) => {
      errors.push(error);
    },
  });
  return (await new Response(stream).text()).replaceAll("<!-- -->", "");
}

function attempt(results = false, attemptId = id) {
  const props = {
    params: Promise.resolve({ attemptId }),
    searchParams: Promise.resolve({}),
  };
  return results
    ? createElement(AssessmentResultsPage, props)
    : createElement(AssessmentAttemptPage, props);
}

it("offers start with empty history, prioritizes a draft, and retains onboarding and eligibility gating", async () => {
  const page = createElement(AssessmentPage);
  const initial = await html(page);
  expect(initial).toContain("Start diagnostic");
  expect(initial).toContain(
    "Your saved drafts and submitted attempts will appear here.",
  );
  homeRead.mockResolvedValueOnce({
    ...home,
    complete: false,
    eligible: false,
    active: { ...submitted, submittedAt: null, totalPoints: null, maxPoints: null },
  });
  expect(await html(page)).toContain(`href="/assessment/${id}">Resume attempt 1`);
  homeRead.mockResolvedValueOnce({ ...home, complete: false });
  expect(await html(page)).toContain('href="/onboarding">Complete onboarding');
  homeRead.mockResolvedValueOnce({ ...home, eligible: false });
  const ineligible = await html(page);
  expect(ineligible).toContain(
    "New attempts are available to students with the Frontend Developer",
  );
  expect(ineligible).not.toContain("Start diagnostic");
});

it("links exhausted attempts to assessment history when results exist", async () => {
  homeRead.mockResolvedValueOnce({ ...home, used: 3, history: [submitted] });
  const rendered = await html(createElement(AssessmentPage));
  expect(rendered).toMatch(/href="#assessment-history"[^>]*>Review assessment history/);
  expect(rendered).toContain('id="assessment-history" tabindex="-1"');
  expect(rendered).toContain(`href="/assessment/results/${id}"`);
  expect(rendered).not.toContain("Start a retake");
});

it("shows retry on a failed home read and preserves the sign-in redirect", async () => {
  homeRead.mockRejectedValueOnce(new Error("Private read details"));
  const page = createElement(AssessmentPage);
  const unavailable = await html(page);
  expect(unavailable).toMatch(/href="\/assessment"[^>]*>Try again/);
  expect(unavailable).toContain("Back to dashboard");
  expect(unavailable).not.toContain("Private read details");
  const errors: unknown[] = [];
  authenticate.mockImplementationOnce(async () => redirect("/login"));
  expect(await html(page, errors)).not.toContain("Try again");
  expect(errors).toContainEqual(
    expect.objectContaining({ digest: expect.stringContaining(";/login;") }),
  );
});

it.each([false, true])(
  "distinguishes failed reads, missing or foreign attempts and invalid IDs (results: %s)",
  async (results) => {
    read.mockRejectedValueOnce(new Error("Private read details"));
    const unavailable = await html(attempt(results));
    expect(unavailable).toContain("Try again");
    expect(unavailable).toContain("Back to assessments");
    expect(unavailable).not.toContain("Private read details");
    const errors: unknown[] = [];
    read.mockResolvedValueOnce(null);
    expect(await html(attempt(results), errors)).not.toContain("Try again");
    expect(errors).toContainEqual(
      expect.objectContaining({ digest: expect.stringContaining(";404") }),
    );
    expect(read).toHaveBeenLastCalledWith(
      expect.anything(),
      "synthetic-assessment-owner",
      id,
      results ? "results" : "draft",
    );
    read.mockClear();
    await html(attempt(results, "invalid-id"), errors);
    expect(read).not.toHaveBeenCalled();
    expect(errors).toHaveLength(2);
  },
);

it("preserves submitted-attempt and draft-result redirects", async () => {
  const errors: unknown[] = [];
  read.mockResolvedValueOnce({ state: "submitted" });
  await html(attempt(), errors);
  expect(errors).toContainEqual(
    expect.objectContaining({
      digest: expect.stringContaining(`;/assessment/results/${id};`),
    }),
  );
  read.mockResolvedValueOnce({ state: "draft" });
  await html(attempt(true), errors);
  expect(errors).toContainEqual(
    expect.objectContaining({ digest: expect.stringContaining(`;/assessment/${id};`) }),
  );
});

it.each([
  ["draft", "Saving your draft…"],
  ["submit", "Submitting for scoring…"],
] as const)("announces the pending %s operation distinctly", (mode, announcement) => {
  vi.mocked(useState).mockReturnValueOnce([mode, vi.fn()]);
  vi.mocked(useActionState).mockReturnValueOnce([{}, vi.fn(), true]);
  const rendered = renderToStaticMarkup(createElement(AttemptForm, form));
  expect(rendered).toContain(`<p role="status" class="text-sm">${announcement}</p>`);
  expect(rendered.match(/ disabled=""/g)).toHaveLength(2);
});

it.each([question.id, "unknown-question"])(
  "links only to known missing questions (%s)",
  (missingQuestionId) => {
    vi.mocked(useActionState).mockReturnValueOnce([
      { error: "Answer every part.", missingQuestionId },
      vi.fn(),
      false,
    ]);
    const rendered = renderToStaticMarkup(createElement(AttemptForm, form));
    expect(rendered).toContain("Answer every part.");
    expect(rendered.includes(`href="#title-${question.id}"`)).toBe(
      missingQuestionId === question.id,
    );
    expect(rendered).not.toContain("unknown-question");
    expect(rendered).toContain(`id="title-${question.id}" tabindex="-1"`);
    expect(rendered).toContain('value="Saved response"');
  },
);

it("guards repeated activation and preserves draft fallback and explicit submitter mode", async () => {
  const originalFormData = FormData;
  vi.stubGlobal(
    "FormData",
    class extends originalFormData {
      constructor(_form?: unknown, submitter?: { value: string } | null) {
        super();
        this.set("attemptId", id);
        if (submitter) this.set("mode", submitter.value);
      }
    },
  );
  const dispatch = vi.fn();
  const lock = { current: false };
  vi.mocked(useRef).mockReturnValueOnce(lock);
  vi.mocked(useState).mockReturnValueOnce(["draft", vi.fn()]);
  vi.mocked(useActionState).mockReturnValueOnce([{}, dispatch, false]);
  const { onSubmit } = AttemptForm(form).props;
  const event = (submitter: { value: string } | null) =>
    ({
      preventDefault: vi.fn(),
      currentTarget: {},
      nativeEvent: { submitter },
    }) as unknown as FormEvent<HTMLFormElement>;
  onSubmit(event(null));
  onSubmit(event({ value: "submit" }));
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch.mock.calls[0][0].get("mode")).toBe("draft");
  expect(lock.current).toBe(true);
  save.mockResolvedValueOnce({ ok: true, submitted: false });
  const runAction = vi.mocked(useActionState).mock.calls[0][0];
  await runAction({}, dispatch.mock.calls[0][0]);
  expect(lock.current).toBe(false);
  onSubmit(event({ value: "submit" }));
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(dispatch.mock.calls[1][0].get("mode")).toBe("submit");
});

it("forwards safe missing-question metadata and preserves draft and final outcomes", async () => {
  const payload = new FormData();
  payload.set("attemptId", id);
  payload.set("mode", "submit");
  const error =
    "Answer every part of “Fixture question” before submitting. You can save a draft instead.";
  save.mockResolvedValueOnce({
    ok: false,
    error,
    missingQuestionId: question.id,
  });
  expect(await saveDiagnostic({}, payload)).toEqual({
    error,
    missingQuestionId: question.id,
  });
  expect(save).toHaveBeenLastCalledWith(
    expect.anything(),
    "synthetic-assessment-owner",
    id,
    payload,
    true,
  );
  save.mockResolvedValueOnce({ ok: true, submitted: true });
  await expect(saveDiagnostic({}, payload)).rejects.toMatchObject({
    digest: expect.stringContaining(`;/assessment/results/${id};`),
  });
  payload.set("mode", "draft");
  save.mockResolvedValueOnce({ ok: true, submitted: false });
  expect(await saveDiagnostic({}, payload)).toEqual({
    notice: "Draft saved. You can return to this attempt later.",
  });
  expect(save).toHaveBeenLastCalledWith(
    expect.anything(),
    "synthetic-assessment-owner",
    id,
    payload,
    false,
  );
});

it("shows result navigation and sampled evidence without exposing rubric fields", async () => {
  read.mockResolvedValueOnce({
    state: "results",
    id,
    title: "Fixture",
    version: 1,
    attemptNumber: 1,
    evidence: [
      {
        skillSlug: "html",
        skill: "HTML",
        awardedPoints: 1,
        maxPoints: 2,
        questionCount: 1,
      },
    ],
    totalPoints: 1,
    maxPoints: 2,
    submittedAt: date,
    previous: {
      id: "c893ab5b-d495-4fcd-8b36-fbe5bb6bab92",
      attemptNumber: 1,
      totalPoints: 0,
      maxPoints: 2,
    },
    questions: [
      {
        id: question.id,
        title: question.title,
        skillSlug: "html",
        feedback: [{ label: "Answer", answer: "My response", awarded: 1, maximum: 2 }],
      },
    ],
  });
  const rendered = await html(attempt(true));
  for (const href of [
    "/assessment",
    "/dashboard",
    "/dashboard/roadmap",
    "#answer-review",
  ])
    expect(rendered).toContain(`href="${href}"`);
  expect(rendered).toContain('id="answer-review" tabindex="-1"');
  expect(rendered).toContain("submitted responses and the points awarded");
  expect(rendered).toContain("Your answer: My response");
  expect(rendered).toContain("Limited evidence");
  expect(rendered).not.toMatch(/answerKey|rubric|accepted/);
});
