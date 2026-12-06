import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

// One-time, fail-closed runner for the existing database.
//
// Preflight only (no writes):
//   DATABASE_MIGRATION_URL=<secure process-only value> node scripts/apply-0004-once.mjs --expected-database <name> --expected-hostname <host>
//
// Execute only after reviewing the preflight output:
//   DATABASE_MIGRATION_URL=<secure process-only value> node scripts/apply-0004-once.mjs --expected-database <name> --expected-hostname <host> --execute
//
// Do not put the connection URL in source, shell history, logs, or chat.

const MIGRATIONS_DIR = resolve(process.cwd(), "drizzle");
const EXPECTED_TAGS = [
  "0000_identity",
  "0001_student_onboarding",
  "0002_frontend_diagnostic",
  "0003_roadmap_persistence",
  "0004_auth_rate_limit",
];
const REQUIRED_SSL_MODES = new Set(["verify-full"]);
const APPROVED_0004_HASH =
  "9c9fbbd2e132eb435feff5c06b4ddd54da6c1f5a0d9fb618c37f7406f7f0a58d";
const APPROVED_0004_WHEN = 1796572900159;
const MIGRATION_LOCK_KEY = 2_147_480_004;
const MIGRATION_LOCK_SCOPE = 4_004;

function fail(message) {
  throw new Error(`PREFLIGHT FAILED: ${message}`);
}

function safeErrorCode(error) {
  return error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
    ? error.code
    : undefined;
}

function parseArgs(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--execute") {
      values.set("execute", true);
      continue;
    }
    if (arg === "--help") {
      console.log("Required: --expected-database <name> --expected-hostname <host>");
      console.log("Optional: --execute (apply the single verified pending migration)");
      process.exit(0);
    }
    if (!["--expected-database", "--expected-hostname"].includes(arg)) {
      fail("unknown command-line argument");
    }
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) fail(`${arg} requires a value`);
    values.set(arg.slice(2), value);
    index += 1;
  }
  const expectedDatabase = values.get("expected-database");
  const expectedHostname = values.get("expected-hostname");
  if (!expectedDatabase || !expectedHostname) {
    fail("expected database and hostname must be supplied explicitly");
  }
  return {
    expectedDatabase,
    expectedHostname,
    execute: values.get("execute") === true,
  };
}

function readLocalJournal() {
  const journal = JSON.parse(
    readFileSync(resolve(MIGRATIONS_DIR, "meta/_journal.json"), "utf8"),
  );
  if (journal.version !== "7" || journal.dialect !== "postgresql") {
    fail("local journal version or dialect is unexpected");
  }
  if (journal.entries.length !== EXPECTED_TAGS.length)
    fail("local journal entry count is unexpected");
  for (const [index, entry] of journal.entries.entries()) {
    if (entry.idx !== index || entry.tag !== EXPECTED_TAGS[index]) {
      fail(`local journal entry ${index} is unexpected`);
    }
  }
  const migrations = journal.entries.map((entry) => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, `${entry.tag}.sql`));
    return {
      tag: entry.tag,
      when: Number(entry.when),
      hash: createHash("sha256").update(sql).digest("hex"),
    };
  });
  if (
    migrations[4].hash !== APPROVED_0004_HASH ||
    migrations[4].when !== APPROVED_0004_WHEN
  ) {
    fail("local migration 0004 does not match the approved hash and timestamp");
  }
  return migrations;
}

async function querySingle(client, text, values = []) {
  const result = await client.query(text, values);
  if (result.rows.length !== 1)
    fail("preflight query returned an unexpected row count");
  return result.rows[0];
}

async function acquireMigrationLock(client) {
  const result = await querySingle(
    client,
    "SELECT pg_try_advisory_lock($1::integer, $2::integer) AS acquired",
    [MIGRATION_LOCK_KEY, MIGRATION_LOCK_SCOPE],
  );
  if (result.acquired !== true)
    fail("another migration runner holds the advisory lock");
}

async function releaseMigrationLock(client) {
  const result = await querySingle(
    client,
    "SELECT pg_advisory_unlock($1::integer, $2::integer) AS released",
    [MIGRATION_LOCK_KEY, MIGRATION_LOCK_SCOPE],
  );
  if (result.released !== true) fail("migration advisory lock was not released");
}

async function preflight(client, args, local) {
  const url = new URL(process.env.DATABASE_MIGRATION_URL);
  if (args.expectedHostname.includes("-pooler."))
    fail("pooled hostnames are not accepted as migration targets");
  if (url.hostname !== args.expectedHostname)
    fail("migration hostname does not match the explicit target");
  const sslMode = url.searchParams.get("sslmode");
  if (!REQUIRED_SSL_MODES.has(sslMode)) fail("migration URL does not require TLS");

  const target = await querySingle(
    client,
    `SELECT current_database() AS database_name,
            current_schema() AS schema_name,
            pg_is_in_recovery() AS is_in_recovery,
            current_setting('transaction_read_only') AS transaction_read_only,
            current_setting('default_transaction_read_only') AS default_transaction_read_only`,
  );
  if (target.database_name !== args.expectedDatabase)
    fail("database identity does not match the explicit target");
  if (target.schema_name !== "public") fail("current schema is not public");
  if (target.is_in_recovery) fail("target is read-only recovery mode");
  if (target.transaction_read_only !== "off")
    fail("session transaction_read_only is enabled");
  if (target.default_transaction_read_only !== "off")
    fail("database default_transaction_read_only is enabled");

  const stream = client.connection?.stream;
  if (!stream?.encrypted) fail("client socket is not TLS encrypted");
  if (stream.authorized !== true) fail("client TLS certificate is not authorized");

  const privileges = await querySingle(
    client,
    `SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS public_create,
            has_schema_privilege(current_user, 'drizzle', 'USAGE') AS drizzle_usage,
            has_schema_privilege(current_user, 'drizzle', 'CREATE') AS drizzle_create,
            has_table_privilege(current_user, 'drizzle.__drizzle_migrations', 'INSERT') AS journal_insert`,
  );
  for (const [name, value] of Object.entries(privileges)) {
    if (
      name !== "public_create" &&
      name !== "drizzle_usage" &&
      name !== "drizzle_create" &&
      name !== "journal_insert"
    )
      continue;
    if (value !== true) fail(`required privilege ${name} is unavailable`);
  }

  const rows = (
    await client.query(
      `SELECT id, hash, created_at
       FROM drizzle.__drizzle_migrations
      ORDER BY created_at ASC, id ASC`,
    )
  ).rows;
  if (rows.length !== 4)
    fail("database journal does not contain exactly four migrations");
  for (const [index, row] of rows.entries()) {
    const expected = local[index];
    if (Number(row.created_at) !== expected.when || row.hash !== expected.hash) {
      fail(
        `database journal entry ${index} does not match its local hash and timestamp`,
      );
    }
  }
  if (
    rows.some(
      (row) => row.hash === local[4].hash || Number(row.created_at) === local[4].when,
    )
  ) {
    fail("migration 0004 is already present in the database journal");
  }

  const table = await querySingle(
    client,
    `SELECT to_regclass('public.rate_limit') IS NULL AS absent`,
  );
  if (table.absent !== true) fail("public.rate_limit already exists");

  console.log(
    "PREFLIGHT PASSED: target, TLS, read-write state, advisory lock, privileges, journal, and rate_limit absence verified.",
  );
}

async function postflight(client, local) {
  const rows = (
    await client.query(
      `SELECT hash, created_at
       FROM drizzle.__drizzle_migrations
      ORDER BY created_at ASC`,
    )
  ).rows;
  if (rows.length !== 5)
    fail("postflight journal does not contain exactly five migrations");
  const migration = rows[4];
  if (
    migration.hash !== local[4].hash ||
    Number(migration.created_at) !== local[4].when
  ) {
    fail("postflight migration 0004 hash or timestamp does not match");
  }
  const table = await querySingle(
    client,
    `SELECT to_regclass('public.rate_limit') AS table_name`,
  );
  if (table.table_name !== "rate_limit") fail("postflight rate_limit table is missing");

  const columns = (
    await client.query(
      `SELECT column_name, data_type, is_nullable
         FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'rate_limit'
        ORDER BY ordinal_position`,
    )
  ).rows;
  const expectedColumns = [
    { column_name: "id", data_type: "text", is_nullable: "NO" },
    { column_name: "key", data_type: "text", is_nullable: "NO" },
    { column_name: "count", data_type: "integer", is_nullable: "NO" },
    { column_name: "last_request", data_type: "bigint", is_nullable: "NO" },
  ];
  if (
    columns.length !== expectedColumns.length ||
    columns.some(
      (column, index) =>
        column.column_name !== expectedColumns[index].column_name ||
        column.data_type !== expectedColumns[index].data_type ||
        column.is_nullable !== expectedColumns[index].is_nullable,
    )
  ) {
    fail("postflight rate_limit columns or types differ from the approved schema");
  }

  const constraints = (
    await client.query(
      `SELECT CASE con.contype WHEN 'p' THEN 'primary' WHEN 'u' THEN 'unique' ELSE con.contype END AS constraint_type,
              array_agg(att.attname ORDER BY keys.ordinality) AS columns
         FROM pg_catalog.pg_constraint AS con
         JOIN pg_catalog.pg_class AS rel ON rel.oid = con.conrelid
         JOIN pg_catalog.pg_namespace AS ns ON ns.oid = rel.relnamespace
         CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY AS keys(attnum, ordinality)
         JOIN pg_catalog.pg_attribute AS att
           ON att.attrelid = rel.oid AND att.attnum = keys.attnum
        WHERE ns.nspname = 'public'
          AND rel.relname = 'rate_limit'
           AND con.contype IN ('p', 'u')
        GROUP BY con.oid, con.contype
        ORDER BY con.contype`,
    )
  ).rows;
  const expectedConstraints = [
    { constraint_type: "primary", columns: ["id"] },
    { constraint_type: "unique", columns: ["key"] },
  ];
  if (
    constraints.length !== expectedConstraints.length ||
    constraints.some(
      (constraint, index) =>
        constraint.constraint_type !== expectedConstraints[index].constraint_type ||
        constraint.columns.join(",") !== expectedConstraints[index].columns.join(","),
    )
  ) {
    fail(
      "postflight rate_limit primary-key or unique constraint differs from the approved schema",
    );
  }
  console.log(
    "POSTFLIGHT PASSED: rate_limit and migration 0004 journal record verified.",
  );
}

let stage = "startup";
try {
  const args = parseArgs(process.argv.slice(2));
  const local = readLocalJournal();
  const connectionString = process.env.DATABASE_MIGRATION_URL;
  if (!connectionString)
    fail("DATABASE_MIGRATION_URL is not available to this process");

  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 12_000,
    enableChannelBinding: true,
  });
  let lockHeld = false;
  try {
    stage = "connection";
    await client.connect();
    stage = "advisory lock";
    await acquireMigrationLock(client);
    lockHeld = true;
    stage = "preflight";
    await preflight(client, args, local);
    if (!args.execute) {
      console.log(
        "PREVIEW ONLY: no migration was executed. Re-run with --execute after approval.",
      );
    } else {
      stage = "migration";
      await migrate(drizzle({ client }), { migrationsFolder: MIGRATIONS_DIR });
      stage = "postflight";
      await postflight(client, local);
    }
  } finally {
    if (lockHeld) {
      try {
        await releaseMigrationLock(client);
      } catch {
        console.error(
          "RUNNER CLEANUP FAILED: migration advisory lock release was not confirmed.",
        );
        process.exitCode = 1;
      }
    }
    try {
      await client.end();
    } catch {
      console.error("RUNNER CLEANUP FAILED: database client close was not confirmed.");
      process.exitCode = 1;
    }
  }
} catch (error) {
  const code = safeErrorCode(error);
  const ownFailure =
    error instanceof Error && error.message.startsWith("PREFLIGHT FAILED:");
  if (ownFailure) console.error(error.message);
  console.error(
    `RUNNER STOPPED during ${stage}. No migration result is claimed.${code ? ` Error code: ${code}.` : ""}`,
  );
  process.exitCode = 1;
}
