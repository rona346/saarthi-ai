import { isIP } from "node:net";
import { z } from "zod";

const login = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(128),
});
const signup = login.extend({
  name: z.string().trim().min(1).max(100),
  password: z.string().min(12).max(128),
});
const token = z
  .string()
  .min(1)
  .max(2048)
  .regex(/^[A-Za-z0-9_.-]+$/);
const invalidLink =
  "This link is invalid, expired, or already used. Request a new link.";

const operations = {
  "/api/auth/sign-up/email": {
    schema: signup,
    success: "If registration can proceed, check your inbox for a verification link.",
  },
  "/api/auth/sign-in/email": { schema: login, success: "Success." },
  "/api/auth/sign-out": { schema: z.object({}), success: "Success." },
  "/api/auth/send-verification-email": {
    schema: login.pick({ email: true }),
    success: "If this address can be verified, a new link will be sent.",
  },
  "/api/auth/request-password-reset": {
    schema: login.pick({ email: true }),
    success: "If an account matches this address, a reset link will be sent.",
  },
  "/api/auth/verify-email": {
    schema: z.object({ token }),
    success: "Your email is verified. You can sign in.",
  },
  "/api/auth/reset-password": {
    schema: z.object({ token, newPassword: signup.shape.password }),
    success: "Password updated. Sign in with your new password.",
  },
};

function reply(status: number, message: string, headers = new Headers()) {
  headers.set("Cache-Control", "no-store");
  return Response.json({ message }, { status, headers });
}

function sanitizedAuthHeaders(request: Request) {
  const clientIp = request.headers.get("x-real-ip");
  if (
    !clientIp ||
    clientIp !== clientIp.trim() ||
    clientIp.includes("%") ||
    clientIp.includes(",") ||
    isIP(clientIp) === 0
  ) {
    return null;
  }

  const headers = new Headers(request.headers);
  headers.delete("content-length");
  headers.delete("transfer-encoding");
  headers.delete("x-forwarded-for");
  headers.delete("forwarded");
  headers.set("x-real-ip", clientIp);
  return headers;
}

async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let received = 0;
  let body = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(body + decoder.decode());
      received += value.byteLength;
      if (received > 4096) {
        await reader.cancel();
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function handleAuthPost(
  request: Request,
  origin: string,
  handle: (request: Request) => Promise<Response>,
  mailReady = () => true,
) {
  const path = new URL(request.url).pathname;
  if (!Object.hasOwn(operations, path)) return reply(404, "Not found.");
  const operation = operations[path as keyof typeof operations];
  const isSignup = path === "/api/auth/sign-up/email";
  const isLogin = path === "/api/auth/sign-in/email";
  const isVerify = path === "/api/auth/verify-email";
  const isReset = path === "/api/auth/reset-password";
  const isEmailRequest =
    path === "/api/auth/send-verification-email" ||
    path === "/api/auth/request-password-reset";
  if (request.headers.get("origin") !== origin)
    return reply(403, "Request origin rejected.");
  if (
    request.headers.get("content-type")?.split(";")[0].trim() !== "application/json"
  ) {
    return reply(415, "Expected a JSON request.");
  }

  const parsed = operation.schema.safeParse(await readBody(request));
  if (!parsed.success) {
    return reply(
      400,
      isSignup
        ? "Enter a name, valid email, and password of 12–128 characters."
        : isVerify || isReset
          ? "Check your link and any required fields, then try again."
          : "Check your details and try again.",
    );
  }
  const headers = sanitizedAuthHeaders(request);
  if (!headers) return reply(400, "Check your details and try again.");
  if ((isSignup || isEmailRequest) && !mailReady()) {
    return reply(
      503,
      "Email delivery is temporarily unavailable. Please try again later.",
    );
  }

  const url = new URL(path, origin);
  if (isVerify && "token" in parsed.data && typeof parsed.data.token === "string") {
    url.searchParams.set("token", parsed.data.token);
  }
  const response = await handle(
    new Request(url, {
      method: isVerify ? "GET" : "POST",
      headers,
      body: isVerify
        ? undefined
        : JSON.stringify(isLogin ? { ...parsed.data, rememberMe: false } : parsed.data),
    }),
  );
  const safeHeaders = new Headers();
  if (response.ok) {
    for (const cookie of response.headers.getSetCookie())
      safeHeaders.append("Set-Cookie", cookie);
    return reply(200, operation.success, safeHeaders);
  }

  const retryAfter = response.headers.get("retry-after");
  if (retryAfter) safeHeaders.set("Retry-After", retryAfter);
  if (response.status === 429) {
    const seconds = response.headers.get("x-retry-after");
    if (!retryAfter && seconds && /^\d+$/.test(seconds))
      safeHeaders.set("Retry-After", seconds);
    return reply(429, "Too many attempts. Wait a moment and try again.", safeHeaders);
  }
  if (response.status >= 500)
    return reply(503, "Authentication is temporarily unavailable.", safeHeaders);
  if (isEmailRequest) return reply(200, operation.success, safeHeaders);
  if (isVerify || isReset) return reply(400, invalidLink, safeHeaders);
  const error: unknown = await response.json().catch(() => null);
  if (
    isLogin &&
    error &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "EMAIL_NOT_VERIFIED"
  ) {
    return reply(403, "Verify your email before signing in.", safeHeaders);
  }
  return reply(
    isLogin ? 401 : 400,
    isLogin
      ? "Email or password is incorrect."
      : "Unable to complete this request. Try again.",
    safeHeaders,
  );
}
