import { describe, expect, it } from "vitest";
import {
  ALLOWED_TAGS,
  assertNoForbiddenMigration,
  FORBIDDEN_TAG,
  parseArgs,
  validateJournalMetadata,
  validateConnectionUrl,
  validateAdvisoryLock,
  validateEmptyCatalog,
  validateJournalRows,
  validatePostflightJournal,
  validatePublicTables,
  validateRateLimitColumns,
  validateRateLimitConstraints,
  validateSchemaSnapshot,
  validateTlsStream,
} from "../../../scripts/qa/neon-m8-bootstrap.mjs";

const migrations = ALLOWED_TAGS.map((tag, index) => ({
  tag,
  when: index + 1,
  hash: `hash-${index}`,
}));
const expected = { migrations };

describe("M8 Neon QA bootstrap guard", () => {
  it("allows only migrations 0000 through 0004", () => {
    expect(ALLOWED_TAGS).toHaveLength(5);
    expect(ALLOWED_TAGS).not.toContain(FORBIDDEN_TAG);
    expect(() => assertNoForbiddenMigration([{ tag: FORBIDDEN_TAG }])).toThrow();
  });

  it("requires explicit execute approval and the exact QA target", () => {
    expect(
      parseArgs([
        "--expected-database",
        "neondb",
        "--expected-schema",
        "public",
        "--expected-hostname",
        "qa.example",
      ]).execute,
    ).toBe(false);
    expect(
      parseArgs([
        "--expected-database",
        "neondb",
        "--expected-schema",
        "public",
        "--expected-hostname",
        "qa.example",
        "--execute",
      ]).execute,
    ).toBe(true);
    expect(() =>
      parseArgs([
        "--expected-database",
        "other",
        "--expected-schema",
        "public",
        "--expected-hostname",
        "qa.example",
      ]),
    ).toThrow();
  });

  it("validates matching journal hashes and timestamps", () => {
    const rows = migrations.map(({ hash, when }) => ({ hash, created_at: when }));
    expect(() => validateJournalRows(rows, expected)).not.toThrow();
    expect(() => validatePostflightJournal(rows, expected)).not.toThrow();
    expect(() =>
      validateJournalRows([{ ...rows[0], hash: "wrong" }, ...rows.slice(1)], expected),
    ).toThrow();
    expect(() =>
      validatePostflightJournal(
        [{ ...rows[0], created_at: Number.MAX_SAFE_INTEGER + 1 }, ...rows.slice(1)],
        expected,
      ),
    ).toThrow();
  });

  it("rejects unknown, duplicate, malformed, and misplaced 0005 journal entries", () => {
    expect(() =>
      validateJournalMetadata([{ idx: 0, tag: "unknown", when: 1 }]),
    ).toThrow();
    expect(() =>
      validateJournalMetadata([
        ...ALLOWED_TAGS.map((tag, idx) => ({ idx, tag, when: idx + 1 })),
        { idx: 5, tag: FORBIDDEN_TAG, when: 6 },
        { idx: 6, tag: FORBIDDEN_TAG, when: 7 },
      ]),
    ).toThrow();
    expect(() =>
      validateJournalMetadata([
        ...ALLOWED_TAGS.map((tag, idx) => ({ idx, tag, when: idx + 1 })),
        { idx: 4, tag: FORBIDDEN_TAG, when: 6 },
      ]),
    ).toThrow();
    expect(() =>
      validateJournalMetadata(
        ALLOWED_TAGS.map((tag, idx) => ({
          idx,
          tag,
          when: idx === 2 ? Number.NaN : idx + 1,
        })),
      ),
    ).toThrow();
  });

  it.each([
    ["wrong.example", "qa.example", "verify-full"],
    ["qa.example", "qa.example", "require"],
    ["qa-pooler.example", "qa-pooler.example", "verify-full"],
  ])("rejects unsafe target URL (%s)", (host, expectedHost, sslmode) => {
    expect(() =>
      validateConnectionUrl(
        `postgresql://user:pass@${host}:5432/neondb?sslmode=${sslmode}`,
        { expectedHostname: expectedHost },
      ),
    ).toThrow();
  });

  it("rejects unexpected parameters, duplicates, ports, paths, and credentials", () => {
    const valid = "postgresql://user:pass@qa.example:5432/neondb?sslmode=verify-full";
    expect(() =>
      validateConnectionUrl(`${valid}&application_name=qa`, {
        expectedHostname: "qa.example",
      }),
    ).toThrow();
    expect(() =>
      validateConnectionUrl(`${valid}&sslmode=verify-full`, {
        expectedHostname: "qa.example",
      }),
    ).toThrow();
    expect(() =>
      validateConnectionUrl(valid.replace(":5432", ":6543"), {
        expectedHostname: "qa.example",
      }),
    ).toThrow();
    expect(() =>
      validateConnectionUrl(valid.replace("/neondb", "/other"), {
        expectedHostname: "qa.example",
      }),
    ).toThrow();
    expect(() =>
      validateConnectionUrl(valid.replace("user:pass", "user:"), {
        expectedHostname: "qa.example",
      }),
    ).toThrow();
  });

  it("requires encrypted and certificate-authorized client sockets", () => {
    expect(() => validateTlsStream({ encrypted: false, authorized: true })).toThrow();
    expect(() => validateTlsStream({ encrypted: true, authorized: false })).toThrow();
    expect(() =>
      validateTlsStream({ encrypted: true, authorized: true }),
    ).not.toThrow();
  });

  it("fails safely on lock contention and unexpected catalog objects", () => {
    expect(() => validateAdvisoryLock({ acquired: false })).toThrow();
    expect(() =>
      validateEmptyCatalog([
        { schema_name: "public", object_name: "unexpected", object_kind: "r" },
      ]),
    ).toThrow();
  });

  it("rejects incomplete full-schema postflight snapshots", () => {
    expect(() =>
      validateSchemaSnapshot({
        columns: {},
        constraints: [],
        indexes: [],
        foreignKeys: [],
      }),
    ).toThrow();
  });

  it("accepts a direct verify-full URL with matching hostname", () => {
    expect(
      validateConnectionUrl(
        "postgresql://user:pass@qa.example:5432/neondb?sslmode=verify-full",
        { expectedHostname: "qa.example" },
      ).hostname,
    ).toBe("qa.example");
  });

  it("rejects a non-empty or unexpected public table set", () => {
    expect(() => validatePublicTables(["user"])).toThrow();
  });

  it("rejects unexpected rate-limit columns and constraints", () => {
    expect(() =>
      validateRateLimitColumns([
        { column_name: "id", data_type: "integer", is_nullable: "NO" },
      ]),
    ).toThrow();
    expect(() =>
      validateRateLimitConstraints([{ constraint_type: "primary", columns: ["id"] }]),
    ).toThrow();
  });

  it("accepts the approved rate-limit structure", () => {
    expect(() =>
      validateRateLimitColumns([
        { column_name: "id", data_type: "text", is_nullable: "NO" },
        { column_name: "key", data_type: "text", is_nullable: "NO" },
        { column_name: "count", data_type: "integer", is_nullable: "NO" },
        { column_name: "last_request", data_type: "bigint", is_nullable: "NO" },
      ]),
    ).not.toThrow();
    expect(() =>
      validateRateLimitConstraints([
        { constraint_type: "primary", columns: ["id"] },
        { constraint_type: "unique", columns: ["key"] },
      ]),
    ).not.toThrow();
  });
});
