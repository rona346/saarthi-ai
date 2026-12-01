import { describe, expect, it } from "vitest";
import { validateAuthEnv, validateDatabaseEnv } from "./env-validation";

describe("server environment validation", () => {
  it("accepts a PostgreSQL database URL that requires TLS", () => {
    const url = "postgresql://db.example.test/saarthi?sslmode=require";
    expect(validateDatabaseEnv({ DATABASE_URL: url }).DATABASE_URL).toBe(url);
  });

  it("rejects missing or insecure database config without echoing the value", () => {
    expect(() => validateDatabaseEnv({})).toThrow(/configuration: DATABASE_URL$/);
    expect(() =>
      validateDatabaseEnv({ DATABASE_URL: "postgresql://db.example.test/saarthi" }),
    ).toThrow(/configuration: DATABASE_URL$/);
  });

  it("accepts a local HTTP origin and rejects remote HTTP or URL paths", () => {
    const config = { BETTER_AUTH_SECRET: "test-only-value-".repeat(3) };
    expect(
      validateAuthEnv({ ...config, BETTER_AUTH_URL: "http://localhost:3000" }),
    ).toMatchObject({ BETTER_AUTH_URL: "http://localhost:3000" });
    for (const url of [
      "http://saarthi.example.test",
      "https://saarthi.example.test/login",
    ]) {
      expect(() => validateAuthEnv({ ...config, BETTER_AUTH_URL: url })).toThrow(
        /configuration: BETTER_AUTH_URL$/,
      );
    }
  });

  it("reports short auth secrets by name only", () => {
    expect(() =>
      validateAuthEnv({
        BETTER_AUTH_URL: "https://saarthi.example.test",
        BETTER_AUTH_SECRET: "test-only-short",
      }),
    ).toThrow(/configuration: BETTER_AUTH_SECRET$/);
  });
});
