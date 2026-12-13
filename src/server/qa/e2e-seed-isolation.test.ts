import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeWithPreservedError,
  createLocalE2ERateLimitIdentity,
  preserveSetupError,
  rateLimitKeyBelongsToRun,
  validateLocalE2ERateLimitIp,
  validateLocalE2EDatabaseUrl,
} from "../../../tests/e2e/support/local-e2e-seed";

describe("local E2E seed isolation helpers", () => {
  afterEach(() => vi.restoreAllMocks());

  it("keeps one run's rate-limit keys separate from another run", () => {
    const runA = "192.0.2.10";
    const runB = "192.0.2.11";
    const rows = [
      `${runA}|/sign-in/email`,
      `${runB}|/sign-in/email`,
      `${runA}0|/sign-in/email`,
    ];

    expect(rows.filter((key) => !rateLimitKeyBelongsToRun(key, runA))).toEqual([
      `${runB}|/sign-in/email`,
      `${runA}0|/sign-in/email`,
    ]);
  });

  it("keeps concurrent run resets delimiter-scoped", async () => {
    const runA = "192.0.2.20";
    const runB = "192.0.2.21";
    let rows = [`${runA}|/a`, `${runB}|/b`];
    const reset = async (ip: string) => {
      await Promise.resolve();
      rows = rows.filter((key) => !rateLimitKeyBelongsToRun(key, ip));
    };

    await Promise.all([reset(runA), reset(runB)]);
    expect(rows).toEqual([]);
  });

  it("accepts only documentation-range host addresses", () => {
    expect(validateLocalE2ERateLimitIp("192.0.2.42")).toBe("192.0.2.42");
    expect(() => validateLocalE2ERateLimitIp("192.0.2.0")).toThrow();
    expect(() => validateLocalE2ERateLimitIp("192.0.2.255")).toThrow();
    expect(() => validateLocalE2ERateLimitIp("192.0.3.42")).toThrow();
  });

  it("allocates distinct identities without accepting an override", () => {
    const first = createLocalE2ERateLimitIdentity();
    const second = createLocalE2ERateLimitIdentity();
    expect(first.ip).not.toBe(second.ip);
    expect(first.serverEnv.E2E_RATE_LIMIT_IP).toBe(first.ip);
    expect(first.browserHeaders["x-real-ip"]).toBe(first.ip);
    expect(second.serverEnv.E2E_RATE_LIMIT_IP).toBe(second.ip);
    expect(second.browserHeaders["x-real-ip"]).toBe(second.ip);
  });

  it("preserves the local database guard contract", () => {
    const valid =
      "postgresql://saarthi_e2e:pw@127.0.0.1:5432/saarthi_e2e_local?sslmode=verify-full";
    expect(validateLocalE2EDatabaseUrl(valid)).toBe(valid);
    expect(() =>
      validateLocalE2EDatabaseUrl(valid.replace("127.0.0.1", "192.0.2.42")),
    ).toThrow();
    expect(() =>
      validateLocalE2EDatabaseUrl(
        valid.replace("sslmode=verify-full", "sslmode=require"),
      ),
    ).toThrow();
  });

  it("shuts down without invoking cleanup when setup fails before commit", async () => {
    const cleanup = vi.fn(async () => undefined);
    const shutdown = vi.fn(async () => undefined);
    const error = new Error("setup failed");

    await expect(preserveSetupError(error, false, cleanup, shutdown)).rejects.toBe(
      error,
    );
    expect(cleanup).not.toHaveBeenCalled();
    expect(shutdown).toHaveBeenCalledOnce();
  });

  it("cleans the exact run after a post-commit setup failure", async () => {
    const cleanup = vi.fn(async () => undefined);
    const shutdown = vi.fn(async () => undefined);
    const error = new Error("post-commit setup failed");

    await expect(preserveSetupError(error, true, cleanup, shutdown)).rejects.toBe(
      error,
    );
    expect(cleanup).toHaveBeenCalledOnce();
    expect(shutdown).toHaveBeenCalledOnce();
  });

  it("preserves the original error when cleanup also fails", async () => {
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = new Error("original setup failure");

    await expect(
      preserveSetupError(
        error,
        true,
        async () => {
          throw new Error("private cleanup detail");
        },
        async () => undefined,
      ),
    ).rejects.toBe(error);
    expect(diagnostic).toHaveBeenCalledWith("Local E2E setup cleanup failed.");
  });

  it("preserves cleanup failure and still attempts shutdown", async () => {
    const diagnostic = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const cleanupError = new Error("cleanup failed");
    const shutdown = vi.fn(async () => {
      throw new Error("shutdown failed");
    });

    await expect(
      closeWithPreservedError(async () => {
        throw cleanupError;
      }, shutdown),
    ).rejects.toBe(cleanupError);
    expect(shutdown).toHaveBeenCalledOnce();
    expect(diagnostic).toHaveBeenCalledWith(
      "Local E2E pool shutdown failed after cleanup failure.",
    );
  });

  it("propagates shutdown failure when cleanup succeeds", async () => {
    const shutdownError = new Error("shutdown failed");
    await expect(
      closeWithPreservedError(
        async () => undefined,
        async () => {
          throw shutdownError;
        },
      ),
    ).rejects.toBe(shutdownError);
  });
});
