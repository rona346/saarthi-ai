import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const {
  APPROVED_MIGRATIONS,
  createMigrationSnapshot,
  expectedCatalogFromManifest,
  hashSqlBytes,
  loadMigrationManifest,
  normalizeSql,
  normalizeType,
  truncateIdentifier,
  validateEmptyCatalog,
  validateCatalog,
  validateJournalStructure,
  validateJournalRows,
  validateUnexpectedSchemaObjects,
  closeClientWithTimeout,
  cleanupMigrationResources,
  runMigrationLifecycle,
} = await import("../../../scripts/ci/migration-integrity.mjs");

const roots: string[] = [];
type JournalEntry = {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
};

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "saarthi-migration-integrity-"));
  roots.push(root);
  await mkdir(path.join(root, "drizzle", "meta"), { recursive: true });
  const entries = APPROVED_MIGRATIONS.map(([tag, when], idx) => ({
    idx,
    version: "7",
    when,
    tag,
    breakpoints: true,
  }));
  await writeFile(
    path.join(root, "drizzle", "meta", "_journal.json"),
    JSON.stringify({ version: "7", dialect: "postgresql", entries }),
  );
  for (const [tag] of APPROVED_MIGRATIONS as Array<[string, number, string]>)
    await writeFile(
      path.join(root, "drizzle", `${tag}.sql`),
      await (
        await import("node:fs/promises")
      ).readFile(path.join(process.cwd(), "drizzle", `${tag}.sql`)),
    );
  return root;
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("CI migration manifest integrity", () => {
  it("accepts the exact ordered manifest and validates its hashes", async () => {
    const root = await fixture();
    const manifest = await loadMigrationManifest(root);
    expect(manifest).toHaveLength(6);
    expect(manifest.map(({ tag }) => tag)).toEqual(
      APPROVED_MIGRATIONS.map(([tag]) => tag),
    );
    expect(() =>
      validateJournalRows(
        manifest.map(({ hash, when }) => ({ hash, created_at: when })),
        manifest,
      ),
    ).not.toThrow();
  });

  it.each([
    ["missing", (entries: JournalEntry[]) => entries.slice(0, -1)],
    [
      "duplicate",
      (entries: JournalEntry[]) => [
        ...entries.slice(0, 2),
        entries[1],
        ...entries.slice(2),
      ],
    ],
    [
      "out-of-order",
      (entries: JournalEntry[]) => [entries[1], entries[0], ...entries.slice(2)],
    ],
    [
      "unknown",
      (entries: JournalEntry[]) =>
        entries.map((entry, index) =>
          index === 2 ? { ...entry, tag: "0009_unknown" } : entry,
        ),
    ],
  ] as const)("rejects a %s journal", async (_name, mutate) => {
    const root = await fixture();
    const journalPath = path.join(root, "drizzle", "meta", "_journal.json");
    const journal = JSON.parse(
      await (await import("node:fs/promises")).readFile(journalPath, "utf8"),
    );
    journal.entries = mutate(journal.entries);
    await writeFile(journalPath, JSON.stringify(journal));
    await expect(loadMigrationManifest(root)).rejects.toThrow();
  });

  it("rejects a missing migration file and a changed SQL hash", async () => {
    const root = await fixture();
    await rm(path.join(root, "drizzle", "0003_roadmap_persistence.sql"));
    await expect(loadMigrationManifest(root)).rejects.toThrow();

    const secondRoot = await fixture();
    await writeFile(
      path.join(secondRoot, "drizzle", "0003_roadmap_persistence.sql"),
      "CREATE TABLE changed (id text);",
    );
    await expect(loadMigrationManifest(secondRoot)).rejects.toThrow("hash differs");
  });

  it("rejects missing, extra, duplicate and timestamp-mismatched journal rows", async () => {
    const root = await fixture();
    const manifest = await loadMigrationManifest(root);
    const rows = manifest.map(({ hash, when }) => ({ hash, created_at: when }));
    for (const invalid of [
      rows.slice(0, -1),
      [...rows, rows[0]],
      [rows[0], rows[0], ...rows.slice(2)],
      rows.map((row, index) =>
        index === 2 ? { ...row, created_at: Number.MAX_SAFE_INTEGER + 1 } : row,
      ),
    ])
      expect(() => validateJournalRows(invalid, manifest)).toThrow();
  });

  it("rejects catalog table, column, constraint and index drift", async () => {
    const expected = {
      tables: [
        {
          name: "sample",
          columns: [{ name: "id", type: "text", notNull: true, defaultExpression: "" }],
        },
      ],
      constraints: [
        {
          name: "sample_pkey",
          table: "sample",
          type: "primary key",
          definition: "primary key (id)",
          deferrable: false,
          initiallyDeferred: false,
        },
      ],
      foreignKeys: [],
      indexes: [],
    };
    const valid = {
      objects: ["sample"],
      tables: ["sample"],
      columns: {
        sample: [{ name: "id", type: "text", notNull: true, defaultExpression: "" }],
      },
      constraints: expected.constraints,
      indexes: expected.indexes,
      foreignKeys: [],
    };
    expect(() => validateCatalog(valid, expected)).not.toThrow();
    for (const invalid of [
      { ...valid, tables: [...valid.tables, "unexpected"] },
      { ...valid, objects: [...valid.objects, "unexpected_view"] },
      { ...valid, indexes: ["missing-index"] },
      { ...valid, constraints: ["missing-constraint"] },
      { ...valid, foreignKeys: [{ name: "missing-fk", deleteAction: "cascade" }] },
      {
        ...valid,
        columns: { ...valid.columns, [expected.tables[0].name]: [] },
      },
    ])
      expect(() => validateCatalog(invalid, expected)).toThrow();
  });

  it("normalizes equivalent PostgreSQL varchar aliases but rejects length drift", () => {
    expect(normalizeType("character varying(80)")).toBe("varchar(80)");
    const expected = {
      tables: [
        {
          name: "sample",
          columns: [
            {
              name: "label",
              type: "varchar(80)",
              notNull: true,
              defaultExpression: "",
            },
          ],
        },
      ],
      constraints: [],
      foreignKeys: [],
      indexes: [],
    };
    const actual = {
      tables: ["sample"],
      objects: ["sample"],
      columns: {
        sample: [
          {
            name: "label",
            type: "character varying(80)",
            notNull: true,
            defaultExpression: "",
          },
        ],
      },
      constraints: [],
      foreignKeys: [],
      indexes: [],
    };
    expect(() => validateCatalog(actual, expected)).not.toThrow();
    expect(() =>
      validateCatalog(
        {
          ...actual,
          columns: {
            sample: [{ ...actual.columns.sample[0], type: "character varying(81)" }],
          },
        },
        expected,
      ),
    ).toThrow();
  });

  it("preserves literal and quoted-identifier semantics while accepting typed text casts", () => {
    expect(normalizeSql("'pending'::text")).toBe(normalizeSql("'pending'"));
    expect(normalizeSql("'pending'")).not.toBe(normalizeSql("'PENDING'"));
    expect(normalizeSql('"CaseName"')).not.toBe(normalizeSql('"casename"'));
    expect(normalizeSql("42")).not.toBe(normalizeSql("'42'"));
    expect(normalizeSql("status IN ('dispatching', 'dispatch_unknown')")).toBe(
      normalizeSql(
        "status = ANY (ARRAY['dispatching'::text, 'dispatch_unknown'::text])",
      ),
    );
  });

  it("represents every pinned named constraint and applies PostgreSQL identifier truncation", async () => {
    const manifest = await loadMigrationManifest(await fixture());
    const expected = expectedCatalogFromManifest(manifest);
    const names = new Set(expected.constraints.map(({ name }) => name));
    for (const name of [
      "rate_limit_key_unique",
      "session_token_unique",
      "user_email_unique",
      "student_career_interests_user_id_role_slug_pk",
      "tutor_admissions_failure_code_check",
    ])
      expect(names.has(name)).toBe(true);
    expect(
      expected.constraints.some(({ definition }) => definition.endsWith(",")),
    ).toBe(false);
    expect(
      truncateIdentifier(
        "student_self_reported_skills_user_id_student_profiles_user_id_fk",
      ),
    ).toHaveLength(63);
  });

  it("copies and revalidates an immutable migration snapshot", async () => {
    const root = await fixture();
    const manifest = await loadMigrationManifest(root);
    const snapshot = await createMigrationSnapshot(os.tmpdir(), manifest);
    roots.push(snapshot);
    const copied = await loadMigrationManifest(snapshot);
    expect(copied.map(({ hash }) => hash)).toEqual(manifest.map(({ hash }) => hash));
  });

  it("rejects malformed journal ownership and unexpected schema objects", async () => {
    const validJournal = {
      columns: [
        { name: "id", dataType: "integer", nullable: "NO" },
        { name: "hash", dataType: "text", nullable: "YES" },
        { name: "created_at", dataType: "bigint", nullable: "YES" },
      ],
      primaryKeys: ["id"],
      sequences: ["__drizzle_migrations_id_seq"],
    };
    expect(() => validateJournalStructure(validJournal)).not.toThrow();
    expect(() =>
      validateJournalStructure({ ...validJournal, sequences: [] }),
    ).toThrow();
    expect(() => validateUnexpectedSchemaObjects([])).not.toThrow();
    expect(() =>
      validateUnexpectedSchemaObjects([{ name: "unexpected_function" }]),
    ).toThrow();
  });

  it("bounds cleanup when a client close does not settle", async () => {
    const started = Date.now();
    await closeClientWithTimeout({ end: () => new Promise(() => {}) }, 10);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("removes the snapshot when client close rejects", async () => {
    const snapshot = await mkdtemp(path.join(os.tmpdir(), "saarthi-cleanup-reject-"));
    await expect(
      cleanupMigrationResources(
        {
          end: async () => {
            throw new Error("close failed");
          },
        },
        snapshot,
      ),
    ).rejects.toThrow("close failed");
    await expect(
      import("node:fs/promises").then(({ access }) => access(snapshot)),
    ).rejects.toThrow();
  });

  it("removes the snapshot after a bounded hanging close", async () => {
    const snapshot = await mkdtemp(path.join(os.tmpdir(), "saarthi-cleanup-hang-"));
    await cleanupMigrationResources({ end: () => new Promise(() => {}) }, snapshot);
    await expect(
      import("node:fs/promises").then(({ access }) => access(snapshot)),
    ).rejects.toThrow();
  }, 7000);

  it("preserves an execution error when cleanup also fails", async () => {
    const operationError = new Error("migration failed");
    await expect(
      cleanupMigrationResources(
        {
          end: async () => {
            throw new Error("close failed");
          },
        },
        "owned-snapshot",
        operationError,
        async () => {
          throw new Error("remove failed");
        },
      ),
    ).resolves.toBeUndefined();
    expect(operationError.message).toBe("migration failed");
  });

  it("accepts approved seed inserts and rejects unsupported SQL", async () => {
    const manifest = await loadMigrationManifest(await fixture());
    expect(() => expectedCatalogFromManifest(manifest)).not.toThrow();
    const unsupported = manifest.map((entry, index) =>
      index === 0
        ? { ...entry, sql: `${entry.sql}\nCREATE VIEW \"unexpected\" AS SELECT 1;` }
        : entry,
    );
    expect(() => expectedCatalogFromManifest(unsupported)).toThrow(
      "unsupported migration statement",
    );
  });

  it("logs success exactly once only after cleanup completes", async () => {
    const events: string[] = [];
    await runMigrationLifecycle(
      async () => events.push("execute"),
      async () => events.push("cleanup"),
      () => events.push("success"),
    );
    expect(events).toEqual(["execute", "cleanup", "success"]);
  });

  it.each([
    [
      "client close rejection",
      async () => {
        throw new Error("close failed");
      },
    ],
    [
      "snapshot removal failure",
      async () => {
        throw new Error("remove failed");
      },
    ],
  ] as const)("does not report success after %s", async (_name, cleanup) => {
    const events: string[] = [];
    await expect(
      runMigrationLifecycle(
        async () => events.push("execute"),
        async () => cleanup(),
        () => events.push("success"),
      ),
    ).rejects.toThrow();
    expect(events).toEqual(["execute"]);
  });

  it("does not report success until bounded hanging cleanup completes", async () => {
    const events: string[] = [];
    await runMigrationLifecycle(
      async () => events.push("execute"),
      async () => {
        await new Promise((resolve) => setTimeout(resolve, 10));
        events.push("cleanup");
      },
      () => events.push("success"),
    );
    expect(events).toEqual(["execute", "cleanup", "success"]);
  });

  it("keeps the migration error primary when cleanup fails", async () => {
    const migrationError = new Error("migration failed");
    await expect(
      runMigrationLifecycle(
        async () => {
          throw migrationError;
        },
        async () => {
          throw new Error("cleanup failed");
        },
        () => {
          throw new Error("must not report success");
        },
      ),
    ).rejects.toBe(migrationError);
  });

  it("checks defaults, structured foreign keys, constraints and index definitions", () => {
    const expected = {
      tables: [
        {
          name: "child",
          columns: [
            { name: "owner_id", type: "text", notNull: true, defaultExpression: "" },
          ],
        },
      ],
      constraints: [
        {
          name: "child_owner_fk",
          table: "child",
          type: "foreign key",
          definition:
            "foreign key(owner_id) references parent(id) on delete cascade on update no action",
          deferrable: false,
          initiallyDeferred: false,
        },
      ],
      foreignKeys: [
        {
          name: "child_owner_fk",
          table: "child",
          referencedSchema: "public",
          sourceColumns: ["owner_id"],
          referencedTable: "parent",
          referencedColumns: ["id"],
          onDelete: "cascade",
          onUpdate: "no action",
          matchType: "simple",
          deferrable: false,
          initiallyDeferred: false,
        },
      ],
      indexes: [
        {
          name: "child_owner_idx",
          unique: false,
          table: "child",
          method: "btree",
          definition: "create index child_owner_idx on child using btree(owner_id)",
          predicate: "",
          columns: ["owner_id"],
          includedColumns: [],
        },
      ],
    };
    const actual = {
      tables: ["child"],
      objects: ["child"],
      columns: {
        child: [
          { name: "owner_id", type: "text", notNull: true, defaultExpression: "" },
        ],
      },
      constraints: [
        {
          ...expected.constraints[0],
          definition: "foreign key(owner_id) references parent(id) on delete cascade",
        },
      ],
      foreignKeys: [
        {
          name: "child_owner_fk",
          table: "child",
          referencedSchema: "public",
          sourceColumns: ["owner_id"],
          referencedTable: "parent",
          referencedColumns: ["id"],
          onDelete: "cascade",
          onUpdate: "no action",
          matchType: "simple",
          deferrable: false,
          initiallyDeferred: false,
        },
      ],
      indexes: [
        {
          ...expected.indexes[0],
          columns: ["owner_id"],
          includedColumns: [],
        },
      ],
    };
    expect(() => validateCatalog(actual, expected)).not.toThrow();
    expect(() =>
      validateCatalog(
        { ...actual, foreignKeys: [{ ...actual.foreignKeys[0], onUpdate: "cascade" }] },
        expected,
      ),
    ).toThrow();
    for (const foreignKeyChange of [
      { sourceColumns: ["other_id"] },
      { referencedColumns: ["other_id"] },
      { onDelete: "restrict" },
    ])
      expect(() =>
        validateCatalog(
          {
            ...actual,
            foreignKeys: [{ ...actual.foreignKeys[0], ...foreignKeyChange }],
          },
          expected,
        ),
      ).toThrow();
    expect(() =>
      validateCatalog(
        {
          ...actual,
          constraints: [
            {
              ...actual.constraints[0],
              definition:
                "foreign key(owner_id) references parent(id) on delete restrict",
            },
          ],
        },
        expected,
      ),
    ).toThrow();
    expect(() =>
      validateCatalog(
        {
          ...actual,
          indexes: [
            {
              ...actual.indexes[0],
              definition:
                "create unique index child_owner_idx on child using btree(owner_id)",
            },
          ],
        },
        expected,
      ),
    ).toThrow();
    for (const indexChange of [
      { unique: true },
      { predicate: "owner_id IS NOT NULL" },
      { definition: "create index child_owner_idx on child using btree(id, owner_id)" },
    ])
      expect(() =>
        validateCatalog(
          { ...actual, indexes: [{ ...actual.indexes[0], ...indexChange }] },
          expected,
        ),
      ).toThrow();
    expect(() =>
      validateCatalog(
        {
          ...actual,
          columns: { child: [{ ...actual.columns.child[0], defaultExpression: "0" }] },
        },
        expected,
      ),
    ).toThrow();
  });

  it("hashes the original bytes and accepts only an empty catalog when expected", () => {
    const bytes = Buffer.from([0xff, 0x00, 0x61]);
    expect(hashSqlBytes(bytes)).toBe(createHash("sha256").update(bytes).digest("hex"));
    const empty = {
      tables: [],
      objects: [],
      columns: {},
      constraints: [],
      foreignKeys: [],
      indexes: [],
    };
    expect(() => validateEmptyCatalog([])).not.toThrow();
    expect(() => validateEmptyCatalog(["existing_table"])).toThrow();
    expect(() =>
      validateCatalog(empty, {
        tables: [],
        constraints: [],
        foreignKeys: [],
        indexes: [],
      }),
    ).not.toThrow();
    expect(() =>
      validateCatalog(
        { ...empty, objects: ["unexpected_view"] },
        { tables: [], constraints: [], foreignKeys: [], indexes: [] },
      ),
    ).toThrow();
  });
});
