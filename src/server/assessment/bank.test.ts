import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "@vercel/blob";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  bankFingerprint,
  clearBankCacheForTests,
  frontendDiagnostic,
  getBank,
  getBankAsync,
  publicQuestions,
} from "./bank";
import { syntheticBank } from "./synthetic-bank";

vi.mock("server-only", () => ({}));
vi.mock("@vercel/blob", () => ({ get: vi.fn() }));

const blobGet = vi.mocked(get);

let directory: string;
let path: string;

beforeEach(async () => {
  clearBankCacheForTests();
  blobGet.mockReset();
  directory = await mkdtemp(join(tmpdir(), "saarthi-bank-test-"));
  path = join(directory, "bank.json");
  vi.stubEnv("SAARTHI_FRONTEND_BANK_PATH", path);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(directory, { recursive: true, force: true });
});

it("loads the validated bank without reordering the fingerprint input", async () => {
  const artifact = {
    questions: syntheticBank.questions,
    ...frontendDiagnostic,
    title: syntheticBank.title,
  };
  await writeFile(path, JSON.stringify(artifact));
  const bank = getBank(frontendDiagnostic.id);
  if (!bank) throw new Error("Synthetic bank did not load.");
  expect(bankFingerprint(bank)).toBe(bankFingerprint(artifact));
  expect(getBank("unknown-version")).toBeNull();
  expect(JSON.stringify(publicQuestions(bank))).not.toMatch(
    /"accepted"|"points"|"explanation"|Synthetic choice rubric/,
  );
});

it("fails closed on absent, unreadable, relative and malformed artifact configuration", async () => {
  const errorLog = vi.spyOn(console, "error");
  try {
    expect(getBank(frontendDiagnostic.id)).toBeNull();
    await writeFile(path, "{ invalid json");
    expect(getBank(frontendDiagnostic.id)).toBeNull();
    await writeFile(path, JSON.stringify({ ...syntheticBank, questions: [] }));
    expect(getBank(frontendDiagnostic.id)).toBeNull();
    await writeFile(path, JSON.stringify({ ...syntheticBank, version: 2 }));
    expect(getBank(frontendDiagnostic.id)).toBeNull();
    vi.stubEnv("SAARTHI_FRONTEND_BANK_PATH", "relative-bank.json");
    expect(getBank(frontendDiagnostic.id)).toBeNull();
    vi.stubEnv("SAARTHI_FRONTEND_BANK_PATH", undefined);
    expect(getBank(frontendDiagnostic.id)).toBeNull();
    expect(errorLog).not.toHaveBeenCalled();
  } finally {
    errorLog.mockRestore();
  }
});

function blobStream(body: string) {
  const bytes = new TextEncoder().encode(body);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

it("loads a private Blob artifact and caches immutable versions per pathname", async () => {
  vi.stubEnv("SAARTHI_FRONTEND_BANK_PATH", undefined);
  vi.stubEnv("SAARTHI_FRONTEND_BANK_BLOB_PATH", "assessment-banks/frontend-v1.json");
  blobGet.mockResolvedValue({
    statusCode: 200,
    stream: blobStream(JSON.stringify(syntheticBank)),
    blob: {} as never,
  } as never);

  const first = await getBankAsync(frontendDiagnostic.id);
  const second = await getBankAsync(frontendDiagnostic.id);

  expect(first).toEqual(syntheticBank);
  expect(second).toEqual(syntheticBank);
  expect(blobGet).toHaveBeenCalledTimes(1);
  expect(blobGet).toHaveBeenCalledWith("assessment-banks/frontend-v1.json", {
    access: "private",
  });
});

it.each([
  ["missing", null],
  ["authorization failure", new Error("unauthorized")],
  ["malformed JSON", { body: "{broken" }],
  [
    "schema-invalid JSON",
    { body: JSON.stringify({ ...syntheticBank, questions: [] }) },
  ],
] as const)("fails closed for a Blob %s", async (_label, outcome) => {
  vi.stubEnv("SAARTHI_FRONTEND_BANK_PATH", undefined);
  vi.stubEnv("SAARTHI_FRONTEND_BANK_BLOB_PATH", "assessment-banks/frontend-v1.json");
  if (outcome === null) blobGet.mockResolvedValue(null);
  else if (outcome instanceof Error) blobGet.mockRejectedValue(outcome);
  else
    blobGet.mockResolvedValue({
      statusCode: 200,
      stream: blobStream(outcome.body),
      blob: {} as never,
    } as never);

  await expect(getBankAsync(frontendDiagnostic.id)).resolves.toBeNull();
});

it("does not pass a Blob URL or path to the client-facing projection", async () => {
  vi.stubEnv("SAARTHI_FRONTEND_BANK_PATH", undefined);
  vi.stubEnv("SAARTHI_FRONTEND_BANK_BLOB_PATH", "assessment-banks/frontend-v1.json");
  blobGet.mockResolvedValue({
    statusCode: 200,
    stream: blobStream(JSON.stringify(syntheticBank)),
    blob: {} as never,
  } as never);

  const bank = await getBankAsync(frontendDiagnostic.id);
  expect(publicQuestions(bank!)).not.toContainEqual(
    expect.objectContaining({ url: expect.any(String) }),
  );
});
