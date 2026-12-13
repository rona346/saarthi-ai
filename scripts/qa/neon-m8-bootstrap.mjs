import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

export const ALLOWED_TAGS = [
  "0000_identity",
  "0001_student_onboarding",
  "0002_frontend_diagnostic",
  "0003_roadmap_persistence",
  "0004_auth_rate_limit",
];
export const FORBIDDEN_TAG = "0005_tutor_shared_admission";
export const EXPECTED_PUBLIC_TABLES = [
  "account",
  "session",
  "user",
  "verification",
  "career_roles",
  "skills",
  "student_career_goals",
  "student_career_interests",
  "student_profiles",
  "student_self_reported_skills",
  "assessment_attempts",
  "assessment_questions",
  "assessment_responses",
  "assessment_skill_evidence",
  "assessment_versions",
  "roadmap_milestones",
  "roadmap_task_completions",
  "roadmap_tasks",
  "roadmap_versions",
  "student_roadmaps",
  "rate_limit",
];
export const FORBIDDEN_TABLES = [
  "tutor_application_quota_windows",
  "tutor_request_admissions",
  "tutor_student_quota_windows",
];

const EXPECTED_COLUMNS = {
  account: [
    ["id", "text", "NO", null],
    ["account_id", "text", "NO", null],
    ["provider_id", "text", "NO", null],
    ["user_id", "text", "NO", null],
    ["access_token", "text", "YES", null],
    ["refresh_token", "text", "YES", null],
    ["id_token", "text", "YES", null],
    ["access_token_expires_at", "timestamp without time zone", "YES", null],
    ["refresh_token_expires_at", "timestamp without time zone", "YES", null],
    ["scope", "text", "YES", null],
    ["password", "text", "YES", null],
    ["created_at", "timestamp without time zone", "NO", "now()"],
    ["updated_at", "timestamp without time zone", "NO", null],
  ],
  session: [
    ["id", "text", "NO", null],
    ["expires_at", "timestamp without time zone", "NO", null],
    ["token", "text", "NO", null],
    ["created_at", "timestamp without time zone", "NO", "now()"],
    ["updated_at", "timestamp without time zone", "NO", null],
    ["ip_address", "text", "YES", null],
    ["user_agent", "text", "YES", null],
    ["user_id", "text", "NO", null],
  ],
  user: [
    ["id", "text", "NO", null],
    ["name", "text", "NO", null],
    ["email", "text", "NO", null],
    ["email_verified", "boolean", "NO", "false"],
    ["image", "text", "YES", null],
    ["created_at", "timestamp without time zone", "NO", "now()"],
    ["updated_at", "timestamp without time zone", "NO", "now()"],
  ],
  verification: [
    ["id", "text", "NO", null],
    ["identifier", "text", "NO", null],
    ["value", "text", "NO", null],
    ["expires_at", "timestamp without time zone", "NO", null],
    ["created_at", "timestamp without time zone", "NO", "now()"],
    ["updated_at", "timestamp without time zone", "NO", "now()"],
  ],
  career_roles: [
    ["slug", "character varying", "NO", null],
    ["label", "character varying", "NO", null],
  ],
  skills: [
    ["slug", "character varying", "NO", null],
    ["label", "character varying", "NO", null],
  ],
  student_career_goals: [
    ["user_id", "text", "NO", null],
    ["role_slug", "character varying", "NO", null],
  ],
  student_career_interests: [
    ["user_id", "text", "NO", null],
    ["role_slug", "character varying", "NO", null],
  ],
  student_profiles: [
    ["user_id", "text", "NO", null],
    ["education_level", "text", "NO", null],
    ["program", "character varying", "NO", null],
    ["academic_status", "text", "NO", null],
    ["completed_step", "smallint", "NO", "1"],
    ["skills_skipped", "boolean", "YES", null],
    ["completed_at", "timestamp with time zone", "YES", null],
    ["created_at", "timestamp with time zone", "NO", "now()"],
    ["updated_at", "timestamp with time zone", "NO", "now()"],
  ],
  student_self_reported_skills: [
    ["user_id", "text", "NO", null],
    ["skill_slug", "character varying", "NO", null],
    ["confidence", "smallint", "NO", null],
  ],
  assessment_attempts: [
    ["id", "uuid", "NO", "gen_random_uuid()"],
    ["user_id", "text", "NO", null],
    ["version_id", "text", "NO", null],
    ["attempt_number", "integer", "NO", null],
    ["started_at", "timestamp with time zone", "NO", "now()"],
    ["updated_at", "timestamp with time zone", "NO", "now()"],
    ["submitted_at", "timestamp with time zone", "YES", null],
    ["total_points", "integer", "YES", null],
    ["max_points", "integer", "YES", null],
  ],
  assessment_questions: [
    ["version_id", "text", "NO", null],
    ["question_id", "text", "NO", null],
    ["skill_slug", "text", "NO", null],
    ["position", "integer", "NO", null],
    ["kind", "text", "NO", null],
    ["max_points", "integer", "NO", null],
  ],
  assessment_responses: [
    ["attempt_id", "uuid", "NO", null],
    ["version_id", "text", "NO", null],
    ["question_id", "text", "NO", null],
    ["answers", "jsonb", "NO", null],
    ["awarded_points", "integer", "YES", null],
    ["feedback", "jsonb", "YES", null],
  ],
  assessment_skill_evidence: [
    ["attempt_id", "uuid", "NO", null],
    ["skill_slug", "text", "NO", null],
    ["awarded_points", "integer", "NO", null],
    ["max_points", "integer", "NO", null],
    ["question_count", "integer", "NO", null],
  ],
  assessment_versions: [
    ["id", "text", "NO", null],
    ["role_slug", "text", "NO", null],
    ["version", "integer", "NO", null],
    ["fingerprint", "text", "NO", null],
  ],
  roadmap_milestones: [
    ["id", "uuid", "NO", "gen_random_uuid()"],
    ["owner_id", "text", "NO", null],
    ["version_id", "uuid", "NO", null],
    ["milestone_key", "text", "NO", null],
    ["position", "integer", "NO", null],
    ["goal", "text", "NO", null],
  ],
  roadmap_task_completions: [
    ["owner_id", "text", "NO", null],
    ["task_id", "uuid", "NO", null],
    ["completed_at", "timestamp with time zone", "NO", "now()"],
    ["carried_from_task_id", "uuid", "YES", null],
  ],
  roadmap_tasks: [
    ["id", "uuid", "NO", "gen_random_uuid()"],
    ["owner_id", "text", "NO", null],
    ["version_id", "uuid", "NO", null],
    ["milestone_id", "uuid", "NO", null],
    ["task_key", "text", "NO", null],
    ["skill_slug", "character varying", "NO", null],
    ["purpose", "text", "NO", null],
    ["position", "integer", "NO", null],
    ["objective", "text", "NO", null],
    ["activity", "text", "NO", null],
    ["completion_criteria", "jsonb", "NO", null],
    ["evidence", "jsonb", "NO", null],
    ["explanation", "jsonb", "NO", null],
  ],
  roadmap_versions: [
    ["id", "uuid", "NO", "gen_random_uuid()"],
    ["owner_id", "text", "NO", null],
    ["roadmap_id", "uuid", "NO", null],
    ["revision", "integer", "NO", null],
    ["planning_version", "integer", "NO", null],
    ["catalog_version", "integer", "NO", null],
    ["target_role_label", "text", "NO", null],
    ["generated_at", "timestamp with time zone", "NO", null],
    ["created_at", "timestamp with time zone", "NO", "now()"],
    ["content_hash", "character varying", "NO", null],
    ["save_request_id", "uuid", "NO", null],
  ],
  student_roadmaps: [
    ["id", "uuid", "NO", "gen_random_uuid()"],
    ["owner_id", "text", "NO", null],
    ["target_role_slug", "character varying", "NO", null],
    ["created_at", "timestamp with time zone", "NO", "now()"],
    ["archived_at", "timestamp with time zone", "YES", null],
  ],
  rate_limit: [
    ["id", "text", "NO", null],
    ["key", "text", "NO", null],
    ["count", "integer", "NO", null],
    ["last_request", "bigint", "NO", null],
  ],
};

const EXPECTED_CONSTRAINTS = [
  "account_pkey",
  "session_pkey",
  "session_token_unique",
  "user_pkey",
  "user_email_unique",
  "verification_pkey",
  "career_roles_pkey",
  "career_roles_label_unique",
  "skills_pkey",
  "skills_label_unique",
  "student_career_goals_pkey",
  "student_career_interests_user_id_role_slug_pk",
  "student_profiles_pkey",
  "student_self_reported_skills_user_id_skill_slug_pk",
  "assessment_attempts_pkey",
  "assessment_attempt_number_unique",
  "assessment_attempt_id_version_unique",
  "assessment_questions_pk",
  "assessment_question_position_unique",
  "assessment_responses_pk",
  "assessment_skill_evidence_pk",
  "assessment_versions_pkey",
  "assessment_role_version_unique",
  "roadmap_milestones_pkey",
  "roadmap_milestones_owner_version_id_unique",
  "roadmap_milestones_version_key_unique",
  "roadmap_milestones_version_position_unique",
  "roadmap_task_completions_pk",
  "roadmap_tasks_pkey",
  "roadmap_tasks_owner_id_unique",
  "roadmap_tasks_version_key_unique",
  "roadmap_tasks_milestone_position_unique",
  "roadmap_versions_pkey",
  "roadmap_versions_owner_id_unique",
  "roadmap_versions_roadmap_revision_unique",
  "roadmap_versions_owner_request_unique",
  "student_roadmaps_pkey",
  "student_roadmaps_owner_id_unique",
  "rate_limit_pkey",
  "rate_limit_key_unique",
];

const EXPECTED_CHECKS = [
  "student_profiles_education_level_check",
  "student_profiles_program_check",
  "student_profiles_academic_status_check",
  "student_profiles_completed_step_check",
  "student_profiles_completion_check",
  "student_self_reported_skills_confidence_check",
  "assessment_attempt_number_check",
  "assessment_submission_check",
  "assessment_question_points_positive",
  "assessment_question_kind_check",
  "assessment_response_score_check",
  "assessment_skill_evidence_points_check",
  "assessment_version_positive",
  "roadmap_milestones_key_check",
  "roadmap_milestones_position_check",
  "roadmap_milestones_goal_check",
  "roadmap_completions_distinct_source_check",
  "roadmap_tasks_purpose_check",
  "roadmap_tasks_position_check",
  "roadmap_tasks_text_check",
  "roadmap_tasks_completion_criteria_check",
  "roadmap_tasks_evidence_shape_check",
  "roadmap_tasks_explanation_shape_check",
  "roadmap_versions_positive_check",
  "roadmap_versions_role_label_check",
  "roadmap_versions_content_hash_check",
  "student_roadmaps_archive_time_check",
];

const EXPECTED_INDEXES = [
  "account_userId_idx",
  "session_userId_idx",
  "verification_identifier_idx",
  "assessment_one_active_per_student",
  "assessment_attempt_history_idx",
  "roadmap_completions_carry_source_idx",
  "roadmap_tasks_milestone_idx",
  "student_roadmaps_one_active_per_owner",
  "student_roadmaps_owner_history_idx",
];

const EXPECTED_FOREIGN_KEYS = [
  ["account_user_id_user_id_fk", "c", "user", "id"],
  ["session_user_id_user_id_fk", "c", "user", "id"],
  [
    "student_career_goals_user_id_student_profiles_user_id_fk",
    "c",
    "student_profiles",
    "user_id",
  ],
  ["student_career_goals_role_slug_career_roles_slug_fk", "a", "career_roles", "slug"],
  [
    "student_career_interests_user_id_student_profiles_user_id_fk",
    "c",
    "student_profiles",
    "user_id",
  ],
  [
    "student_career_interests_role_slug_career_roles_slug_fk",
    "a",
    "career_roles",
    "slug",
  ],
  ["student_profiles_user_id_user_id_fk", "c", "user", "id"],
  [
    "student_self_reported_skills_user_id_student_profiles_user_id_fk",
    "c",
    "student_profiles",
    "user_id",
  ],
  ["student_self_reported_skills_skill_slug_skills_slug_fk", "a", "skills", "slug"],
  [
    "assessment_attempts_user_id_student_profiles_user_id_fk",
    "c",
    "student_profiles",
    "user_id",
  ],
  [
    "assessment_attempts_version_id_assessment_versions_id_fk",
    "a",
    "assessment_versions",
    "id",
  ],
  [
    "assessment_questions_version_id_assessment_versions_id_fk",
    "a",
    "assessment_versions",
    "id",
  ],
  ["assessment_questions_skill_slug_skills_slug_fk", "a", "skills", "slug"],
  [
    "assessment_response_attempt_version_fk",
    "c",
    "assessment_attempts",
    "id,version_id",
  ],
  [
    "assessment_response_question_version_fk",
    "a",
    "assessment_questions",
    "version_id,question_id",
  ],
  [
    "assessment_skill_evidence_attempt_id_assessment_attempts_id_fk",
    "c",
    "assessment_attempts",
    "id",
  ],
  ["assessment_skill_evidence_skill_slug_skills_slug_fk", "a", "skills", "slug"],
  ["assessment_versions_role_slug_career_roles_slug_fk", "a", "career_roles", "slug"],
  ["roadmap_milestones_owner_version_fk", "c", "roadmap_versions", "owner_id,id"],
  ["roadmap_completions_owner_task_fk", "c", "roadmap_tasks", "owner_id,id"],
  ["roadmap_completions_owner_source_task_fk", "a", "roadmap_tasks", "owner_id,id"],
  ["roadmap_tasks_skill_slug_skills_slug_fk", "a", "skills", "slug"],
  [
    "roadmap_tasks_owner_version_milestone_fk",
    "c",
    "roadmap_milestones",
    "owner_id,version_id,id",
  ],
  ["roadmap_versions_owner_roadmap_fk", "c", "student_roadmaps", "owner_id,id"],
  [
    "student_roadmaps_owner_id_student_profiles_user_id_fk",
    "c",
    "student_profiles",
    "user_id",
  ],
  [
    "student_roadmaps_target_role_slug_career_roles_slug_fk",
    "a",
    "career_roles",
    "slug",
  ],
];

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const migrationsRoot = join(repositoryRoot, "drizzle");

/** @returns {never} */
export function fail(message) {
  throw new Error(`QA BOOTSTRAP FAILED: ${message}`);
}

export function sanitizeError(error) {
  const code =
    error &&
    typeof error === "object" &&
    "code" in error &&
    typeof error.code === "string"
      ? error.code
      : undefined;
  return code ? `database error code ${code}` : "database operation failed";
}

export function validateJournalMetadata(entries) {
  const unexpected = entries.filter(
    (entry) => !ALLOWED_TAGS.includes(entry.tag) && entry.tag !== FORBIDDEN_TAG,
  );
  if (unexpected.length) fail("local journal contains an unknown migration entry");
  const forbiddenEntries = entries.filter((entry) => entry.tag === FORBIDDEN_TAG);
  if (
    forbiddenEntries.length > 1 ||
    (forbiddenEntries[0] && forbiddenEntries[0].idx !== 5)
  )
    fail("local journal contains an invalid migration 0005 entry");
  const allowedEntries = entries.filter((entry) => ALLOWED_TAGS.includes(entry.tag));
  if (allowedEntries.length !== ALLOWED_TAGS.length)
    fail("local journal does not contain exactly the five allowed migrations");
  for (const [index, entry] of allowedEntries.entries()) {
    if (
      entry.idx !== index ||
      entry.tag !== ALLOWED_TAGS[index] ||
      !Number.isSafeInteger(Number(entry.when)) ||
      Number(entry.when) < 0
    )
      fail(`local journal entry ${index} is unexpected`);
  }
  return allowedEntries;
}

export function assertNoForbiddenMigration(entries) {
  if (entries.some((entry) => entry.tag === FORBIDDEN_TAG))
    fail("migration 0005 is not allowed in the filtered migration set");
}

export function parseArgs(argv) {
  const values = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--execute") {
      values.set("execute", true);
      continue;
    }
    if (arg === "--help") {
      return { help: true };
    }
    if (
      !["--expected-database", "--expected-hostname", "--expected-schema"].includes(arg)
    )
      fail("unknown command-line argument");
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) fail(`${arg} requires a value`);
    values.set(arg.slice(2), value);
    index += 1;
  }
  const expectedDatabase = values.get("expected-database");
  const expectedHostname = values.get("expected-hostname");
  const expectedSchema = values.get("expected-schema");
  if (expectedDatabase !== "neondb") fail("expected database must be neondb");
  if (expectedSchema !== "public") fail("expected schema must be public");
  if (!expectedHostname || expectedHostname.includes("-pooler."))
    fail("a direct, non-pooled expected hostname is required");
  return {
    expectedDatabase,
    expectedHostname,
    expectedSchema,
    execute: values.get("execute") === true,
  };
}

export async function readLocalMigrations(root = migrationsRoot) {
  const journal = JSON.parse(await readFile(join(root, "meta/_journal.json"), "utf8"));
  if (journal.version !== "7" || journal.dialect !== "postgresql")
    fail("local journal version or dialect is unexpected");
  const entries = validateJournalMetadata(journal.entries);
  const migrations = [];
  for (const entry of entries) {
    const sql = await readFile(join(root, `${entry.tag}.sql`));
    migrations.push({
      tag: entry.tag,
      when: Number(entry.when),
      hash: createHash("sha256").update(sql).digest("hex"),
    });
  }
  return { journal, entries, migrations };
}

export function validateConnectionUrl(connectionString, { expectedHostname }) {
  let url;
  try {
    url = new URL(connectionString);
  } catch {
    fail("DATABASE_MIGRATION_URL is not a valid PostgreSQL URL");
  }
  if (!url || !["postgres:", "postgresql:"].includes(url.protocol))
    fail("a PostgreSQL migration URL is required");
  if (url.pathname !== "/neondb") fail("migration URL database path must be /neondb");
  if (!url.username || !url.password) fail("migration credentials are missing");
  if (url.hostname !== expectedHostname)
    fail("migration hostname does not match the explicit target");
  if (url.hostname.includes("-pooler.")) fail("pooled migration hosts are rejected");
  if (url.port !== "5432") fail("migration port must be 5432");
  if (url.hash) fail("URL fragments are not allowed");
  const params = [...url.searchParams.keys()];
  if (
    params.length !== 1 ||
    params[0] !== "sslmode" ||
    url.searchParams.getAll("sslmode").length !== 1
  )
    fail("only one sslmode query parameter is allowed");
  if (url.searchParams.get("sslmode") !== "verify-full")
    fail("sslmode=verify-full is required");
  return url;
}

export function validateJournalRows(rows, expected) {
  if (rows.length !== expected.migrations.length)
    fail("postflight journal count differs from five");
  rows.forEach((row, index) => {
    const migration = expected.migrations[index];
    const createdAt = Number(row.created_at);
    if (
      !Number.isSafeInteger(createdAt) ||
      createdAt < 0 ||
      row.hash !== migration.hash ||
      createdAt !== migration.when
    )
      fail(
        `journal entry ${index} does not match the local migration hash and timestamp`,
      );
  });
}

export function validatePostflightJournal(rows, local) {
  validateJournalRows(rows, local);
}

export function validatePublicTables(tableNames) {
  const actual = [...tableNames].sort();
  const expected = [...EXPECTED_PUBLIC_TABLES].sort();
  if (
    actual.length !== expected.length ||
    actual.some((name, index) => name !== expected[index])
  )
    fail("public application table set differs from the approved baseline");
  if (FORBIDDEN_TABLES.some((name) => actual.includes(name)))
    fail("Tutor admission tables are present");
}

export function validateRateLimitColumns(columns) {
  const expected = [
    ["id", "text", "NO"],
    ["key", "text", "NO"],
    ["count", "integer", "NO"],
    ["last_request", "bigint", "NO"],
  ];
  if (
    columns.length !== expected.length ||
    columns.some((column, index) =>
      [column.column_name, column.data_type, column.is_nullable].some(
        (value, field) => value !== expected[index][field],
      ),
    )
  )
    fail("public.rate_limit columns differ from the approved schema");
}

export function validateRateLimitConstraints(constraints) {
  const actual = constraints
    .map(
      (constraint) => `${constraint.constraint_type}:${constraint.columns.join(",")}`,
    )
    .sort();
  if (actual.join("|") !== "primary:id|unique:key")
    fail(
      "public.rate_limit primary-key or unique constraint differs from the approved schema",
    );
}

export function validateSchemaSnapshot(snapshot) {
  const tableNames = Object.keys(snapshot.columns).sort();
  const expectedNames = Object.keys(EXPECTED_COLUMNS).sort();
  if (tableNames.join("|") !== expectedNames.join("|"))
    fail("postflight application table set differs from the approved schema");
  for (const tableName of expectedNames) {
    const actual = snapshot.columns[tableName].map((column) =>
      [
        column.column_name,
        column.data_type,
        column.is_nullable,
        column.column_default ?? null,
      ].join("|"),
    );
    const expected = EXPECTED_COLUMNS[tableName].map((column) => column.join("|"));
    if (actual.join("\n") !== expected.join("\n"))
      fail(`postflight columns differ for ${tableName}`);
  }
  const expectedConstraints = [...EXPECTED_CONSTRAINTS, ...EXPECTED_CHECKS].sort();
  if (snapshot.constraints.sort().join("|") !== expectedConstraints.join("|"))
    fail(
      "postflight primary, unique, or check constraints differ from the approved schema",
    );
  if (snapshot.indexes.sort().join("|") !== EXPECTED_INDEXES.sort().join("|"))
    fail("postflight indexes differ from the approved schema");
  const foreignKeys = snapshot.foreignKeys
    .map((foreignKey) =>
      [
        foreignKey.name,
        foreignKey.delete_action,
        foreignKey.foreign_table,
        foreignKey.foreign_columns,
      ].join("|"),
    )
    .sort();
  const expectedForeignKeys = EXPECTED_FOREIGN_KEYS.map((foreignKey) =>
    foreignKey.join("|"),
  ).sort();
  if (foreignKeys.join("|") !== expectedForeignKeys.join("|"))
    fail("postflight foreign keys differ from the approved schema");
}

export function validateEmptyCatalog(objects) {
  if (objects.length !== 0)
    fail("target contains unexpected user-defined schema objects");
}

export function validateTlsStream(stream) {
  if (stream?.encrypted !== true || stream.authorized !== true)
    fail("client TLS encryption or certificate authorization failed");
}

export function validateAdvisoryLock(row) {
  if (row?.acquired !== true)
    fail("another QA bootstrap runner holds the advisory lock");
}

export async function removeOwnedDirectory(directory) {
  if (!directory) return;
  const tempRoot = resolve(tmpdir());
  const absolute = resolve(directory);
  if (
    !absolute.startsWith(`${tempRoot}${process.platform === "win32" ? "\\" : "/"}`) ||
    !absolute.split(/[\\/]/).pop()?.startsWith("saarthi-m8-qa-")
  )
    fail("refusing to remove a directory outside the runner-owned temporary area");
  await rm(absolute, { recursive: true, force: true });
}

async function querySingle(client, text, values = []) {
  const result = await client.query(text, values);
  if (result.rows.length !== 1)
    fail("verification query returned an unexpected row count");
  return result.rows[0];
}

async function preflight(client, args) {
  const target = await querySingle(
    client,
    `SELECT current_database() AS database_name, current_schema() AS schema_name, pg_is_in_recovery() AS is_in_recovery, current_setting('transaction_read_only') AS transaction_read_only, current_setting('default_transaction_read_only') AS default_transaction_read_only`,
  );
  if (target.database_name !== args.expectedDatabase)
    fail("database identity does not match the target");
  if (target.schema_name !== args.expectedSchema)
    fail("current schema does not match the target");
  if (
    target.is_in_recovery ||
    target.transaction_read_only !== "off" ||
    target.default_transaction_read_only !== "off"
  )
    fail("target is not primary and read-write");
  validateTlsStream(client.connection?.stream);
  const privilege = await querySingle(
    client,
    `SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS public_create`,
  );
  if (privilege.public_create !== true)
    fail("required public schema privilege is unavailable");
  const objects = (
    await client.query(`
      SELECT ns.nspname AS schema_name, cls.relname AS object_name, cls.relkind AS object_kind
        FROM pg_catalog.pg_class cls
        JOIN pg_catalog.pg_namespace ns ON ns.oid = cls.relnamespace
       WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema')
         AND ns.nspname NOT LIKE 'pg_toast%'
      UNION ALL
      SELECT ns.nspname, proc.proname, 'function'
        FROM pg_catalog.pg_proc proc
        JOIN pg_catalog.pg_namespace ns ON ns.oid = proc.pronamespace
       WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema')
         AND ns.nspname NOT LIKE 'pg_toast%'
      UNION ALL
      SELECT ns.nspname, typ.typname, 'type'
        FROM pg_catalog.pg_type typ
        JOIN pg_catalog.pg_namespace ns ON ns.oid = typ.typnamespace
       WHERE ns.nspname NOT IN ('pg_catalog', 'information_schema')
         AND ns.nspname NOT LIKE 'pg_toast%'
         AND typ.typtype IN ('d', 'e', 'c')
    `)
  ).rows;
  validateEmptyCatalog(objects);
}

async function postflight(client, local) {
  const journalRows = (
    await client.query(
      `SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at ASC, id ASC`,
    )
  ).rows;
  validatePostflightJournal(journalRows, local);
  const tableRows = (
    await client.query(
      `SELECT relname AS table_name FROM pg_catalog.pg_class cls JOIN pg_catalog.pg_namespace ns ON ns.oid = cls.relnamespace WHERE ns.nspname = 'public' AND cls.relkind IN ('r', 'p') ORDER BY relname`,
    )
  ).rows;
  const tableNames = tableRows.map((row) => row.table_name);
  validatePublicTables(tableNames);
  const columnRows = (
    await client.query(
      `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = 'public' ORDER BY table_name, ordinal_position`,
    )
  ).rows;
  const columns = Object.fromEntries(
    Object.keys(EXPECTED_COLUMNS).map((tableName) => [
      tableName,
      columnRows.filter((row) => row.table_name === tableName),
    ]),
  );
  const constraintRows = (
    await client.query(
      `SELECT conname, con.contype FROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid JOIN pg_catalog.pg_namespace ns ON ns.oid = rel.relnamespace WHERE ns.nspname = 'public' AND con.contype IN ('p', 'u', 'c') ORDER BY conname`,
    )
  ).rows;
  const constraintNames = constraintRows.map((row) => row.conname);
  const indexRows = (
    await client.query(
      `SELECT indexname FROM pg_catalog.pg_indexes WHERE schemaname = 'public' ORDER BY indexname`,
    )
  ).rows.filter((row) => !constraintNames.includes(row.indexname));
  const foreignKeys = (
    await client.query(
      `SELECT con.conname AS name, con.confdeltype AS delete_action, target.relname AS foreign_table, array_to_string(ARRAY(SELECT att.attname FROM unnest(con.confkey) WITH ORDINALITY keys(attnum, ordinality) JOIN pg_catalog.pg_attribute att ON att.attrelid = con.confrelid AND att.attnum = keys.attnum ORDER BY keys.ordinality), ',') AS foreign_columns FROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid JOIN pg_catalog.pg_class target ON target.oid = con.confrelid JOIN pg_catalog.pg_namespace ns ON ns.oid = rel.relnamespace WHERE ns.nspname = 'public' AND con.contype = 'f' ORDER BY con.conname`,
    )
  ).rows;
  validateSchemaSnapshot({
    columns,
    constraints: constraintNames,
    indexes: indexRows.map((row) => row.indexname),
    foreignKeys,
  });
  const rateLimitColumns = columns.rate_limit;
  validateRateLimitColumns(rateLimitColumns);
  const rateLimitConstraints = (
    await client.query(
      `SELECT CASE con.contype WHEN 'p' THEN 'primary' WHEN 'u' THEN 'unique' END AS constraint_type, array_agg(att.attname ORDER BY keys.ordinality) AS columns FROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid JOIN pg_catalog.pg_namespace ns ON ns.oid = rel.relnamespace CROSS JOIN LATERAL unnest(con.conkey) WITH ORDINALITY keys(attnum, ordinality) JOIN pg_catalog.pg_attribute att ON att.attrelid = rel.oid AND att.attnum = keys.attnum WHERE ns.nspname = 'public' AND rel.relname = 'rate_limit' AND con.contype IN ('p', 'u') GROUP BY con.oid, con.contype`,
    )
  ).rows;
  validateRateLimitConstraints(rateLimitConstraints);
  const forbidden = await client.query(
    `SELECT to_regclass('public.tutor_request_admissions') IS NULL AND to_regclass('public.tutor_student_quota_windows') IS NULL AND to_regclass('public.tutor_application_quota_windows') IS NULL AS absent`,
  );
  if (forbidden.rows[0]?.absent !== true) fail("Tutor admission tables are present");
}

async function createFilteredDirectory(local) {
  const directory = await mkdtemp(join(tmpdir(), "saarthi-m8-qa-"));
  try {
    assertNoForbiddenMigration(local.migrations);
    await mkdir(join(directory, "meta"));
    for (const migration of local.migrations) {
      const source = join(migrationsRoot, `${migration.tag}.sql`);
      await cp(source, join(directory, `${migration.tag}.sql`));
    }
    const journal = { version: "7", dialect: "postgresql", entries: local.entries };
    await writeFile(
      join(directory, "meta/_journal.json"),
      JSON.stringify(journal, null, 2),
    );
    return directory;
  } catch (error) {
    await removeOwnedDirectory(directory);
    throw error;
  }
}

export async function main(argv = process.argv.slice(2), env = process.env) {
  const args = parseArgs(argv);
  if (args.help) {
    console.log(
      "Requires --expected-database neondb --expected-schema public --expected-hostname <direct-host>; add --execute to apply 0000-0004.",
    );
    return;
  }
  if (!env.DATABASE_MIGRATION_URL)
    fail("DATABASE_MIGRATION_URL is not available to this process");
  validateConnectionUrl(env.DATABASE_MIGRATION_URL, args);
  const local = await readLocalMigrations();
  const lockKey = 2_147_480_005;
  let filteredDirectory;
  let client;
  let lockHeld = false;
  try {
    filteredDirectory = await createFilteredDirectory(local);
    client = new pg.Client({
      connectionString: env.DATABASE_MIGRATION_URL,
      connectionTimeoutMillis: 12_000,
      enableChannelBinding: true,
    });
    await client.connect();
    const lock = await querySingle(
      client,
      "SELECT pg_try_advisory_lock($1::integer) AS acquired",
      [lockKey],
    );
    validateAdvisoryLock(lock);
    lockHeld = true;
    await preflight(client, args);
    if (!args.execute) {
      console.log("PREVIEW ONLY: no migration was executed.");
      return;
    }
    await migrate(drizzle({ client }), { migrationsFolder: filteredDirectory });
    await postflight(client, local);
    console.log(
      "QA BOOTSTRAP PASSED: migrations 0000-0004 verified; migration 0005 excluded.",
    );
  } finally {
    try {
      if (lockHeld && client)
        await client.query("SELECT pg_advisory_unlock($1::integer)", [lockKey]);
    } finally {
      try {
        if (client) await client.end();
      } finally {
        if (filteredDirectory) await removeOwnedDirectory(filteredDirectory);
      }
    }
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  main().catch((error) => {
    console.error(
      error instanceof Error && error.message.startsWith("QA BOOTSTRAP FAILED:")
        ? error.message
        : `QA BOOTSTRAP STOPPED: ${sanitizeError(error)}`,
    );
    process.exitCode = 1;
  });
}
