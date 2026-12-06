import { randomUUID } from "node:crypto";
import { createElement, useActionState, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { redirect } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TutorPage from "@/app/(student)/dashboard/tutor/page";
import TutorLoading from "@/app/(student)/dashboard/tutor/loading";
import { DashboardShell } from "@/features/dashboard/dashboard-shell";
import { tutorError, type TutorResponse } from "@/server/tutor/contract";
import {
  explainTutorAction,
  gradeTutorPracticeAction,
  startTutorPracticeAction,
} from "./actions";
import {
  beginTutorSubmission,
  TutorExplanationForm,
  TutorPracticeForm,
  TutorPracticeQuestion,
} from "./tutor-forms";
import { TutorWorkspace } from "./tutor-workspace";

const { authSession, loadWorkspace, practiceAvailable } = vi.hoisted(() => ({
  authSession: vi.fn(),
  loadWorkspace: vi.fn(),
  practiceAvailable: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ cookie: "synthetic" }),
}));
vi.mock("@/server/auth", () => ({
  getAuth: () => ({ api: { getSession: authSession } }),
}));
vi.mock("@/server/tutor/context", () => ({ loadTutorWorkspace: loadWorkspace }));
vi.mock("@/server/tutor/practice", () => ({
  isTutorPracticeAvailable: practiceAvailable,
}));
vi.mock("./actions", () => ({
  explainTutorAction: vi.fn(),
  startTutorPracticeAction: vi.fn(),
  gradeTutorPracticeAction: vi.fn(),
}));
vi.mock("react", async (importOriginal) => {
  const react = await importOriginal<typeof import("react")>();
  return { ...react, useActionState: vi.fn(), useState: vi.fn(react.useState) };
});

const target = { kind: "skill", skillSlug: "html" } as const;
const savedTask = {
  kind: "roadmap-task",
  versionId: randomUUID(),
  taskKey: "frontend-developer:html:practice",
} as const;
const choice = {
  target,
  context: {
    basis: "saved-goal-skill",
    skillSlug: "html",
    skillLabel: "HTML",
    objective: "Practise labels.",
  },
};
const selection = { target, language: "hinglish" } as const;
const examples = ["HTML label kya hai?"];
const explanationProps = {
  selection,
  examples,
  question: "",
  onQuestionChange: vi.fn(),
};
const practiceQuestion = {
  kind: "practice",
  source: "practice-only",
  contextBasis: "saved-goal-skill",
  ticket: "synthetic.opaque",
  prompt: "Which label fits?",
  hint: "Think about form labels.",
  options: [
    { id: "a", label: "Alpha" },
    { id: "b", label: "Beta" },
    { id: "c", label: "Gamma" },
    { id: "d", label: "Delta" },
  ],
} as const;
const question = { ...practiceQuestion, options: [...practiceQuestion.options] };
const pack = (
  payload: Extract<TutorResponse, { ok: true }>["payload"],
): TutorResponse => ({
  ok: true,
  version: 1,
  requestId: randomUUID(),
  payload,
});
const error = (code: Parameters<typeof tutorError>[0]): TutorResponse => ({
  ok: false,
  version: 1,
  requestId: randomUUID(),
  error: tutorError(code),
});
const explanation = pack({
  kind: "offline-explanation",
  source: "offline",
  contextBasis: "saved-goal-skill",
  explanation: "<b>Use a label.</b>",
  example: "Use Email for an email field.",
  takeaway: "Match for to id.",
});
const feedback = pack({
  kind: "practice-feedback",
  source: "practice-only",
  outcome: "needs-practice",
  explanation: "Match the label to the control.",
  nextStep: "Try another one.",
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(useActionState).mockReturnValue([null, vi.fn(), false]);
  authSession.mockResolvedValue({
    user: { id: "private-synthetic", emailVerified: true, name: "Private Student" },
  });
  practiceAvailable.mockReturnValue(true);
  loadWorkspace.mockResolvedValue({ ok: true, choices: [choice] });
});

describe("protected tutor page", () => {
  it("redirects signed-out and unverified students before reading tutor context", async () => {
    authSession
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ user: { emailVerified: false } });
    for (let i = 0; i < 2; i++) {
      await expect(TutorPage()).rejects.toThrow("NEXT_REDIRECT");
    }
    expect(loadWorkspace).not.toHaveBeenCalled();
    // Match the framework redirect digest, including its destination.
    try {
      redirect("/login");
    } catch (error) {
      authSession.mockResolvedValueOnce(null);
      await expect(TutorPage()).rejects.toMatchObject({
        digest: (error as { digest: string }).digest,
      });
    }
  });

  it("offers eligible skills, current roadmap tasks and both languages with labelled controls", async () => {
    loadWorkspace.mockResolvedValue({
      ok: true,
      choices: [
        {
          target: savedTask,
          context: {
            ...choice.context,
            basis: "saved-roadmap-task",
            task: savedTask,
            objective: "A longer objective for the selected roadmap task.",
          },
        },
        choice,
      ],
    });
    const markup = renderToStaticMarkup(await TutorPage());
    expect(markup).toContain("Saved roadmap");
    expect(markup).toContain('label="Active roadmap tasks"');
    expect(markup).toContain('label="Skills"');
    expect(markup).toContain('for="tutor-topic"');
    expect(markup).toContain('for="tutor-language"');
    expect(markup).toContain('aria-describedby="tutor-topic-objective"');
    expect(markup).toMatch(/<option[^>]*>HTML · Task 1<\/option>/);
    expect(markup).not.toMatch(/<option[^>]*>[^<]*longer objective/);
    expect(markup).toMatch(
      /id="tutor-topic-objective"[^>]*>A longer objective for the selected roadmap task\./,
    );
    expect(markup).toContain("Practice topic: HTML");
    expect(markup).toContain("Hinglish");
    expect(markup).toContain("English");
    expect(markup).toContain("xl:grid-cols-2");
    expect(markup).not.toContain("private-synthetic");
    expect(markup).not.toContain("Private Student");
  });

  it("links to the existing roadmap preview and enables offline questions for a supported topic", async () => {
    loadWorkspace.mockResolvedValue({
      ok: true,
      choices: [choice],
      guidance: { kind: "create-roadmap", href: "/dashboard/roadmap?preview=first" },
    });
    const markup = renderToStaticMarkup(await TutorPage());
    expect(markup).toContain('href="/dashboard/roadmap?preview=first"');
    expect(markup).toContain("Saved career goal");
    expect(markup).toContain("Offline explanation");
    expect(markup).toContain("How do I link a label to an input?");
    const textarea = markup.match(/<textarea[^>]+id="tutor-question"[^>]*>/)?.[0];
    expect(textarea).toBeDefined();
    expect(textarea).not.toContain(' disabled=""');
    const practiceButton = markup.match(/<button[^>]+>Start practice<\/button>/)?.[0];
    expect(practiceButton).toBeDefined();
    expect(practiceButton).not.toContain(' disabled=""');
    expect(markup).toMatch(/<button[^>]* disabled=""[^>]*>Get an explanation/);
  });

  it("links to career-goal selection when no supported goal exists", async () => {
    loadWorkspace.mockResolvedValue({
      ok: false,
      error: tutorError("context-unavailable"),
      guidance: { kind: "choose-career-goal", href: "/onboarding?step=2" },
    });
    const markup = renderToStaticMarkup(await TutorPage());
    expect(markup).toContain('href="/onboarding?step=2"');
    expect(markup).not.toContain("Start practice");
  });

  it("announces loading, read failure, and empty topics without enabling unavailable practice", async () => {
    expect(renderToStaticMarkup(createElement(TutorLoading))).toMatch(
      /role="status"[^>]*>Loading your study topics/,
    );
    loadWorkspace.mockRejectedValueOnce(new Error("private synthetic details"));
    const unavailable = renderToStaticMarkup(await TutorPage());
    expect(unavailable).toContain("Refresh this page to try again.");
    expect(unavailable).not.toContain("private synthetic details");
    loadWorkspace.mockResolvedValueOnce({ ok: true, choices: [] });
    expect(renderToStaticMarkup(await TutorPage())).toContain(
      "No study topics are available",
    );
    practiceAvailable.mockReturnValueOnce(false);
    expect(renderToStaticMarkup(await TutorPage())).toMatch(
      /<button[^>]*disabled=""[^>]*>Start practice/,
    );
  });

  it("adds Tutor only to the student navigation", () => {
    const child = createElement("p", null, "Synthetic dashboard");
    expect(renderToStaticMarkup(DashboardShell({ children: child }))).toContain(
      'href="/dashboard/tutor"',
    );
    expect(
      renderToStaticMarkup(DashboardShell({ demo: true, children: child })),
    ).not.toContain('href="/dashboard/tutor"');
  });
});

describe("tutor forms", () => {
  it("keeps practice mounted on language changes and retains the workspace draft across selectors", () => {
    const choices: Parameters<typeof TutorWorkspace>[0]["choices"] = [
      {
        target,
        context: { ...choice.context, basis: "saved-goal-skill" },
        offlineExamples: { en: ["Example"], hinglish: examples },
        practiceSupported: true,
      },
      {
        target: { kind: "skill", skillSlug: "css" },
        context: {
          basis: "saved-goal-skill",
          skillSlug: "css",
          skillLabel: "CSS",
          objective: "Practise spacing.",
        },
        offlineExamples: { en: ["CSS example"], hinglish: ["CSS Hinglish example"] },
        practiceSupported: true,
      },
    ];
    const draft = "My unsent question";
    function forms(index: number, language: "en" | "hinglish") {
      vi.mocked(useState)
        .mockReturnValueOnce([index, vi.fn()])
        .mockReturnValueOnce([language, vi.fn()])
        .mockReturnValueOnce([draft, vi.fn()]);
      return TutorWorkspace({ choices, practiceAvailable: true }).props.children[1]
        .props.children;
    }
    const [englishExplanation, englishPractice] = forms(0, "en");
    const [hinglishExplanation, hinglishPractice] = forms(0, "hinglish");
    const [cssExplanation, cssPractice] = forms(1, "hinglish");
    expect(englishPractice.type).toBe(TutorPracticeForm);
    expect(hinglishPractice.key).toBe(englishPractice.key);
    expect(hinglishPractice.props.selection.language).toBe("hinglish");
    expect(hinglishExplanation.key).not.toBe(englishExplanation.key);
    expect(cssPractice.key).not.toBe(hinglishPractice.key);
    for (const explanation of [englishExplanation, hinglishExplanation, cssExplanation])
      expect(explanation.props.question).toBe(draft);
    const html = renderToStaticMarkup(hinglishExplanation);
    expect(html).toContain(draft);
    vi.mocked(useActionState)
      .mockReturnValueOnce([pack(question), vi.fn(), false])
      .mockReturnValueOnce([feedback, vi.fn(), false]);
    const retainedPractice = renderToStaticMarkup(hinglishPractice);
    expect(retainedPractice).toContain("Needs practice");
    expect(retainedPractice).toContain("Which label fits?");
    expect(retainedPractice).not.toContain(question.ticket);
  });

  it("submits normalized browser inputs through Server Actions and renders explanation as text", async () => {
    vi.mocked(useActionState).mockReturnValue([explanation, vi.fn(), false]);
    vi.mocked(explainTutorAction).mockResolvedValue(explanation);
    const markup = renderToStaticMarkup(
      createElement(TutorExplanationForm, explanationProps),
    );
    expect(markup).toContain('for="tutor-question"');
    expect(markup).toContain('maxLength="1200"');
    expect(markup).toContain('aria-label="Offline explanation result"');
    expect(markup).toContain("Explanation ready.");
    expect(markup).toContain("Leave out personal details and passwords.");
    expect(markup).not.toContain("AI-generated");
    expect(markup).toContain("Example");
    expect(markup).toContain("Key takeaway");
    expect(markup).toContain("&lt;b&gt;Use a label.&lt;/b&gt;");
    expect(markup).not.toContain("<b>Use a label.</b>");
    const form = new FormData();
    form.set("question", "Why use a label?");
    await vi.mocked(useActionState).mock.calls[0][0](null, form);
    expect(explainTutorAction).toHaveBeenCalledWith({
      version: 1,
      requestId: expect.any(String),
      operation: "explain",
      ...selection,
      question: "Why use a label?",
    });
  });

  it("announces pending offline requests and disables their inputs", () => {
    vi.mocked(useActionState).mockReturnValue([null, vi.fn(), true]);
    const markup = renderToStaticMarkup(
      createElement(TutorExplanationForm, explanationProps),
    );
    expect(markup).toMatch(/<textarea[^>]*disabled=""/);
    expect(markup).toMatch(/<button[^>]*disabled=""[^>]*>Getting an explanation/);
    expect(markup).toMatch(
      /role="status"[^>]*>The tutor is preparing your explanation/,
    );
  });

  it("renders unsupported questions and safe errors without an explanation", () => {
    for (const code of [
      "unsupported-question",
      "feature-unavailable",
      "rate-limited",
    ] as const) {
      vi.mocked(useActionState).mockReturnValue([error(code), vi.fn(), false]);
      const markup = renderToStaticMarkup(
        createElement(TutorExplanationForm, explanationProps),
      );
      expect(markup).toContain('role="alert"');
      expect(markup).toContain(tutorError(code).message);
      expect(markup).not.toContain('aria-label="Offline explanation result"');
    }
  });

  it("starts one four-choice question with an optional native hint and grades only an option and ticket", async () => {
    vi.mocked(useActionState)
      .mockReturnValueOnce([pack(question), vi.fn(), false])
      .mockReturnValueOnce([null, vi.fn(), false]);
    vi.mocked(startTutorPracticeAction).mockResolvedValue(pack(question));
    vi.mocked(gradeTutorPracticeAction).mockResolvedValue(feedback);
    const markup = renderToStaticMarkup(
      createElement(TutorPracticeForm, {
        selection,
        topicLabel: "HTML",
        available: true,
        supported: true,
      }),
    );
    expect(markup.match(/type="radio"/g)).toHaveLength(4);
    for (const { label } of question.options) expect(markup).toContain(label);
    expect(markup).toContain("<fieldset");
    expect(markup).toContain("<legend");
    expect(markup).toMatch(/<details(?![^>]* open)/);
    expect(markup).toContain("<summary");
    expect(markup).toContain("Show hint");
    expect(markup).toContain("Think about form labels.");
    expect(markup).toContain("Practice only");
    expect(markup).not.toContain(question.ticket);
    const calls = vi.mocked(useActionState).mock.calls;
    await calls[0][0](null, new FormData());
    const form = new FormData();
    form.set("selectedOptionId", "a");
    await calls[1][0](null, form);
    expect(startTutorPracticeAction).toHaveBeenCalledWith({
      version: 1,
      requestId: expect.any(String),
      operation: "start-practice",
      ...selection,
    });
    expect(gradeTutorPracticeAction).toHaveBeenCalledWith({
      version: 1,
      requestId: expect.any(String),
      operation: "grade-practice",
      selectedOptionId: "a",
      ticket: question.ticket,
    });
  });

  it("reports practice feedback, expired questions and pending grading accessibly", () => {
    vi.mocked(useActionState)
      .mockReturnValueOnce([feedback, vi.fn(), false])
      .mockReturnValueOnce([error("invalid-practice-ticket"), vi.fn(), false])
      .mockReturnValueOnce([null, vi.fn(), true]);
    const render = () =>
      renderToStaticMarkup(createElement(TutorPracticeQuestion, { question }));
    const completed = render();
    expect(completed).toContain("Needs practice");
    expect(completed).toContain("Try another one.");
    expect(completed).not.toContain("Check answer");
    expect(render()).toContain(
      "This practice question is unavailable. Start a new one.",
    );
    const pending = render();
    expect(pending).toMatch(/<button[^>]+disabled=""[^>]*>Checking your answer/);
    expect(pending).toMatch(/role="status"[^>]*>Checking your practice answer/);
  });

  it("suppresses pending and same-tick duplicate submissions", () => {
    const lock = { current: false };
    expect(beginTutorSubmission(true, lock)).toBe(false);
    expect(beginTutorSubmission(false, lock)).toBe(true);
    expect(beginTutorSubmission(false, lock)).toBe(false);
    lock.current = false;
    expect(beginTutorSubmission(false, lock)).toBe(true);
  });
});
