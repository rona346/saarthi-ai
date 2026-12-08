import { describe, expect, it, vi } from "vitest";
import { buildTutorPrompt } from "./prompt";
import {
  createTutorProvider,
  readTutorProviderConfig,
  type TutorProviderDiagnosticSink,
  type TutorTransport,
} from "./provider";

vi.mock("server-only", () => ({}));

const primary = {
  TUTOR_ENABLED: "true",
  TUTOR_PRIMARY_PROVIDER: "openrouter",
  OPENROUTER_API_KEY: "synthetic-router-fixture",
  OPENROUTER_MODEL: "fixture/tutor-model",
};
const gemini = {
  GEMINI_API_KEY: "synthetic-gemini-fixture",
  GEMINI_MODEL: "gemini-fixture",
};
const freeModels = ["openrouter/free", "baidu/ernie-5.5-flash-preview:free"];
const prompt = buildTutorPrompt(
  {
    basis: "saved-goal-skill",
    skillSlug: "html",
    skillLabel: "HTML",
    objective: "Practice semantic labels.",
  },
  "en",
  "What does a label do?",
)!;
const lesson = {
  explanation: "A label names an input.",
  example: "Use Email as the label.",
  nextStep: "Label a form field.",
};
const routerResponse = (text = JSON.stringify(lesson), finish = "stop") =>
  Response.json({ choices: [{ finish_reason: finish, message: { content: text } }] });
const geminiResponse = (text = JSON.stringify(lesson), finish = "STOP") =>
  Response.json({
    candidates: [{ finishReason: finish, content: { parts: [{ text }] } }],
  });

function factory(
  env: Record<string, string | undefined>,
  transport: TutorTransport,
  onDiagnostic?: TutorProviderDiagnosticSink,
) {
  const config = readTutorProviderConfig(env);
  if (!config) throw new Error("Expected synthetic provider configuration.");
  return createTutorProvider(config, transport, onDiagnostic);
}

describe("tutor provider configuration", () => {
  it("loads each provider independently and applies server bounds", () => {
    expect(readTutorProviderConfig(primary)).toMatchObject({
      name: "openrouter",
      timeoutMs: 12000,
      maxInputTokens: 2000,
      maxOutputTokens: 450,
    });
    expect(
      readTutorProviderConfig({
        ...primary,
        ...gemini,
        TUTOR_PRIMARY_PROVIDER: "gemini",
        TUTOR_TIMEOUT_MS: "4500",
        TUTOR_MAX_OUTPUT_TOKENS: "200",
      }),
    ).toMatchObject({
      name: "gemini",
      timeoutMs: 4500,
      maxOutputTokens: 200,
    });
  });

  it.each(freeModels)("accepts the exact free model ID %s", (model) => {
    expect(
      readTutorProviderConfig({ ...primary, OPENROUTER_MODEL: model }),
    ).toMatchObject({
      name: "openrouter",
      model,
      timeoutMs: 12_000,
      maxOutputTokens: 450,
    });
  });

  it.each([
    { TUTOR_ENABLED: undefined },
    { TUTOR_ENABLED: "false" },
    { TUTOR_PRIMARY_PROVIDER: "openai" },
    { OPENROUTER_API_KEY: undefined },
    { OPENROUTER_API_KEY: "short" },
    { OPENROUTER_MODEL: "openrouter/auto" },
    { OPENROUTER_MODEL: "openrouter/another-router" },
    { OPENROUTER_MODEL: "OpenRouter/free" },
    { OPENROUTER_MODEL: "openrouter/free:free" },
    { OPENROUTER_MODEL: "openrouter/free/extra" },
    { OPENROUTER_MODEL: "openrouter/../free" },
    { OPENROUTER_MODEL: "fixture/tutor-model:free" },
    { OPENROUTER_MODEL: "Baidu/ernie-5.5-flash-preview:free" },
    { OPENROUTER_MODEL: "baidu/ernie-5.5-flash-preview:free:free" },
    { OPENROUTER_MODEL: "baidu/ernie-5.5-flash-preview-20261110:free" },
    { OPENROUTER_MODEL: "fixture/../escape" },
    { TUTOR_TIMEOUT_MS: "99999" },
    { TUTOR_MAX_INPUT_TOKENS: "NaN" },
    { TUTOR_MAX_OUTPUT_TOKENS: "0" },
    { TUTOR_SECONDARY_PROVIDER: "openrouter" },
  ])("fails closed for invalid config %#", (override) => {
    expect(readTutorProviderConfig({ ...primary, ...override })).toBeNull();
  });

  it("selects a secondary only when the primary is locally unusable", () => {
    const env = { ...primary, ...gemini, TUTOR_SECONDARY_PROVIDER: "gemini" };
    expect(readTutorProviderConfig(env)?.name).toBe("openrouter");
    expect(
      readTutorProviderConfig({ ...env, OPENROUTER_API_KEY: undefined })?.name,
    ).toBe("gemini");
    expect(
      readTutorProviderConfig({
        ...env,
        OPENROUTER_API_KEY: undefined,
        GEMINI_MODEL: "gemini-model?override=1",
      }),
    ).toBeNull();
  });
});

describe("offline provider adapters", () => {
  it.each([primary.OPENROUTER_MODEL, ...freeModels])(
    "sends the exact model %s, strict schema and output cap without routing fallback",
    async (model) => {
      const transport = vi.fn<TutorTransport>().mockResolvedValueOnce(routerResponse());
      expect(
        await factory({ ...primary, OPENROUTER_MODEL: model }, transport).explain(
          prompt,
        ),
      ).toEqual({
        ok: true,
        explanation: lesson,
      });
      const [url, init] = transport.mock.calls[0];
      expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
      expect(new Headers(init?.headers).get("authorization")).toBe(
        `Bearer ${primary.OPENROUTER_API_KEY}`,
      );
      expect(init).toMatchObject({
        method: "POST",
        redirect: "error",
        cache: "no-store",
      });
      const body = JSON.parse(String(init?.body));
      expect(body).toMatchObject({
        model,
        stream: false,
        max_completion_tokens: 450,
        provider: {
          allow_fallbacks: false,
          require_parameters: true,
          data_collection: "deny",
        },
        messages: [
          { role: "system", content: prompt.instructions },
          { role: "user", content: prompt.studyData },
        ],
        response_format: {
          type: "json_schema",
          json_schema: { strict: true, schema: { additionalProperties: false } },
        },
      });
      expect(body).not.toHaveProperty("tools");
      expect(String(init?.body)).not.toContain(primary.OPENROUTER_API_KEY);
    },
  );

  it("sends Gemini's key only in its header and ignores thought parts", async () => {
    const transport = vi.fn<TutorTransport>().mockResolvedValueOnce(
      Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                { thought: true, text: "Internal analysis" },
                { text: JSON.stringify(lesson).slice(0, 20) },
                { text: JSON.stringify(lesson).slice(20) },
              ],
            },
          },
        ],
      }),
    );
    expect(
      await factory(
        { ...primary, ...gemini, TUTOR_PRIMARY_PROVIDER: "gemini" },
        transport,
      ).explain(prompt),
    ).toEqual({ ok: true, explanation: lesson });
    const [url, init] = transport.mock.calls[0];
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-fixture:generateContent",
    );
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe(
      gemini.GEMINI_API_KEY,
    );
    const body = JSON.parse(String(init?.body));
    expect(body).toMatchObject({
      systemInstruction: { parts: [{ text: prompt.instructions }] },
      contents: [{ role: "user", parts: [{ text: prompt.studyData }] }],
      generationConfig: {
        candidateCount: 1,
        maxOutputTokens: 450,
        responseMimeType: "application/json",
        responseJsonSchema: { additionalProperties: false },
      },
    });
    expect(body).not.toHaveProperty("tools");
    expect(String(init?.body)).not.toContain(gemini.GEMINI_API_KEY);
  });

  it("rejects oversize input before sending and bounds streamed response bytes", async () => {
    const transport = vi.fn<TutorTransport>();
    const onDiagnostic = vi.fn<TutorProviderDiagnosticSink>();
    const provider = factory(primary, transport, onDiagnostic);
    expect(await provider.explain({ ...prompt, studyData: "क".repeat(800) })).toEqual({
      ok: false,
      code: "invalid-input",
    });
    expect(transport).not.toHaveBeenCalled();
    const cancel = vi.fn();
    transport.mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new Uint8Array(24 * 1024 + 1));
          },
          cancel,
        }),
      ),
    );
    expect(await provider.explain(prompt)).toEqual({
      ok: false,
      code: "content-unavailable",
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(onDiagnostic).toHaveBeenCalledExactlyOnceWith({
      provider: "openrouter",
      model: primary.OPENROUTER_MODEL,
      status: 200,
      category: "oversized-body",
    });
  });

  it("fails safely on quota, billing and upstream errors and bounds the retry hint", async () => {
    const transport = vi
      .fn<TutorTransport>()
      .mockResolvedValueOnce(
        new Response("raw error", { status: 429, headers: { "Retry-After": "20" } }),
      )
      .mockResolvedValueOnce(
        new Response("raw error", { status: 429, headers: { "Retry-After": "99999" } }),
      )
      .mockResolvedValueOnce(new Response("raw billing details", { status: 402 }))
      .mockResolvedValueOnce(new Response("raw upstream failure", { status: 503 }))
      .mockRejectedValueOnce(new Error("raw network diagnostic"));
    const onDiagnostic = vi.fn<TutorProviderDiagnosticSink>();
    const provider = factory(primary, transport, onDiagnostic);
    expect(await provider.explain(prompt)).toEqual({
      ok: false,
      code: "rate-limited",
      retryAfterSeconds: 20,
    });
    expect(await provider.explain(prompt)).toEqual({ ok: false, code: "rate-limited" });
    for (let i = 0; i < 2; i++)
      expect(await provider.explain(prompt)).toEqual({
        ok: false,
        code: "provider-unavailable",
      });
    expect(await provider.explain(prompt)).toEqual({
      ok: false,
      code: "provider-unavailable",
      uncertain: true,
    });
    expect(transport).toHaveBeenCalledTimes(5);
    expect(
      onDiagnostic.mock.calls.map(([event]) => [event.category, event.status]),
    ).toEqual([
      ["rate-limited", 429],
      ["rate-limited", 429],
      ["http-error", 402],
      ["http-error", 503],
      ["transport-error", undefined],
    ]);
    expect(onDiagnostic.mock.calls[1]?.[0]).not.toHaveProperty("retryAfterSeconds");
    expect(JSON.stringify(onDiagnostic.mock.calls)).not.toContain("raw");
  });

  it("keeps only allowlisted 429 diagnostics outside the provider result", async () => {
    const privateText = "synthetic-student@example.test and synthetic-private-prompt";
    const transport = vi.fn<TutorTransport>().mockResolvedValueOnce(
      Response.json(
        {
          error: {
            message: privateText,
            metadata: {
              limit_source: "upstream_provider",
              provider_name: "Baidu Qianfan",
              provider_code: "429",
              error_type: "rate_limit_error",
              model: privateText,
              raw: primary.OPENROUTER_API_KEY,
            },
          },
        },
        { status: 429, headers: { "Retry-After": "21", Authorization: privateText } },
      ),
    );
    const onDiagnostic = vi.fn<TutorProviderDiagnosticSink>();
    expect(await factory(primary, transport, onDiagnostic).explain(prompt)).toEqual({
      ok: false,
      code: "rate-limited",
      retryAfterSeconds: 21,
    });
    expect(onDiagnostic).toHaveBeenCalledExactlyOnceWith({
      provider: "openrouter",
      model: primary.OPENROUTER_MODEL,
      status: 429,
      category: "rate-limited",
      retryAfterSeconds: 21,
      reportedLimitSource: "upstream_provider",
      reportedProvider: "Baidu Qianfan",
      reportedProviderStatus: 429,
      reportedErrorType: "rate_limit_error",
    });
  });

  it("discards unrecognized 429 values even in allowlisted metadata fields", async () => {
    const secret = primary.OPENROUTER_API_KEY;
    const transport = vi.fn<TutorTransport>().mockResolvedValueOnce(
      Response.json(
        {
          error: {
            metadata: {
              limit_source: secret,
              provider_name: "student@example.test",
              provider_code: "429 " + secret,
              error_type: { prompt: "synthetic private prompt" },
            },
          },
        },
        { status: 429 },
      ),
    );
    const onDiagnostic = vi.fn<TutorProviderDiagnosticSink>();
    expect(await factory(primary, transport, onDiagnostic).explain(prompt)).toEqual({
      ok: false,
      code: "rate-limited",
    });
    expect(onDiagnostic).toHaveBeenCalledExactlyOnceWith({
      provider: "openrouter",
      model: primary.OPENROUTER_MODEL,
      status: 429,
      category: "rate-limited",
    });
  });

  it("rejects malformed, refused, truncated and out-of-contract OpenRouter responses", async () => {
    const providerResponses = [
      new Response("bad JSON"),
      routerResponse("{"),
      routerResponse(JSON.stringify(lesson), "length"),
      Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify(lesson), refusal: "refused" },
          },
        ],
      }),
      routerResponse(JSON.stringify({ ...lesson, skillScore: 90 })),
      routerResponse(
        JSON.stringify({ ...lesson, nextStep: "<script>unsafe</script>" }),
      ),
      routerResponse(
        JSON.stringify({ ...lesson, explanation: "This proves you are job-ready." }),
      ),
    ];
    const transport = vi.fn<TutorTransport>();
    const diagnostic = vi.fn<TutorProviderDiagnosticSink>();
    const provider = factory(primary, transport, diagnostic);
    for (const response of providerResponses) {
      transport.mockResolvedValueOnce(response);
      expect(await provider.explain(prompt)).toEqual({
        ok: false,
        code: "content-unavailable",
      });
    }
    expect(transport).toHaveBeenCalledTimes(providerResponses.length);
    expect(diagnostic.mock.calls.map(([event]) => event.category)).toEqual([
      "malformed-json",
      "invalid-structured-output",
      "invalid-provider-payload",
      "invalid-provider-payload",
      "invalid-structured-output",
      "invalid-structured-output",
      "invalid-structured-output",
    ]);
  });

  it("rejects blocked, incomplete and malformed Gemini responses", async () => {
    const transport = vi.fn<TutorTransport>();
    const provider = factory(
      { ...primary, ...gemini, TUTOR_PRIMARY_PROVIDER: "gemini" },
      transport,
    );
    for (const response of [
      Response.json({ promptFeedback: { blockReason: "SAFETY" } }),
      geminiResponse(JSON.stringify(lesson), "MAX_TOKENS"),
      geminiResponse(JSON.stringify({ ...lesson, provenance: "assessment-verified" })),
      Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: { parts: [{ functionCall: { name: "anything" } }] },
          },
        ],
      }),
    ]) {
      transport.mockResolvedValueOnce(response);
      expect(await provider.explain(prompt)).toEqual({
        ok: false,
        code: "content-unavailable",
      });
    }
  });

  it.each([false, true])(
    "applies the deadline through a stalled body (partial: %s)",
    async (partial) => {
      const cancel = vi.fn();
      const body = new ReadableStream({
        start(controller) {
          if (partial) controller.enqueue(new TextEncoder().encode('{"choices":'));
        },
        cancel,
      });
      const transport = vi
        .fn<TutorTransport>()
        .mockResolvedValueOnce(new Response(body));
      const onDiagnostic = vi.fn<TutorProviderDiagnosticSink>();
      const provider = factory(
        { ...primary, TUTOR_TIMEOUT_MS: "100" },
        transport,
        onDiagnostic,
      );
      expect(await provider.explain(prompt)).toEqual({
        ok: false,
        code: "provider-timeout",
        uncertain: true,
      });
      expect(transport.mock.calls[0][1]?.signal?.aborted).toBe(true);
      expect(cancel).toHaveBeenCalledOnce();
      expect(onDiagnostic).toHaveBeenCalledExactlyOnceWith({
        provider: "openrouter",
        model: primary.OPENROUTER_MODEL,
        status: 200,
        category: "response-timeout",
      });
    },
  );

  it("preserves a known rate limit if the optional error body stalls", async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ cancel }), {
      status: 429,
      headers: { "Retry-After": "9" },
    });
    const transport = vi.fn<TutorTransport>().mockResolvedValueOnce(response);
    const onDiagnostic = vi.fn<TutorProviderDiagnosticSink>();
    const provider = factory(
      { ...primary, TUTOR_TIMEOUT_MS: "100" },
      transport,
      onDiagnostic,
    );
    expect(await provider.explain(prompt)).toEqual({
      ok: false,
      code: "rate-limited",
      retryAfterSeconds: 9,
    });
    expect(cancel).toHaveBeenCalledOnce();
    expect(onDiagnostic).toHaveBeenCalledExactlyOnceWith({
      provider: "openrouter",
      model: primary.OPENROUTER_MODEL,
      status: 429,
      category: "rate-limited",
      retryAfterSeconds: 9,
    });
  });

  it("cancels a response that arrives after the request deadline", async () => {
    const late = Promise.withResolvers<Response>();
    const transport = vi.fn<TutorTransport>().mockReturnValueOnce(late.promise);
    const onDiagnostic = vi.fn<TutorProviderDiagnosticSink>();
    const provider = factory(
      { ...primary, TUTOR_TIMEOUT_MS: "100" },
      transport,
      onDiagnostic,
    );
    expect(await provider.explain(prompt)).toEqual({
      ok: false,
      code: "provider-timeout",
      uncertain: true,
    });
    const cancelled = Promise.withResolvers<void>();
    late.resolve(
      new Response(new ReadableStream({ cancel: () => cancelled.resolve() })),
    );
    await cancelled.promise;
    expect(onDiagnostic).toHaveBeenCalledExactlyOnceWith({
      provider: "openrouter",
      model: primary.OPENROUTER_MODEL,
      category: "request-timeout",
    });
    expect(transport).toHaveBeenCalledOnce();
  });

  it("classifies an interrupted body separately from malformed JSON", async () => {
    const interrupted = new ReadableStream({
      start(controller) {
        controller.error(new Error("vendor stack containing private data"));
      },
    });
    const transport = vi
      .fn<TutorTransport>()
      .mockResolvedValueOnce(new Response(interrupted));
    const diagnostic = vi.fn<TutorProviderDiagnosticSink>();
    expect(await factory(primary, transport, diagnostic).explain(prompt)).toEqual({
      ok: false,
      code: "provider-unavailable",
      uncertain: true,
    });
    expect(diagnostic).toHaveBeenCalledExactlyOnceWith({
      provider: "openrouter",
      model: primary.OPENROUTER_MODEL,
      status: 200,
      category: "body-read-error",
    });
  });
});
