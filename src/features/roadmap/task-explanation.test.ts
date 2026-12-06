import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RoadmapTaskExplanation } from "./task-explanation";

describe("roadmap task explanation", () => {
  it.each([false, true])(
    "renders a labelled, collapsed button (marker: %s)",
    (showMarker) => {
      const markup = renderToStaticMarkup(
        createElement(RoadmapTaskExplanation, {
          roleRationale: "The reason for this task.",
          evidenceReason: "The evidence supporting this task.",
          showMarker,
        }),
      );

      expect(markup).toMatch(/<button[^>]*type="button"[^>]*aria-expanded="false"/);
      expect(markup).toContain("Why this task?</button>");
      expect(markup).toMatch(/<div[^>]*data-state="closed"[^>]*hidden=""/);
      expect(markup.includes('aria-hidden="true"')).toBe(showMarker);
      expect(markup).not.toContain("The evidence supporting this task.");
    },
  );
});
