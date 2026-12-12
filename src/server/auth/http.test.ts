import { randomBytes } from "node:crypto";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { describe, expect, it, vi } from "vitest";
import { authEmailOptions } from "./email-options";
import { handleAuthPost } from "./http";
import { authOptions } from "./options";

const origin = "https://saarthi.example.test";
const credentials = {
  name: "Synthetic Student",
  email: "student@example.test",
  password: "Test-only deterministic sample",
};

function fixture(mailReady = true) {
  const emails: Array<{ subject: string; to: string; text: string }> = [];
  const data = { user: [], account: [], session: [], verification: [] };
  const auth = betterAuth({
    ...authOptions,
    database: memoryAdapter(data),
    baseURL: origin,
    secret: randomBytes(32).toString("hex"),
    rateLimit: { enabled: false },
    ...authEmailOptions(origin, async (message) => {
      emails.push(message);
    }),
  });
  const post = (path: string, body: object, cookie = "", requestOrigin = origin) =>
    handleAuthPost(
      new Request(origin + "/api/auth/" + path, {
        method: "POST",
        headers: {
          Origin: requestOrigin,
          "Content-Type": "application/json",
          Cookie: cookie,
          "X-Real-IP": "192.0.2.10",
        },
        body: JSON.stringify(body),
      }),
      origin,
      auth.handler,
      () => mailReady,
    );
  function link(kind: "verify" | "reset") {
    const expectedPath = kind === "verify" ? "/verify-email" : "/reset-password";
    const text = emails.findLast((email) => email.text.includes(expectedPath))?.text;
    const url = new URL(text?.split("\n")[2] ?? origin);
    expect(url.pathname).toBe(expectedPath);
    expect(url.search).toBe("");
    return new URLSearchParams(url.hash.slice(1)).get("token")!;
  }
  return {
    auth,
    data,
    post,
    emails,
    link,
    verify: () => post("verify-email", { token: link("verify") }),
  };
}

async function invokeWithHeaders(extraHeaders: HeadersInit) {
  let forwardedRequest: Request | undefined;
  const headers = new Headers(extraHeaders);
  headers.set("Origin", origin);
  headers.set("Content-Type", "application/json");
  const response = await handleAuthPost(
    new Request(`${origin}/api/auth/sign-in/email`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        email: "student@example.test",
        password: "Test-only deterministic sample",
      }),
    }),
    origin,
    async (request) => {
      forwardedRequest = request;
      return Response.json({ ok: true });
    },
  );
  return { response, forwardedRequest };
}

describe("auth HTTP lifecycle", () => {
  it("registers an unverified account without a session and rejects unverified sign-in", async () => {
    const { data, post } = fixture();
    const response = await post("sign-up/email", credentials);
    expect(response.status).toBe(200);
    expect(response.headers.getSetCookie()).toHaveLength(0);
    expect(await response.json()).toEqual({
      message: "If registration can proceed, check your inbox for a verification link.",
    });
    expect(data.user).toHaveLength(1);
    expect(data.user[0]).toMatchObject({ emailVerified: false });
    expect(data.account).toHaveLength(1);
    expect(data.account[0]).toHaveProperty("password");
    expect(data.account[0]).not.toHaveProperty("password", credentials.password);
    expect((await post("sign-in/email", credentials)).status).toBe(403);
    expect(data.session).toHaveLength(0);
  });

  it("verifies a signed link, signs in with a secure cookie, and revokes it on sign-out", async () => {
    const { auth, post, verify } = fixture();
    expect((await post("sign-up/email", credentials)).status).toBe(200);
    expect((await verify()).status).toBe(200);
    const signedIn = await post("sign-in/email", credentials);
    expect(signedIn.status).toBe(200);
    expect(await signedIn.json()).toEqual({ message: "Success." });
    const cookies = signedIn.headers.getSetCookie();
    const tokenCookie = cookies.find((cookie) =>
      cookie.startsWith("__Secure-better-auth.session_token="),
    );
    expect(
      Boolean(
        tokenCookie &&
        /;\s*HttpOnly/i.test(tokenCookie) &&
        /;\s*Secure/i.test(tokenCookie) &&
        /SameSite=Lax/i.test(tokenCookie),
      ),
    ).toBe(true);
    const cookie = cookies.map((value) => value.split(";")[0]).join("; ");
    const getSession = () =>
      auth.api.getSession({
        headers: new Headers({ cookie }),
        query: { disableRefresh: true },
      });
    expect(Boolean((await getSession())?.user.emailVerified)).toBe(true);
    expect((await post("sign-out", {}, cookie)).status).toBe(200);
    expect((await getSession()) === null).toBe(true);
  });

  it("uses the same response for a wrong password and an unknown account", async () => {
    const { post } = fixture();
    await post("sign-up/email", credentials);
    for (const details of [
      { ...credentials, password: "wrong-password" },
      { ...credentials, email: "unknown@example.test" },
    ]) {
      const result = await post("sign-in/email", details);
      expect(result.status).toBe(401);
      expect(await result.json()).toEqual({
        message: "Email or password is incorrect.",
      });
    }
  });

  it("rejects invalid input, cross-origin actions, and unused auth routes", async () => {
    const { post, data } = fixture();
    expect(
      (await post("sign-up/email", { ...credentials, password: "short" })).status,
    ).toBe(400);
    expect(
      (await post("sign-up/email", credentials, "", "https://other.example.test"))
        .status,
    ).toBe(403);
    expect((await post("set-password", credentials)).status).toBe(404);
    expect(data.user).toHaveLength(0);
  });
});

describe("trusted client IP boundary", () => {
  it.each([
    ["IPv4", "192.0.2.10"],
    ["IPv6", "2001:db8::10"],
  ])("forwards a valid %s X-Real-IP to Better Auth", async (_label, clientIp) => {
    const { response, forwardedRequest } = await invokeWithHeaders({
      "X-Real-IP": clientIp,
    });
    expect(response.status).toBe(200);
    expect(forwardedRequest?.headers.get("x-real-ip")).toBe(clientIp);
    expect(forwardedRequest?.headers.get("x-forwarded-for")).toBeNull();
    expect(forwardedRequest?.headers.get("forwarded")).toBeNull();
  });

  it.each([
    ["missing", {}],
    ["empty", { "X-Real-IP": "" }],
    ["malformed", { "X-Real-IP": "not-an-ip" }],
    ["comma-separated", { "X-Real-IP": "192.0.2.10, 192.0.2.11" }],
    ["whitespace-ambiguous", { "X-Real-IP": "192.0.2.10 192.0.2.11" }],
    ["scoped IPv6", { "X-Real-IP": "fe80::1%eth0" }],
  ])("rejects %s client IP before invoking Better Auth", async (_label, headers) => {
    const { response, forwardedRequest } = await invokeWithHeaders(headers);
    expect(response.status).toBe(400);
    expect(forwardedRequest).toBeUndefined();
  });

  it("rejects duplicate X-Real-IP header fields before invoking Better Auth", async () => {
    const headers = new Headers({ "X-Real-IP": "192.0.2.10" });
    headers.append("X-Real-IP", "192.0.2.11");
    const { response, forwardedRequest } = await invokeWithHeaders(headers);
    expect(response.status).toBe(400);
    expect(forwardedRequest).toBeUndefined();
  });

  it("strips forged forwarding headers while preserving the validated client IP", async () => {
    const { response, forwardedRequest } = await invokeWithHeaders({
      "X-Real-IP": "192.0.2.10",
      "X-Forwarded-For": "198.51.100.20",
      Forwarded: "for=198.51.100.20",
    });
    expect(response.status).toBe(200);
    expect(forwardedRequest?.headers.get("x-real-ip")).toBe("192.0.2.10");
    expect(forwardedRequest?.headers.get("x-forwarded-for")).toBeNull();
    expect(forwardedRequest?.headers.get("forwarded")).toBeNull();
  });
});

describe("verification and password recovery email flow", () => {
  it("resends generically and safely handles verification replay without creating a session", async () => {
    const { data, post, emails, verify } = fixture();
    await post("sign-up/email", credentials);
    const known = await post("send-verification-email", { email: credentials.email });
    const unknown = await post("send-verification-email", {
      email: "unknown@example.test",
    });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(await known.json()).toEqual(await unknown.json());
    expect(emails).toHaveLength(2);
    expect(emails.every((mail) => mail.to === credentials.email)).toBe(true);
    expect((await post("verify-email", { token: "invalid-token" })).status).toBe(400);
    for (let i = 0; i < 2; i++) {
      const response = await verify();
      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie()).toHaveLength(0);
    }
    expect(data.session).toHaveLength(0);
    expect(data.user[0]).toMatchObject({ emailVerified: true });
  });

  it("resets a password once, revokes old sessions, and accepts only the new password", async () => {
    const { auth, post, emails, verify, link } = fixture();
    await post("sign-up/email", credentials);
    await verify();
    const signedIn = await post("sign-in/email", credentials);
    expect(signedIn.status).toBe(200);
    const cookie = signedIn.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const known = await post("request-password-reset", { email: credentials.email });
    const unknown = await post("request-password-reset", {
      email: "unknown@example.test",
    });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(await known.json()).toEqual(await unknown.json());
    expect(emails).toHaveLength(2);
    const newPassword = "New test-only synthetic password";
    const body = { token: link("reset"), newPassword };
    expect(
      (await post("reset-password", { ...body, token: "invalid-token" })).status,
    ).toBe(400);
    expect((await post("reset-password", body)).status).toBe(200);
    expect((await post("reset-password", body)).status).toBe(400);
    const session = await auth.api.getSession({
      headers: new Headers({ cookie }),
      query: { disableRefresh: true },
    });
    expect(session === null).toBe(true);
    expect((await post("sign-in/email", credentials)).status).toBe(401);
    expect(
      (await post("sign-in/email", { ...credentials, password: newPassword })).status,
    ).toBe(200);
  });

  it("rejects expired verification and reset links", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { post, link } = fixture();
      const issuedAt = Date.now();
      await post("sign-up/email", credentials);
      await post("request-password-reset", { email: credentials.email });
      const verification = link("verify");
      const reset = link("reset");
      vi.setSystemTime(issuedAt + 61 * 60 * 1000);
      expect((await post("verify-email", { token: verification })).status).toBe(400);
      expect(
        (
          await post("reset-password", {
            token: reset,
            newPassword: "New test-only synthetic password",
          })
        ).status,
      ).toBe(400);
      expect((await post("sign-in/email", credentials)).status).toBe(403);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops email-dependent operations when SMTP configuration is missing", async () => {
    const { post, data, emails } = fixture(false);
    expect((await post("sign-up/email", credentials)).status).toBe(503);
    expect(
      (await post("request-password-reset", { email: credentials.email })).status,
    ).toBe(503);
    expect(
      (await post("send-verification-email", { email: credentials.email })).status,
    ).toBe(503);
    expect(data.user).toHaveLength(0);
    expect(emails).toHaveLength(0);
  });
});
