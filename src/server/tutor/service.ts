import "server-only";

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getVerifiedStudent } from "@/server/auth/session";
import { resolveBoundTutorContext } from "./context";
import {
  tutorContractVersion,
  tutorError,
  tutorRequestSchema,
  tutorResponseSchema,
  type TutorGuidance,
  type TutorResponse,
} from "./contract";
import { buildTutorPrompt } from "./prompt";
import {
  createTutorProvider,
  readTutorProviderConfig,
  type TutorProviderDiagnosticSink,
  type TutorTransport,
} from "./provider";
import {
  createTutorAdmissionRepository,
  readTutorAdmissionPolicy,
  type TutorAdmissionRepository,
} from "./admission";

type ErrorCode = Parameters<typeof tutorError>[0];
export type TutorStudentResolver = typeof getVerifiedStudent;
export type TutorContextResolver = typeof resolveBoundTutorContext;
const claimWindowMs = 5 * 60_000;
const maxLocalClaims = 1024;

function failure(
  requestId: string,
  code: ErrorCode,
  guidance?: TutorGuidance,
  retryAfterSeconds?: number,
): TutorResponse {
  return tutorResponseSchema.parse({
    version: tutorContractVersion,
    requestId,
    ok: false,
    error: { ...tutorError(code), ...(retryAfterSeconds && { retryAfterSeconds }) },
    ...(guidance && { guidance }),
  });
}

// Explicit offline transport seam. App code does not supply native fetch until
// shared atomic admission, privacy review, and real-traffic approval are ready.
export function createTutorExplanationService({
  env = process.env,
  transport,
  onDiagnostic,
  admission,
  studentResolver = getVerifiedStudent,
  contextResolver = resolveBoundTutorContext,
}: {
  env?: Record<string, string | undefined>;
  transport?: TutorTransport;
  onDiagnostic?: TutorProviderDiagnosticSink;
  admission?: TutorAdmissionRepository;
  studentResolver?: TutorStudentResolver;
  contextResolver?: TutorContextResolver;
} = {}) {
  const claims = new Map<string, number>();
  let admissionRepository = admission;
  return async function explain(input: unknown): Promise<TutorResponse> {
    const parsed = tutorRequestSchema.safeParse(input);
    if (!parsed.success || parsed.data.operation !== "explain") {
      const id = z
        .uuid()
        .safeParse(
          input && typeof input === "object" && "requestId" in input
            ? input.requestId
            : null,
        );
      return failure(id.success ? id.data : randomUUID(), "invalid-input");
    }
    const { requestId, target, language, question } = parsed.data;
    const student = await studentResolver().catch(() => null);
    if (!student) return failure(requestId, "unauthenticated");
    const config = readTutorProviderConfig(env);
    if (!transport || !config) return failure(requestId, "feature-unavailable");

    const resolved = await contextResolver(target).catch(() => null);
    if (!resolved) return failure(requestId, "context-unavailable");
    if (!resolved.ok) return failure(requestId, resolved.error.code, resolved.guidance);
    if (student.id !== resolved.ownerId) return failure(requestId, "unauthenticated");
    if (
      [question, resolved.context.objective, resolved.context.skillLabel].some(
        (value) => value.includes(student.id),
      )
    )
      return failure(requestId, "invalid-input");
    const prompt = buildTutorPrompt(resolved.context, language, question);
    if (!prompt) return failure(requestId, "invalid-input");

    const policy = readTutorAdmissionPolicy(env);
    if (!policy) return failure(requestId, "feature-unavailable");

    // Bounded duplicate suppression for this service instance only. Keep the
    // claim across failures, since a lost response may still have been charged.
    const now = Date.now();
    for (const [key, expiresAt] of claims) if (expiresAt <= now) claims.delete(key);
    const key = JSON.stringify([student.id, requestId]);
    if (claims.has(key)) return failure(requestId, "duplicate-request");
    if (claims.size >= maxLocalClaims) return failure(requestId, "rate-limited");
    admissionRepository ??= createTutorAdmissionRepository();
    let admissionResult;
    try {
      admissionResult = await admissionRepository.admit(student.id, requestId, policy);
    } catch {
      return failure(requestId, "feature-unavailable");
    }
    if (admissionResult.kind === "duplicate")
      return failure(requestId, "duplicate-request");
    if (admissionResult.kind === "rejected") return failure(requestId, "rate-limited");
    try {
      if (!(await admissionRepository.claimDispatch(student.id, requestId, policy)))
        return failure(requestId, "duplicate-request");
    } catch {
      return failure(requestId, "feature-unavailable");
    }
    claims.set(key, now + claimWindowMs);

    const result = await createTutorProvider(config, transport, onDiagnostic).explain(
      prompt,
    );
    if (!result.ok) {
      try {
        if (
          result.code === "provider-timeout" ||
          (result as typeof result & { uncertain?: boolean }).uncertain
        )
          await admissionRepository.dispatchUnknown(student.id, requestId);
        else
          await admissionRepository.providerFailed(
            student.id,
            requestId,
            result.code === "invalid-input" ? "content-unavailable" : result.code,
          );
      } catch {
        // The dispatch fence remains durable even if terminal bookkeeping fails.
      }
      const retryAfter =
        result.code === "rate-limited" ? result.retryAfterSeconds : undefined;
      return failure(requestId, result.code, resolved.guidance, retryAfter);
    }
    try {
      await admissionRepository.complete(student.id, requestId);
    } catch {
      return failure(requestId, "provider-unavailable", resolved.guidance);
    }
    const response = tutorResponseSchema.safeParse({
      version: tutorContractVersion,
      requestId,
      ok: true,
      payload: {
        kind: "explanation",
        source: "ai-generated",
        contextBasis: resolved.context.basis,
        ...result.explanation,
      },
      ...(resolved.guidance && { guidance: resolved.guidance }),
    });
    return response.success ? response.data : failure(requestId, "content-unavailable");
  };
}

const runtimeTutorOptions: { transport?: TutorTransport } = {};
export function isTutorExplanationAvailable() {
  return Boolean(runtimeTutorOptions.transport && readTutorProviderConfig());
}

export const explainTutor = createTutorExplanationService(runtimeTutorOptions);
