import { createElement, useActionState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { CompletionState } from "./actions";
import { TaskCompletionForm } from "./task-completion-form";

vi.mock("./actions", () => ({ completeRoadmapTask: vi.fn() }));
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useActionState: vi.fn(),
}));

function renderForm(state: CompletionState, pending = false) {
  vi.mocked(useActionState).mockReturnValue([state, vi.fn(), pending]);
  return renderToStaticMarkup(
    createElement(TaskCompletionForm, {
      versionId: "synthetic-version",
      taskKey: "synthetic-task",
      objective: "Write a test case",
      completed: false,
    }),
  );
}

describe("roadmap task completion controls", () => {
  it("renders a native labeled submit control and disables it during a pending request", () => {
    expect(renderForm({})).toMatch(
      /<button[^>]+type="submit"[^>]+aria-label="Mark as complete: Write a test case"/,
    );
    const pending = renderForm({}, true);
    expect(pending).toMatch(/<button[^>]+disabled=""/);
    expect(pending).toMatch(/role="status"[^>]*>Saving completion…/);
  });

  it("announces success and exposes a retryable error as an alert", () => {
    const saved = renderForm({ completed: true });
    expect(saved).toMatch(/<button[^>]+disabled=""/);
    expect(saved).toMatch(/role="status"[^>]*>Completion saved\./);
    const failed = renderForm({ error: "Try again." });
    expect(failed).not.toMatch(/<button[^>]+disabled=""/);
    expect(failed).toMatch(/role="alert"[^>]*>Try again\./);
  });
});
