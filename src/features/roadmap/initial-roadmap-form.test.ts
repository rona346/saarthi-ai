import { createElement, useActionState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { InitialRoadmapSaveState } from "./actions";
import { InitialRoadmapForm } from "./initial-roadmap-form";

vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  useActionState: vi.fn(),
}));

function renderForm(status: InitialRoadmapSaveState["status"], pending = false) {
  vi.mocked(useActionState).mockReturnValue([{ status }, vi.fn(), pending]);
  return renderToStaticMarkup(
    createElement(InitialRoadmapForm, {
      confirmAction: async () => ({ status: "idle" }) as const,
    }),
  );
}

describe("first roadmap confirmation", () => {
  it("only offers an explicit save and disables it during a pending submission", () => {
    expect(renderForm("idle")).toMatch(
      /<button[^>]+type="submit"[^>]*>Save my roadmap/,
    );
    const pending = renderForm("idle", true);
    expect(pending).toMatch(/<button[^>]+disabled=""[^>]*>Saving roadmap/);
    expect(pending).toMatch(/role="status"[^>]*>Saving the preview you reviewed/);
  });

  it("requires a fresh review for stale previews and keeps other failures retryable", () => {
    const stale = renderForm("stale");
    expect(stale).toContain('method="get"');
    expect(stale).toMatch(/name="preview"[^>]*value="first"/);
    expect(stale).toContain("Review a fresh preview");
    expect(stale).not.toContain("Save my roadmap");
    expect(renderForm("already-saved")).toContain("Open saved roadmap");
    const failed = renderForm("failed");
    expect(failed).toMatch(/role="alert"[^>]*>We couldn’t confirm the save/);
    expect(failed).toContain("Save my roadmap");
  });
});
