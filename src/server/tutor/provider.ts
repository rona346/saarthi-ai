import "server-only";

import { z } from "zod";
import {
  parseTutorExplanation,
  tutorExplanationJsonSchema,
  type TutorExplanation,
  type TutorPrompt,
} from "./prompt";

const providerName = z.enum(["openrouter", "gemini"]);
const openRouterFreeModels = new Set([
  "openrouter/free",
  "baidu/ernie-5.5-flash-preview:free",
]);
type ProviderName = z.infer<typeof providerName>;
type ProviderSelection = { name: ProviderName; model: string; apiKey: string };
type TutorProviderConfig = ProviderSelection & {
  timeoutMs: number;
  maxInputTokens: number;
  maxOutputTokens: number;
};

type ProviderFailure =
  | {
      ok: false;
      code:
        | "invalid-input"
        | "provider-unavailable"
        | "provider-timeout"
        | "content-unavailable";
      uncertain?: boolean;
    }
  | {
      ok: false;
      code: "rate-limited";
      retryAfterSeconds?: number;
      uncertain?: boolean;
    };
export type TutorProviderResult =
  { ok: true; explanation: TutorExplanation } | ProviderFailure;
export type TutorTransport = typeof fetch;
const rateLimitSource = z.enum([
  "openrouter",
  "openrouter_free_model_limit",
  "upstream",
  "upstream_provider",
]);
const rateLimitType = z.enum([
  "rate_limit",
  "rate_limit_error",
  "rate_limit_exceeded",
  "insufficient_quota",
  "overloaded",
]);
const reportedProvider = z.enum([
  "OpenRouter",
  "Baidu",
  "Baidu Qianfan",
  "OpenAI",
  "Azure",
  "Google",
  "Google AI Studio",
  "Google Vertex",
  "Amazon Bedrock",
  "Meta",
  "Particle AI",
]);
const errorMetadata = z.object({
  error: z.object({
    metadata: z.object({
      limit_source: z.unknown().optional(),
      provider_name: z.unknown().optional(),
      provider_code: z.unknown().optional(),
      error_type: z.unknown().optional(),
    }),
  }),
});

type RateLimitHints = {
  reportedLimitSource?: z.infer<typeof rateLimitSource>;
  reportedProvider?: z.infer<typeof reportedProvider>;
  reportedProviderStatus?: number;
  reportedErrorType?: z.infer<typeof rateLimitType>;
};
type DiagnosticCategory =
  | "rate-limited"
  | "http-error"
  | "request-timeout"
  | "response-timeout"
  | "transport-error"
  | "body-read-error"
  | "oversized-body"
  | "malformed-json"
  | "invalid-provider-payload"
  | "invalid-structured-output";
export type TutorProviderDiagnostic = RateLimitHints & {
  provider: ProviderName;
  model: string;
  status?: number;
  category: DiagnosticCategory;
  retryAfterSeconds?: number;
};
export type TutorProviderDiagnosticSink = (diagnostic: TutorProviderDiagnostic) => void;

type AttemptResult =
  | Extract<TutorProviderResult, { ok: true }>
  | (ProviderFailure & {
      category: DiagnosticCategory;
      hints?: RateLimitHints;
    });

export interface TutorProvider {
  explain(prompt: TutorPrompt): Promise<TutorProviderResult>;
}

type Env = Record<string, string | undefined>;
const positiveInt = (
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number,
) => {
  if (!raw) return fallback;
  return /^\d+$/.test(raw) && Number(raw) >= min && Number(raw) <= max
    ? Number(raw)
    : null;
};

function localSelection(name: ProviderName, env: Env): ProviderSelection | null {
  const apiKey = name === "openrouter" ? env.OPENROUTER_API_KEY : env.GEMINI_API_KEY;
  const model = name === "openrouter" ? env.OPENROUTER_MODEL : env.GEMINI_MODEL;
  if (!apiKey || !/^[\w-]{16,512}$/.test(apiKey) || !model) return null;
  const validModel =
    name === "openrouter"
      ? openRouterFreeModels.has(model) ||
        (/^[a-z0-9][a-z0-9_.-]{0,63}\/[a-z0-9][a-z0-9_.-]{0,119}$/i.test(model) &&
          !/^openrouter\//i.test(model))
      : /^gemini-[a-z0-9][a-z0-9.-]{0,110}$/i.test(model);
  return validModel ? { name, apiKey, model } : null;
}

export function readTutorProviderConfig(
  env: Env = process.env,
): TutorProviderConfig | null {
  if (env.TUTOR_ENABLED !== "true") return null;
  const primary = providerName.safeParse(env.TUTOR_PRIMARY_PROVIDER);
  const secondary = providerName
    .optional()
    .safeParse(env.TUTOR_SECONDARY_PROVIDER || undefined);
  const timeoutMs = positiveInt(env.TUTOR_TIMEOUT_MS, 12_000, 100, 15_000);
  const maxInputTokens = positiveInt(env.TUTOR_MAX_INPUT_TOKENS, 2_000, 256, 8_192);
  const maxOutputTokens = positiveInt(env.TUTOR_MAX_OUTPUT_TOKENS, 450, 64, 1_024);
  if (
    !primary.success ||
    !secondary.success ||
    primary.data === secondary.data ||
    timeoutMs === null ||
    maxInputTokens === null ||
    maxOutputTokens === null
  )
    return null;
  if (
    primary.data === "openrouter" &&
    openRouterFreeModels.has(env.OPENROUTER_MODEL ?? "") &&
    secondary.data
  )
    return null;
  const selected =
    localSelection(primary.data, env) ??
    (secondary.data ? localSelection(secondary.data, env) : null);
  return selected && { ...selected, timeoutMs, maxInputTokens, maxOutputTokens };
}

const maxResponseBytes = 24 * 1024;
const providerUnavailable = { ok: false, code: "provider-unavailable" } as const;
const uncertain = <T extends object>(value: T) => ({ ...value, uncertain: true });
const contentUnavailable = { ok: false, code: "content-unavailable" } as const;

type BodyResult =
  | { kind: "json"; value: unknown }
  | { kind: "body-read-error" | "oversized-body" | "malformed-json" };

async function readJson(response: Response, signal: AbortSignal): Promise<BodyResult> {
  const reader = response.body?.getReader();
  if (!reader) return { kind: "malformed-json" };
  let ended = false;
  let cancelled = false;
  const cancel = () => {
    if (ended || cancelled) return;
    cancelled = true;
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  let bytes = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body = "";
  try {
    for (;;) {
      const chunk = await reader.read();
      if (signal.aborted) return { kind: "body-read-error" };
      if (chunk.done) {
        ended = true;
        try {
          return { kind: "json", value: JSON.parse(body + decoder.decode()) };
        } catch {
          return { kind: "malformed-json" };
        }
      }
      bytes += chunk.value.byteLength;
      if (bytes > maxResponseBytes) return { kind: "oversized-body" };
      try {
        body += decoder.decode(chunk.value, { stream: true });
      } catch {
        return { kind: "malformed-json" };
      }
    }
  } catch {
    return { kind: "body-read-error" };
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

function retryDelay(value: string | null) {
  if (!value) return undefined;
  const date = new Date(value);
  const seconds = /^\d{1,5}$/.test(value)
    ? Number(value)
    : date.toUTCString() === value
      ? Math.ceil((date.getTime() - Date.now()) / 1000)
      : 0;
  return seconds > 0 && seconds <= 86_400 ? seconds : undefined;
}

function rateLimitHints(value: unknown): RateLimitHints | undefined {
  const parsed = errorMetadata.safeParse(value);
  if (!parsed.success) return undefined;
  const meta = parsed.data.error.metadata;
  const source = rateLimitSource.safeParse(meta.limit_source);
  const provider = reportedProvider.safeParse(meta.provider_name);
  const type = rateLimitType.safeParse(meta.error_type);
  const code = meta.provider_code;
  const status =
    typeof code === "string" && /^[45]\d{2}$/.test(code) ? Number(code) : code;
  return {
    ...(source.success && { reportedLimitSource: source.data }),
    ...(provider.success && { reportedProvider: provider.data }),
    ...(type.success && { reportedErrorType: type.data }),
    ...(typeof status === "number" &&
      Number.isInteger(status) &&
      status >= 400 &&
      status <= 599 && { reportedProviderStatus: status }),
  };
}

const routerPayload = z.object({
  error: z.never().optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.literal("stop"),
        message: z.object({
          content: z.string().min(1),
          refusal: z.null().optional(),
          tool_calls: z.array(z.never()).length(0).optional(),
          function_call: z.never().optional(),
        }),
      }),
    )
    .length(1),
});
const geminiPayload = z.object({
  error: z.never().optional(),
  promptFeedback: z
    .object({ blockReason: z.literal("BLOCK_REASON_UNSPECIFIED").optional() })
    .optional(),
  candidates: z
    .array(
      z.object({
        finishReason: z.literal("STOP"),
        content: z.object({
          parts: z
            .array(
              z.object({
                text: z.string(),
                thought: z.boolean().optional(),
                functionCall: z.never().optional(),
                executableCode: z.never().optional(),
                codeExecutionResult: z.never().optional(),
              }),
            )
            .min(1),
        }),
      }),
    )
    .length(1),
});

function openRouter(config: TutorProviderConfig, prompt: TutorPrompt) {
  return {
    url: "https://openrouter.ai/api/v1/chat/completions",
    headers: new Headers({ Authorization: `Bearer ${config.apiKey}` }),
    body: {
      model: config.model,
      messages: [
        { role: "system", content: prompt.instructions },
        { role: "user", content: prompt.studyData },
      ],
      stream: false,
      max_completion_tokens: config.maxOutputTokens,
      provider: {
        allow_fallbacks: false,
        require_parameters: true,
        data_collection: "deny",
      },
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "tutor_explanation",
          strict: true,
          schema: tutorExplanationJsonSchema,
        },
      },
    },
    text(raw: unknown) {
      const parsed = routerPayload.safeParse(raw);
      return parsed.success ? parsed.data.choices[0].message.content : null;
    },
  };
}

function gemini(config: TutorProviderConfig, prompt: TutorPrompt) {
  return {
    url: `https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent`,
    headers: new Headers({ "x-goog-api-key": config.apiKey }),
    body: {
      systemInstruction: { parts: [{ text: prompt.instructions }] },
      contents: [{ role: "user", parts: [{ text: prompt.studyData }] }],
      generationConfig: {
        candidateCount: 1,
        maxOutputTokens: config.maxOutputTokens,
        responseMimeType: "application/json",
        responseJsonSchema: tutorExplanationJsonSchema,
      },
    },
    text(raw: unknown) {
      const parsed = geminiPayload.safeParse(raw);
      return parsed.success
        ? parsed.data.candidates[0].content.parts
            .filter(({ thought }) => !thought)
            .map(({ text }) => text)
            .join("")
        : null;
    },
  };
}

const adapters = { openrouter: openRouter, gemini } satisfies Record<
  ProviderName,
  unknown
>;

export function createTutorProvider(
  config: TutorProviderConfig,
  transport: TutorTransport,
  onDiagnostic?: TutorProviderDiagnosticSink,
): TutorProvider {
  return {
    async explain(prompt) {
      const request = adapters[config.name](config, prompt);
      const body = JSON.stringify(request.body);
      // Conservative preflight estimate: UTF-8 bytes of the entire body, plus
      // margin for provider formatting. Exact limits need a pinned tokenizer.
      if (Buffer.byteLength(body, "utf8") + 256 > config.maxInputTokens)
        return { ok: false, code: "invalid-input" };
      const controller = new AbortController();
      let status: number | undefined;
      let retryAfterSeconds: number | undefined;
      const rateLimited = (hints?: RateLimitHints): AttemptResult => ({
        ok: false,
        code: "rate-limited",
        category: "rate-limited",
        ...(retryAfterSeconds && { retryAfterSeconds }),
        ...(hints && { hints }),
      });
      const timedOut = (): AttemptResult =>
        status === 429
          ? rateLimited()
          : uncertain({
              ok: false as const,
              code: "provider-timeout" as const,
              category: status === undefined ? "request-timeout" : "response-timeout",
            });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const deadline = new Promise<AttemptResult>((resolve) => {
        timer = setTimeout(() => {
          resolve(timedOut());
          controller.abort();
        }, config.timeoutMs);
      });
      const send = async (): Promise<AttemptResult> => {
        try {
          const headers = new Headers(request.headers);
          headers.set("Content-Type", "application/json");
          const response = await transport(request.url, {
            method: "POST",
            headers,
            body,
            signal: controller.signal,
            redirect: "error",
            cache: "no-store",
          });
          if (controller.signal.aborted) {
            void response.body?.cancel().catch(() => undefined);
            return timedOut();
          }
          status = response.status;
          if (status === 429) {
            retryAfterSeconds = retryDelay(response.headers.get("Retry-After"));
            if (!onDiagnostic || config.name !== "openrouter") {
              void response.body?.cancel().catch(() => undefined);
              return rateLimited();
            }
            const errorBody = await readJson(response, controller.signal);
            return rateLimited(
              errorBody.kind === "json" ? rateLimitHints(errorBody.value) : undefined,
            );
          }
          if (!response.ok) {
            void response.body?.cancel().catch(() => undefined);
            return { ...providerUnavailable, category: "http-error" };
          }
          const parsed = await readJson(response, controller.signal);
          if (controller.signal.aborted) return timedOut();
          if (parsed.kind === "body-read-error")
            return { ...uncertain(providerUnavailable), category: parsed.kind };
          if (parsed.kind !== "json")
            return { ...contentUnavailable, category: parsed.kind };
          const text = request.text(parsed.value);
          if (!text)
            return { ...contentUnavailable, category: "invalid-provider-payload" };
          const explanation = parseTutorExplanation(text);
          return explanation
            ? { ok: true, explanation }
            : { ...contentUnavailable, category: "invalid-structured-output" };
        } catch {
          return controller.signal.aborted
            ? timedOut()
            : { ...uncertain(providerUnavailable), category: "transport-error" };
        }
      };
      try {
        const result = await Promise.race([deadline, send()]);
        if (result.ok) return result;
        const { category, hints, ...failure } = result;
        try {
          void Promise.resolve(
            onDiagnostic?.({
              provider: config.name,
              model: config.model,
              ...(status !== undefined && { status }),
              category,
              ...(failure.code === "rate-limited" && failure.retryAfterSeconds
                ? { retryAfterSeconds: failure.retryAfterSeconds }
                : {}),
              ...hints,
            }),
          ).catch(() => undefined);
        } catch {
          // A diagnostic sink must not change the result or trigger another request.
        }
        return failure;
      } finally {
        clearTimeout(timer);
        controller.abort();
      }
    },
  };
}
