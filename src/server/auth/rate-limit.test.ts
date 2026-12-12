import { randomBytes } from "node:crypto";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { PGlite } from "@electric-sql/pglite";
import { betterAuth } from "better-auth";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/[...all]/route";
import * as authSchema from "@/server/db/schema/auth";
import { authEmailOptions } from "./email-options";
import { handleAuthPost } from "./http";
import { authOptions } from "./options";

const { getAuth } = vi.hoisted(() => ({ getAuth: vi.fn() }));
vi.mock("@/server/auth", () => ({ getAuth }));
vi.mock("@/server/env", () => ({
  getAuthEnv: () => ({ BETTER_AUTH_URL: "https://saarthi.example.test" }),
  getMailEnv: () => ({}),
}));

const origin = "https://saarthi.example.test";
const credentials = {
  name: "Synthetic Student",
  email: "limiter-student@example.test",
  password: "Synthetic test-only password",
};
const local = new PGlite();
const secret = randomBytes(32).toString("hex");

function replica() {
  const sendMail = vi.fn<Parameters<typeof authEmailOptions>[1]>().mockResolvedValue();
  const db = drizzle({ client: local, schema: authSchema });
  const auth = betterAuth({
    ...authOptions,
    ...authEmailOptions(origin, sendMail),
    baseURL: origin,
    secret,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: authSchema,
      transaction: true,
    }),
  });
  return {
    auth,
    sendMail,
    post: (path: string, body: object, ip: string) =>
      handleAuthPost(request(path, body, ip), origin, auth.handler),
  };
}

function request(path: string, body: object, ip: string) {
  return new Request(`${origin}/api/auth/${path}`, {
    method: "POST",
    headers: {
      Origin: origin,
      "Content-Type": "application/json",
      "X-Real-IP": ip,
    },
    body: JSON.stringify(body),
  });
}

const db = drizzle({ client: local, schema: authSchema });

beforeAll(async () => {
  // Build a disposable fixture from the current table definitions without applying migrations.
  const fixtureDdl = await generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson(authSchema),
  );
  for (const statement of fixtureDdl) await local.exec(statement);
}, 30_000);

afterAll(() => local.close());

describe("shared database auth rate limits", () => {
  beforeEach(async () => {
    await db.delete(authSchema.rateLimit);
  });

  it("shares a single allowance across concurrent requests from independent auth instances", async () => {
    const first = replica();
    const second = replica();
    const ip = "192.0.2.10";
    const responses = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        (index % 2 === 0 ? first : second).post("sign-in/email", credentials, ip),
      ),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([
      401, 401, 401, 429, 429, 429, 429, 429,
    ]);
    for (const response of responses.filter(({ status }) => status === 429)) {
      expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      expect(response.headers.getSetCookie()).toHaveLength(0);
      expect(await response.json()).toEqual({
        message: "Too many attempts. Wait a moment and try again.",
      });
    }
    const buckets = await db
      .select()
      .from(authSchema.rateLimit)
      .where(eq(authSchema.rateLimit.key, `${ip}|/sign-in/email`));
    expect(buckets).toHaveLength(1);
    expect(buckets[0].count).toBe(3);
    expect(first.sendMail).not.toHaveBeenCalled();
    expect(second.sendMail).not.toHaveBeenCalled();
  });

  it("resets an expired bucket under concurrent requests and limits the new window", async () => {
    const first = replica();
    const second = replica();
    const ip = "192.0.2.11";
    const key = `${ip}|/request-password-reset`;
    await db.insert(authSchema.rateLimit).values({
      id: "expired-fixture",
      key,
      count: 3,
      lastRequest: Date.now() - 120_000,
    });

    const responses = await Promise.all(
      Array.from({ length: 6 }, (_, index) =>
        (index % 2 === 0 ? first : second).post(
          "request-password-reset",
          credentials,
          ip,
        ),
      ),
    );
    expect(responses.map(({ status }) => status).sort()).toEqual([
      200, 200, 200, 429, 429, 429,
    ]);
    const buckets = await db
      .select()
      .from(authSchema.rateLimit)
      .where(eq(authSchema.rateLimit.key, key));
    expect(buckets).toHaveLength(1);
    expect(buckets[0]).toMatchObject({ id: "expired-fixture", count: 3 });
    expect(
      Number(
        responses.find(({ status }) => status === 429)?.headers.get("Retry-After"),
      ),
    ).toBeGreaterThan(0);
  });

  it("fails closed through the auth route when the limiter table is unavailable", async () => {
    const { post, auth, sendMail } = replica();
    const ip = "192.0.2.12";
    expect((await post("sign-up/email", credentials, ip)).status).toBe(200);
    const [student] = await db.select().from(authSchema.user);
    await db
      .update(authSchema.user)
      .set({ emailVerified: true })
      .where(eq(authSchema.user.id, student.id));
    expect((await post("sign-in/email", credentials, ip)).status).toBe(200);
    expect((await post("request-password-reset", credentials, ip)).status).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(2);
    const resetLink = new URL(sendMail.mock.calls[1][0].text.split("\n")[2]);
    const token = new URLSearchParams(resetLink.hash.slice(1)).get("token");
    expect(token).toBeTruthy();
    const snapshot = async () => ({
      users: await db.select().from(authSchema.user),
      accounts: await db.select().from(authSchema.account),
      sessions: await db.select().from(authSchema.session),
      verifications: await db.select().from(authSchema.verification),
    });
    const before = await snapshot();
    getAuth.mockReturnValue(auth);

    await local.exec("alter table rate_limit rename to unavailable_rate_limit");
    try {
      for (const [path, body] of [
        ["sign-in/email", credentials],
        ["sign-up/email", { ...credentials, email: "new-student@example.test" }],
        ["send-verification-email", { email: credentials.email }],
        ["request-password-reset", { email: credentials.email }],
        ["reset-password", { token, newPassword: "New synthetic password" }],
      ] as const) {
        const response = await POST(request(path, body, ip));
        expect(response.status, path).toBe(503);
        expect(response.headers.get("Cache-Control")).toBe("no-store");
        expect(response.headers.getSetCookie()).toHaveLength(0);
        expect(await response.json()).toEqual({
          message: "Authentication is temporarily unavailable.",
        });
      }
      expect(await snapshot()).toStrictEqual(before);
      expect(sendMail).toHaveBeenCalledTimes(2);
    } finally {
      await local.exec("alter table unavailable_rate_limit rename to rate_limit");
      getAuth.mockReset();
    }
  });
});
