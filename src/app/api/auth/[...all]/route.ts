import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth";
import { handleAuthPost } from "@/server/auth/http";
import { getAuthEnv, getMailEnv } from "@/server/env";

export async function POST(request: Request) {
  try {
    const origin = new URL(getAuthEnv().BETTER_AUTH_URL).origin;
    return await handleAuthPost(
      request,
      origin,
      (input) => {
        const handlers = toNextJsHandler(getAuth());
        return input.method === "GET" ? handlers.GET(input) : handlers.POST(input);
      },
      () => {
        try {
          getMailEnv();
          return true;
        } catch {
          return false;
        }
      },
    );
  } catch {
    return Response.json(
      { message: "Authentication is temporarily unavailable." },
      {
        status: 503,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
