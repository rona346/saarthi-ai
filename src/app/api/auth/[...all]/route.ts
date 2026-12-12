import { toNextJsHandler } from "better-auth/next-js";
import { randomUUID } from "node:crypto";
import { getAuth } from "@/server/auth";
import {
  recordAuthDiagnostic,
  withAuthDiagnosticContext,
} from "@/server/auth/diagnostics";
import { handleAuthPost } from "@/server/auth/http";
import { getAuthEnv, getMailEnv } from "@/server/env";

export async function POST(request: Request) {
  const correlationId = randomUUID();
  return withAuthDiagnosticContext(correlationId, async () => {
    const addCorrelationHeader = (response: Response) => {
      const headers = new Headers(response.headers);
      headers.set("X-Saarthi-Auth-Correlation-Id", correlationId);
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers,
      });
    };

    try {
      let origin: string;
      try {
        origin = new URL(getAuthEnv().BETTER_AUTH_URL).origin;
        recordAuthDiagnostic("auth_config_validated", { category: "auth-config" });
      } catch (error) {
        recordAuthDiagnostic("auth_config_validation_failed", {
          category: "auth-config",
          errorCode: error instanceof Error ? error.name : "unknown",
        });
        throw error;
      }
      const response = await handleAuthPost(
        request,
        origin,
        (input) => {
          const handlers = toNextJsHandler(getAuth());
          return input.method === "GET" ? handlers.GET(input) : handlers.POST(input);
        },
        () => {
          try {
            getMailEnv();
            recordAuthDiagnostic("mail_config_validated", { category: "mail-config" });
            return true;
          } catch {
            recordAuthDiagnostic("mail_config_invalid", { category: "mail-config" });
            return false;
          }
        },
      );
      return addCorrelationHeader(response);
    } catch (error) {
      recordAuthDiagnostic("auth_route_exception", {
        category: "route-exception",
        errorCode: error instanceof Error ? error.name : "unknown",
      });
      return addCorrelationHeader(
        Response.json(
          { message: "Authentication is temporarily unavailable." },
          {
            status: 503,
            headers: { "Cache-Control": "no-store" },
          },
        ),
      );
    }
  });
}
