import { AsyncLocalStorage } from "node:async_hooks";

type AuthDiagnosticContext = {
  correlationId: string;
  startedAt: number;
};

const storage = new AsyncLocalStorage<AuthDiagnosticContext>();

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
  details: { category: string; status?: number; errorCode?: string },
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
