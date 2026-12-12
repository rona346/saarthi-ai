import { describe, expect, it, vi } from "vitest";
import { authOptions, withAuthBackgroundTasks } from "./options";

describe("auth advanced option composition", () => {
  it("preserves the configured trusted IP header when background tasks are added", () => {
    const handler = vi.fn();
    const advanced = withAuthBackgroundTasks({ handler });

    expect(advanced.ipAddress).toEqual({
      ipAddressHeaders: ["x-real-ip"],
    });
    expect(advanced.backgroundTasks?.handler).toBe(handler);
  });
});
