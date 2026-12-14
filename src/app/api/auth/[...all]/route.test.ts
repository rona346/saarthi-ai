import { describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const { getAuth, getAuthEnv, getMailEnv, toNextJsHandler } = vi.hoisted(() => ({
  getAuth: vi.fn(),
  getAuthEnv: vi.fn(),
  getMailEnv: vi.fn(),
  toNextJsHandler: vi.fn(),
}));

vi.mock("better-auth/next-js", () => ({ toNextJsHandler }));
vi.mock("@/server/auth", () => ({ getAuth }));
vi.mock("@/server/env", () => ({ getAuthEnv, getMailEnv }));

const origin = "https://saarthi.example.test";
const request = () =>
  new Request(`${origin}/api/auth/request-password-reset`, {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ email: "student@example.test" }),
  });

describe("auth route diagnostics", () => {
  it("keeps a successful auth response when the diagnostic sink throws", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getMailEnv.mockReturnValue({});
    getAuth.mockReturnValue({});
    toNextJsHandler.mockReturnValue({
      POST: vi.fn(async () => Response.json({ ok: true }, { status: 200 })),
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("diagnostic sink unavailable");
    });
    try {
      const response = await POST(request());
      expect(response.status).toBe(200);
      expect(response.headers.get("X-Saarthi-Auth-Correlation-Id")).toMatch(
        /^[0-9a-f-]{36}$/,
      );
      expect(await response.json()).toEqual({
        message: "If an account matches this address, a reset link will be sent.",
      });
    } finally {
      output.mockRestore();
    }
  });

  it("returns a correlated generic 503 when mail configuration is unavailable", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getMailEnv.mockImplementation(() => {
      throw new Error("mail configuration must not be logged");
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(response.headers.get("X-Saarthi-Auth-Correlation-Id")).toMatch(
        /^[0-9a-f-]{36}$/,
      );
      expect(await response.json()).toEqual({
        message: "Email delivery is temporarily unavailable. Please try again later.",
      });
      const diagnostics = output.mock.calls.flat().join(" ");
      expect(diagnostics).toContain("mail_config_invalid");
      expect(diagnostics).not.toContain("mail configuration must not be logged");
    } finally {
      output.mockRestore();
    }
  });

  it("returns a correlated generic 503 when auth initialization throws", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getMailEnv.mockReturnValue({});
    getAuth.mockImplementation(() => {
      const error = new Error("postgres://user:password@host/db reset-token");
      Object.assign(error, { code: "28P01" });
      throw error;
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(response.headers.get("X-Saarthi-Auth-Correlation-Id")).toMatch(
        /^[0-9a-f-]{36}$/,
      );
      expect(await response.json()).toEqual({
        message: "Authentication is temporarily unavailable.",
      });
      const diagnostic = output.mock.calls.flat().join(" ");
      expect(diagnostic).toContain("auth_route_exception");
      expect(diagnostic).toContain('"errorName":"Error"');
      expect(diagnostic).toContain('"sqlState":"28P01"');
      expect(diagnostic).toContain('"phase":"auth-initialization"');
      expect(diagnostic).not.toContain("database URL");
      expect(diagnostic).not.toContain("reset token");
      expect(diagnostic).not.toContain("postgres://");
      expect(diagnostic).not.toContain("password");
    } finally {
      output.mockRestore();
    }
  });

  it("propagates the correlation ID through a Better Auth 5xx response", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getMailEnv.mockReturnValue({});
    getAuth.mockReturnValue({});
    toNextJsHandler.mockReturnValue({
      POST: vi.fn(async () => new Response(null, { status: 503 })),
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(response.headers.get("X-Saarthi-Auth-Correlation-Id")).toMatch(
        /^[0-9a-f-]{36}$/,
      );
      expect((await response.json()).message).toBe(
        "Authentication is temporarily unavailable.",
      );
      expect(output.mock.calls.flat().join(" ")).toContain("better_auth_5xx");
    } finally {
      output.mockRestore();
    }
  });

  it("classifies handler failures as request handling and redacts unsafe metadata", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getMailEnv.mockReturnValue({});
    getAuth.mockReturnValue({});
    const customError = new Error("private database URL and token");
    Object.assign(customError, { name: "SensitiveError", code: "not-sqlstate" });
    toNextJsHandler.mockReturnValue({
      POST: vi.fn(async () => {
        throw customError;
      }),
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      const diagnostic = output.mock.calls.flat().join(" ");
      expect(diagnostic).toContain('"phase":"request-handling"');
      expect(diagnostic).toContain('"errorName":"UnknownError"');
      expect(diagnostic).not.toContain("private database URL");
      expect(diagnostic).not.toContain("not-sqlstate");
    } finally {
      output.mockRestore();
    }
  });

  it("preserves the generic 503 when the diagnostic sink throws", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getMailEnv.mockReturnValue({});
    getAuth.mockReturnValue({});
    toNextJsHandler.mockReturnValue({
      POST: vi.fn(async () => new Response(null, { status: 503 })),
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("diagnostic sink unavailable");
    });
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(response.headers.get("X-Saarthi-Auth-Correlation-Id")).toMatch(
        /^[0-9a-f-]{36}$/,
      );
      expect(await response.json()).toEqual({
        message: "Authentication is temporarily unavailable.",
      });
    } finally {
      output.mockRestore();
    }
  });

  it("preserves a route-exception 503 when the diagnostic sink throws", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getMailEnv.mockReturnValue({});
    getAuth.mockImplementation(() => {
      throw new Error("route exception details must not be logged");
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("diagnostic sink unavailable");
    });
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(response.headers.get("X-Saarthi-Auth-Correlation-Id")).toMatch(
        /^[0-9a-f-]{36}$/,
      );
      expect(await response.json()).toEqual({
        message: "Authentication is temporarily unavailable.",
      });
    } finally {
      output.mockRestore();
    }
  });

  it("maps a database adapter rejection to the generic correlated 503", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getMailEnv.mockReturnValue({});
    getAuth.mockReturnValue({});
    toNextJsHandler.mockReturnValue({
      POST: vi.fn(async () => {
        throw new Error("database adapter failure with private connection details");
      }),
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(response.headers.get("X-Saarthi-Auth-Correlation-Id")).toMatch(
        /^[0-9a-f-]{36}$/,
      );
      expect(output.mock.calls.flat().join(" ")).not.toContain(
        "private connection details",
      );
    } finally {
      output.mockRestore();
    }
  });

  it("keeps concurrent diagnostic correlation IDs isolated", async () => {
    getAuthEnv.mockReturnValue({ BETTER_AUTH_URL: origin });
    getAuth.mockReturnValue({});
    let calls = 0;
    toNextJsHandler.mockReturnValue({
      POST: vi.fn(async () => {
        const delay = calls++ === 0 ? 20 : 0;
        await new Promise((resolve) => setTimeout(resolve, delay));
        return new Response(null, { status: 503 });
      }),
    });
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const responses = await Promise.all([POST(request()), POST(request())]);
      const correlationIds = responses.map((response) =>
        response.headers.get("X-Saarthi-Auth-Correlation-Id"),
      );
      expect(correlationIds.every((value) => /^[0-9a-f-]{36}$/.test(value ?? ""))).toBe(
        true,
      );
      expect(new Set(correlationIds).size).toBe(2);

      const diagnostics = output.mock.calls.flatMap(([entry]) => {
        try {
          return [
            JSON.parse(String(entry)) as { event?: string; correlationId?: string },
          ];
        } catch {
          return [];
        }
      });
      const loggedFailureIds = diagnostics
        .filter((entry) => entry.event === "better_auth_5xx")
        .map((entry) => entry.correlationId);
      expect(new Set(loggedFailureIds)).toEqual(new Set(correlationIds));
    } finally {
      output.mockRestore();
    }
  });
});
