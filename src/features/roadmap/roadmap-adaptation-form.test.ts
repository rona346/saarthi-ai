import { createElement, useActionState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AdaptationApplyState } from "./actions";
import { RoadmapAdaptationForm } from "./roadmap-adaptation-form";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useActionState: vi.fn(),
}));

function renderForm(
  state: AdaptationApplyState,
  { pending = false, proposal = true } = {},
) {
  vi.mocked(useActionState).mockReturnValue([state, vi.fn(), pending]);
  return renderToStaticMarkup(
    createElement(RoadmapAdaptationForm, {
      confirmAction: proposal
        ? vi.fn(async () => ({ status: "idle" }) as const)
        : undefined,
    }),
  );
}

describe("roadmap adaptation confirmation", () => {
  it("shows explicit confirmation and a read-only dismissal link", () => {
    const markup = renderForm({ status: "idle" });
    expect(markup).toMatch(/<button[^>]+type="submit"[^>]*>Apply revision/);
    expect(markup).toMatch(
      /href="\/dashboard\/roadmap#roadmap-adaptation"[^>]*>Keep current roadmap/,
    );
    expect(markup).not.toContain("comparisonToken");
    expect(renderForm({ status: "idle" }, { proposal: false })).not.toContain(
      "Apply revision",
    );
  });

  it("disables submission while applying and announces the pending state", () => {
    const markup = renderForm({ status: "idle" }, { pending: true });
    expect(markup).toMatch(/<button[^>]+disabled=""[^>]*>Applying revision/);
    expect(markup).toMatch(/role="status"[^>]*>Saving your reviewed revision/);
    expect(markup).not.toContain("Keep current roadmap");
  });

  it("announces success even after the page refresh removes the proposal", () => {
    const markup = renderForm(
      { status: "saved", role: "Data Analyst", revision: 1 },
      { proposal: false },
    );
    expect(markup).toMatch(
      /role="status"[^>]*>Roadmap updated\. Data Analyst · Revision 1\./,
    );
    expect(markup).not.toContain("Apply revision");
  });

  it("offers a fresh review on conflict and leaves general failures retryable", () => {
    const stale = renderForm({ status: "stale" });
    expect(stale).toMatch(
      /role="alert"[^>]*>Your roadmap, career goal, evidence, or saved progress changed/,
    );
    const reviewForm = stale.match(/<form[^>]*>/)?.[0];
    expect(reviewForm).toContain('method="get"');
    expect(reviewForm).toContain('action="/dashboard/roadmap#roadmap-adaptation"');
    expect(stale).toMatch(/name="review"[^>]*value="updates"/);
    expect(stale).toContain("Review again");
    expect(stale).not.toContain("Apply revision");
    const failed = renderForm({ status: "failed" });
    expect(failed).toMatch(/role="alert"[^>]*>We couldn’t confirm/);
    expect(failed).toMatch(/<button[^>]+type="submit"[^>]*>Apply revision/);
  });
});
