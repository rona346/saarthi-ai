import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const token = "temporary-staging-diagnostic-token";
const realIp = "192.0.2.10";
const forwardedFor = "198.51.100.20";
const forwarded = "for=203.0.113.30";

function request(headers: Record<string, string> = {}) {
  return new Request("https://staging.example.test/api/qa/p2-01/client-ip", {
    headers: {
      "x-p2-01-diagnostic-token": token,
      ...headers,
    },
  });
}

function enable() {
  vi.stubEnv("P2_01_DIAGNOSTIC_ENABLED", "true");
  vi.stubEnv("P2_01_DIAGNOSTIC_TOKEN", token);
}

async function body(response: Response) {
  return (await response.json()) as {
    correlationId: string;
    headers: {
      xRealIp: {
        present: boolean;
        classification: string;
        commaPresent: boolean;
        matchesReservedSentinel: boolean;
      };
      xForwardedFor: {
        present: boolean;
        classification: string;
        commaPresent: boolean;
        matchesReservedSentinel: boolean;
      };
      forwarded: {
        present: boolean;
        classification: string;
        commaPresent: boolean;
        matchesReservedSentinel: boolean;
      };
    };
  };
}

describe("temporary P2-01 client-IP diagnostic route", () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("returns 404 when the feature flag is absent", async () => {
    vi.stubEnv("P2_01_DIAGNOSTIC_ENABLED", "true");
    vi.stubEnv("P2_01_DIAGNOSTIC_TOKEN", token);
    delete process.env.P2_01_DIAGNOSTIC_ENABLED;
    expect((await GET(request())).status).toBe(404);
  });

  it("returns 404 when the feature flag is disabled", async () => {
    vi.stubEnv("P2_01_DIAGNOSTIC_ENABLED", "false");
    vi.stubEnv("P2_01_DIAGNOSTIC_TOKEN", token);
    expect((await GET(request())).status).toBe(404);
  });

  it("returns 404 when the capability token is missing", async () => {
    enable();
    const headers = new Headers();
    headers.set("x-real-ip", realIp);
    expect(
      (await GET(new Request("https://staging.example.test", { headers }))).status,
    ).toBe(404);
  });

  it("returns 404 when the capability token is invalid", async () => {
    enable();
    expect(
      (await GET(request({ "x-p2-01-diagnostic-token": "wrong-token" }))).status,
    ).toBe(404);
  });

  it("returns 404 when the configured capability token is malformed", async () => {
    vi.stubEnv("P2_01_DIAGNOSTIC_ENABLED", "true");
    vi.stubEnv("P2_01_DIAGNOSTIC_TOKEN", "");
    expect((await GET(request())).status).toBe(404);
  });

  it("accepts a valid Staging configuration and normal X-Real-IP", async () => {
    enable();
    const response = await GET(request({ "x-real-ip": realIp }));
    const result = await body(response);
    expect(response.status).toBe(200);
    expect(result.correlationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.headers.xRealIp).toEqual({
      present: true,
      classification: "single-valid",
      commaPresent: false,
      matchesReservedSentinel: true,
    });
  });

  it("classifies comma-separated X-Real-IP without exposing its value", async () => {
    enable();
    const response = await GET(request({ "x-real-ip": `${realIp}, 203.0.113.30` }));
    const result = await body(response);
    expect(result.headers.xRealIp).toMatchObject({
      present: true,
      classification: "comma-ambiguous",
      commaPresent: true,
      matchesReservedSentinel: false,
    });
  });

  it("classifies malformed X-Real-IP", async () => {
    enable();
    const result = await body(await GET(request({ "x-real-ip": "not-an-ip" })));
    expect(result.headers.xRealIp).toEqual({
      present: true,
      classification: "malformed",
      commaPresent: false,
      matchesReservedSentinel: false,
    });
  });

  it("classifies missing X-Real-IP", async () => {
    enable();
    const result = await body(await GET(request()));
    expect(result.headers.xRealIp).toEqual({
      present: false,
      classification: "missing",
      commaPresent: false,
      matchesReservedSentinel: false,
    });
  });

  it("reports X-Forwarded-For without X-Real-IP", async () => {
    enable();
    const result = await body(await GET(request({ "x-forwarded-for": forwardedFor })));
    expect(result.headers.xRealIp.classification).toBe("missing");
    expect(result.headers.xForwardedFor).toMatchObject({
      present: true,
      classification: "single-valid",
      commaPresent: false,
      matchesReservedSentinel: true,
    });
  });

  it("reports conflicting X-Real-IP and X-Forwarded-For", async () => {
    enable();
    const result = await body(
      await GET(request({ "x-real-ip": realIp, "x-forwarded-for": forwardedFor })),
    );
    expect(result.headers.xRealIp.matchesReservedSentinel).toBe(true);
    expect(result.headers.xForwardedFor.matchesReservedSentinel).toBe(true);
  });

  it("reports Forwarded presence without exposing raw values", async () => {
    enable();
    const result = await body(await GET(request({ forwarded })));
    expect(result.headers.forwarded).toEqual({
      present: true,
      classification: "single-valid",
      commaPresent: false,
      matchesReservedSentinel: true,
    });
  });

  it("does not expose reserved IP values or log request headers", async () => {
    enable();
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = await GET(
      request({
        "x-real-ip": realIp,
        "x-forwarded-for": forwardedFor,
        forwarded,
      }),
    );
    const serialized = await response.text();
    expect(serialized).not.toContain(realIp);
    expect(serialized).not.toContain(forwardedFor);
    expect(serialized).not.toContain(forwarded);
    expect(output).not.toHaveBeenCalled();
  });

  it("sets Cache-Control no-store", async () => {
    enable();
    expect((await GET(request())).headers.get("Cache-Control")).toBe("no-store");
  });

  it("rejects non-GET methods without diagnostic work", async () => {
    enable();
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const response = POST(request());
    expect(response.status).toBe(405);
    expect(response.headers.get("Allow")).toBe("GET");
    expect(output).not.toHaveBeenCalled();
  });
});
