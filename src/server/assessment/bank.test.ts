import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bankFingerprint, frontendDiagnostic, getBank, publicQuestions } from "./bank";
import { syntheticBank } from "./synthetic-bank";

vi.mock("server-only", () => ({}));

let directory: string;
let path: string;

beforeEach(async () => {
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
