import { describe, expect, it } from "vitest";

import { designTokens } from "@/lib/design-tokens";

describe("design tokens", () => {
  it("keeps the Saarthi brand foundation available to future features", () => {
    expect(designTokens.color.emerald[700]).toBe("#047857");
    expect(designTokens.color.navy).toBe("#0f172a");
    expect(designTokens.radius.card).toBe("0.75rem");
  });
});
