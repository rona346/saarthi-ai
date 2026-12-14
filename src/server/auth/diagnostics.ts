import { AsyncLocalStorage } from "node:async_hooks";

type AuthDiagnosticContext = {
  correlationId: string;
  startedAt: number;
};

export type AuthFailurePhase = "auth-initialization" | "request-handling";

type AuthDiagnosticDetails = {
  category: string;
  status?: number;
  errorCode?: string;
  errorName?: string;
  sqlState?: string;
  phase?: AuthFailurePhase;
};

const storage = new AsyncLocalStorage<AuthDiagnosticContext>();
const safeErrorNames = new Set([
  "Error",
  "EvalError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "TypeError",
  "URIError",
  "DatabaseError",
  "PostgresError",
  "TimeoutError",
]);

export type AuthDiagnosticEvent =
  | "auth_config_validated"
  | "auth_config_validation_failed"
  | "mail_config_validated"
  | "mail_config_invalid"
  | "better_auth_5xx"
  | "auth_route_exception"
  | "smtp_delivery_failed";

export function withAuthDiagnosticContext<T>(correlationId: string, callback: () => T) {
  return storage.run({ correlationId, startedAt: Date.now() }, callback);
}

export function recordAuthDiagnostic(
  event: AuthDiagnosticEvent,
  details: AuthDiagnosticDetails,
) {
  const context = storage.getStore();
  if (!context) return;
  try {
    console.error(
      JSON.stringify({
        event,
        correlationId: context.correlationId,
        durationMs: Math.max(0, Date.now() - context.startedAt),
        ...details,
      }),
    );
  } catch {
    // Diagnostics are best-effort and must never affect auth behavior.
  }
}

function safeErrorName(error: unknown) {
  try {
    const name = error instanceof Error ? error.name : "UnknownError";
    return safeErrorNames.has(name) ? name : "UnknownError";
  } catch {
    return "UnknownError";
  }
}

function safeSqlState(error: unknown) {
  try {
    if (!error || typeof error !== "object") return undefined;
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" && /^[0-9A-Z]{5}$/.test(code) ? code : undefined;
  } catch {
    return undefined;
  }
}

export function recordAuthFailure(
  event: "auth_config_validation_failed" | "auth_route_exception",
  error: unknown,
  phase: AuthFailurePhase,
) {
  const sqlState = safeSqlState(error);
  recordAuthDiagnostic(event, {
    category: sqlState
      ? "postgresql"
      : phase === "auth-initialization"
        ? "initialization"
        : "runtime",
    errorName: safeErrorName(error),
    sqlState,
    phase,
  });
}
