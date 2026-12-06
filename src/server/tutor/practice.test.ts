import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tutorError, tutorResponseSchema, type TutorResponse } from "./contract";
import { gradeTutorPractice, startTutorPractice } from "./practice";
import { practiceQuestionsFor } from "./practice-questions";

const { authenticate, resolveContext, nonceBytes } = vi.hoisted(() => ({
  authenticate: vi.fn(),
  resolveContext: vi.fn(),
  nonceBytes: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/server/auth/session", () => ({ getVerifiedStudent: authenticate }));
vi.mock("./context", () => ({ resolveBoundTutorContext: resolveContext }));
vi.mock("node:crypto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:crypto")>()),
  randomBytes: nonceBytes,
}));

const key = "a7".repeat(32);
const ownerId = "synthetic-practice-owner";
const target = { kind: "skill", skillSlug: "html" };
const context = {
  basis: "saved-goal-skill",
  skillSlug: "html",
  skillLabel: "HTML",
  objective: "Practice semantic HTML.",
};
const verifiedContext = { ok: true, ownerId, goalSlug: "frontend-developer", context };
const network = vi.fn(() => {
  throw new Error("No external requests in practice tests.");
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", network);
  vi.stubEnv("TUTOR_PRACTICE_SIGNING_SECRET", key);
  vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
  authenticate.mockResolvedValue({ id: ownerId });
  resolveContext.mockResolvedValue(verifiedContext);
  nonceBytes.mockReturnValue(Buffer.alloc(16, 7));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  expect(network).not.toHaveBeenCalled();
});

function start(overrides?: Record<string, unknown>) {
  return startTutorPractice({
    version: 1,
    requestId: randomUUID(),
    operation: "start-practice",
    target,
    language: "en",
    ...overrides,
  });
}

function grade(
  ticket: string,
  selectedOptionId = "a",
  overrides?: Record<string, unknown>,
) {
  return gradeTutorPractice({
    version: 1,
    requestId: randomUUID(),
    operation: "grade-practice",
    ticket,
    selectedOptionId,
    ...overrides,
  });
}

function practice(result: TutorResponse) {
  if (!result.ok || result.payload.kind !== "practice")
    throw new Error("Expected a practice question.");
  return result.payload;
}

function decode(ticket: string) {
  return JSON.parse(Buffer.from(ticket.split(".")[0], "base64url").toString("utf8"));
}

function signature(payload: string, owner = ownerId) {
  return createHmac("sha256", Buffer.from(key, "hex"))
    .update(JSON.stringify(["saarthi-practice-ticket-v1", owner, payload]))
    .digest("base64url");
}

function sign(claims: unknown) {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${signature(body)}`;
}

function correctOption(question: ReturnType<typeof practice>) {
  const { templateId, language } = decode(question.ticket) as {
    templateId: string;
    language: "en" | "hinglish";
  };
  const entry = practiceQuestionsFor("html").find(({ id }) => id === templateId)!;
  return question.options.find(
    ({ label }) => label === entry[language].options[entry.correctIndex],
  )!.id;
}

describe("curated tutor practice", () => {
  it("uses four unique versioned templates with four distinct choices in each language", () => {
    const bank = [...practiceQuestionsFor("html"), ...practiceQuestionsFor("css")];
    expect(bank).toHaveLength(4);
    expect(new Set(bank.map(({ id, version }) => `${id}:${version}`)).size).toBe(4);
    for (const entry of bank) {
      expect(entry.correctIndex).toBeGreaterThanOrEqual(0);
      expect(entry.correctIndex).toBeLessThan(4);
      for (const language of ["en", "hinglish"] as const) {
        expect(new Set(entry[language].options).size).toBe(4);
        expect(entry[language].correct).not.toBe(entry[language].incorrect);
        expect(entry[language].hint).toBeTruthy();
      }
      expect(entry.en.prompt).not.toBe(entry.hinglish.prompt);
    }
    expect(practiceQuestionsFor("javascript")).toEqual([]);
  });

  it("returns unsupported-skill for eligible catalog skills without reviewed coverage", async () => {
    const unsupportedContext = {
      ...verifiedContext,
      context: { ...context, skillSlug: "javascript" },
    };
    resolveContext.mockResolvedValue(unsupportedContext);
    expect(
      await start({ target: { kind: "skill", skillSlug: "javascript" } }),
    ).toMatchObject({
      ok: false,
      error: tutorError("unsupported-skill"),
    });
    expect(nonceBytes).not.toHaveBeenCalled();
  });

  it("returns validated English and Hinglish questions without answer or grading metadata", async () => {
    const english = await start();
    const hinglish = await start({ language: "hinglish" });
    expect(tutorResponseSchema.safeParse(english).success).toBe(true);
    expect(tutorResponseSchema.safeParse(hinglish).success).toBe(true);
    const question = practice(english);
    expect(practice(hinglish).prompt).not.toBe(question.prompt);
    expect(Object.keys(question).sort()).toEqual([
      "contextBasis",
      "hint",
      "kind",
      "options",
      "prompt",
      "source",
      "ticket",
    ]);
    expect(new Set(question.options.map(({ id }) => id)).size).toBe(4);
    expect(new Set(question.options.map(({ label }) => label)).size).toBe(4);
    for (const option of question.options)
      expect(Object.keys(option).sort()).toEqual(["id", "label"]);
    const claims = decode(question.ticket);
    expect(Object.keys(claims).sort()).toEqual([
      "contextTag",
      "expiresAt",
      "language",
      "nonce",
      "registryVersion",
      "target",
      "templateId",
      "templateVersion",
    ]);
    expect(JSON.stringify(claims)).not.toContain(ownerId);
  });

  it("maps a nonce to a bounded, deterministic template and option order", async () => {
    const original = practice(await start());
    expect(practice(await start())).toEqual(original);
    const seenOrders = new Set<string>();
    const seenTemplates = new Set<string>();
    for (let i = 0; i < 16; i++) {
      nonceBytes.mockReturnValue(Buffer.alloc(16, i));
      const selected = practice(await start());
      const claims = decode(selected.ticket);
      seenTemplates.add(claims.templateId);
      seenOrders.add(selected.options.map((option) => option.label).join("|"));
      expect(seenTemplates.size).toBeLessThanOrEqual(2);
      expect(seenOrders.size).toBeLessThanOrEqual(8);
    }
    expect(seenTemplates.size).toBe(2);
    expect(seenOrders.size).toBeGreaterThan(2);
    expect(nonceBytes).toHaveBeenCalledWith(16);
  });

  it("signs a 15-minute owner-bound ticket and deterministically grades in its language", async () => {
    const question = practice(await start({ language: "hinglish" }));
    const [body, tag] = question.ticket.split(".");
    expect(tag).toBe(signature(body));
    expect(decode(question.ticket)).toMatchObject({
      language: "hinglish",
      nonce: "07".repeat(16),
      expiresAt: Date.now() + 900_000,
    });
    const correctId = correctOption(question);
    const id = randomUUID();
    const result = await grade(question.ticket, correctId, { requestId: id });
    expect(result).toMatchObject({
      ok: true,
      payload: {
        kind: "practice-feedback",
        source: "practice-only",
        outcome: "correct",
      },
    });
    expect(await grade(question.ticket, correctId, { requestId: id })).toEqual(result);
    const wrong = question.options.find(({ id }) => id !== correctId)!;
    const incorrect = await grade(question.ticket, wrong.id);
    expect(incorrect).toMatchObject({
      ok: true,
      payload: { source: "practice-only", outcome: "needs-practice" },
    });
    if (!result.ok || result.payload.kind !== "practice-feedback")
      throw new Error("Expected feedback.");
    const entry = practiceQuestionsFor("html").find(
      ({ id }) => id === decode(question.ticket).templateId,
    )!;
    expect(result.payload.explanation).toBe(entry.hinglish.correct);
    expect(Object.keys(result.payload).sort()).toEqual([
      "explanation",
      "kind",
      "nextStep",
      "outcome",
      "source",
    ]);
  });

  it("rejects malformed, tampered, expired and foreign tickets before loading context", async () => {
    const { ticket } = practice(await start());
    const [body, tag] = ticket.split(".");
    const differentBody = Buffer.from(
      JSON.stringify({ ...decode(ticket), language: "hinglish" }),
    ).toString("base64url");
    const malformedClaims = sign({ ...decode(ticket), studentId: "forged" });
    const invalid = { ok: false, error: tutorError("invalid-practice-ticket") };
    resolveContext.mockClear();
    for (const value of [
      "malformed",
      `${body}.${tag[0] === "a" ? "b" : "a"}${tag.slice(1)}`,
      `${differentBody}.${tag}`,
      malformedClaims,
    ]) {
      expect(await grade(value)).toMatchObject(invalid);
    }
    authenticate.mockResolvedValueOnce({ id: "another-student" });
    expect(await grade(ticket)).toMatchObject(invalid);
    vi.mocked(Date.now).mockReturnValue(decode(ticket).expiresAt);
    expect(await grade(ticket)).toMatchObject(invalid);
    expect(resolveContext).not.toHaveBeenCalled();
  });

  it("rejects a wrong skill template and checks current goal, objective and eligibility", async () => {
    const { ticket } = practice(await start());
    const invalid = { ok: false, error: tutorError("invalid-practice-ticket") };
    expect(
      await grade(sign({ ...decode(ticket), templateId: "css-padding" })),
    ).toMatchObject(invalid);
    expect(await grade(sign({ ...decode(ticket), templateVersion: 2 }))).toMatchObject(
      invalid,
    );
    for (const changed of [
      { ...verifiedContext, goalSlug: "another-goal" },
      { ...verifiedContext, context: { ...context, objective: "Updated task." } },
      { ok: false, error: tutorError("stale-context") },
      { ...verifiedContext, context: { ...context, skillSlug: "css" } },
    ]) {
      resolveContext.mockResolvedValueOnce(changed);
      expect(await grade(ticket)).toMatchObject(invalid);
    }
  });

  it("rejects invalid option IDs and client-supplied grades or question data", async () => {
    const { ticket } = practice(await start());
    resolveContext.mockClear();
    for (const response of [
      await grade(ticket, "e"),
      await grade(ticket, "a", { grade: "correct" }),
      await start({ templateVersion: 7 }),
      await start({ prompt: "Override" }),
    ])
      expect(response).toMatchObject({ ok: false, error: tutorError("invalid-input") });
    expect(resolveContext).not.toHaveBeenCalled();
  });

  it.each([undefined, "", "short", "g".repeat(64)])(
    "fails closed with absent or invalid configuration %#",
    async (secret) => {
      const { ticket } = practice(await start());
      vi.stubEnv("TUTOR_PRACTICE_SIGNING_SECRET", secret);
      const unavailable = { ok: false, error: tutorError("feature-unavailable") };
      expect(await start()).toMatchObject(unavailable);
      expect(await grade(ticket)).toMatchObject(unavailable);
    },
  );
});
