import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import os from "node:os";
import path from "node:path";
import {
  createMigrationSnapshot,
  cleanupMigrationResources,
  expectedCatalogFromManifest,
  loadMigrationManifest,
  validateCatalog,
  validateEmptyCatalog,
  validateJournalRows,
  validateJournalStructure,
  validateUnexpectedSchemaObjects,
  runMigrationLifecycle,
} from "./migration-integrity.mjs";

const connectionString = process.env.CI_ADMISSION_DATABASE_URL;
if (!connectionString) throw new Error("CI_ADMISSION_DATABASE_URL is required");
if (process.env.GITHUB_ACTIONS !== "true")
  throw new Error("This migration preparation script is CI-only");

let connection;
try {
  connection = new URL(connectionString);
} catch {
  throw new Error("CI_ADMISSION_DATABASE_URL is not a valid PostgreSQL URL");
}
if (
  !["postgres:", "postgresql:"].includes(connection.protocol) ||
  connection.hostname !== "127.0.0.1" ||
  connection.port !== "5432" ||
  !connection.username ||
  !connection.password ||
  connection.pathname !== "/saarthi_ci" ||
  connection.search ||
  connection.hash
)
  throw new Error("CI_ADMISSION_DATABASE_URL does not match the disposable CI service");

async function readExistingJournal(client) {
  const relations = await client.query(`
    SELECT n.nspname AS schema, c.relname AS name, c.relkind
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname IN ('public', 'drizzle') AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
  `);
  validateEmptyCatalog(relations.rows.filter((row) => row.schema === "public"));
  const drizzleRelations = relations.rows.filter(
    (row) => row.schema === "drizzle" && row.name !== "__drizzle_migrations",
  );
  const journalRelation = relations.rows.find(
    (row) => row.schema === "drizzle" && row.name === "__drizzle_migrations",
  );
  validateUnexpectedSchemaObjects(
    drizzleRelations.filter((row) => row.name !== "__drizzle_migrations_id_seq"),
    "drizzle schema contains unexpected objects",
  );
  if (drizzleRelations.length && !journalRelation)
    throw new Error("drizzle sequence exists without its migration journal");
  const routines = await client.query(`
    SELECT n.nspname AS schema, p.oid
    FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'drizzle')
  `);
  validateUnexpectedSchemaObjects(
    routines.rows,
    "target schema contains unexpected routines",
  );
  const types = await client.query(`
    SELECT n.nspname AS schema, t.typname
    FROM pg_catalog.pg_type t
    JOIN pg_catalog.pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname IN ('public', 'drizzle') AND t.typtype IN ('e', 'd', 'c')
      AND t.typname <> '__drizzle_migrations'
  `);
  validateUnexpectedSchemaObjects(
    types.rows,
    "target schema contains unexpected user-defined types",
  );
  if (!journalRelation) return;
  const columns = await client.query(`
    SELECT column_name AS name, data_type AS "dataType", is_nullable AS nullable
    FROM information_schema.columns
    WHERE table_schema = 'drizzle' AND table_name = '__drizzle_migrations'
    ORDER BY ordinal_position
  `);
  const primaryKeys = await client.query(`
    SELECT a.attname AS name
    FROM pg_catalog.pg_constraint con
    JOIN pg_catalog.pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY(con.conkey)
    WHERE con.conrelid = 'drizzle.__drizzle_migrations'::regclass AND con.contype = 'p'
    ORDER BY array_position(con.conkey, a.attnum)
  `);
  const sequences = await client.query(`
    SELECT seq.relname AS name
    FROM pg_catalog.pg_class seq
    JOIN pg_catalog.pg_namespace ns ON ns.oid = seq.relnamespace
    JOIN pg_catalog.pg_depend dep ON dep.objid = seq.oid AND dep.deptype = 'a'
    WHERE ns.nspname = 'drizzle' AND seq.relkind = 'S'
      AND dep.refobjid = 'drizzle.__drizzle_migrations'::regclass AND dep.refobjsubid = 1
  `);
  validateJournalStructure({
    columns: columns.rows,
    primaryKeys: primaryKeys.rows.map((row) => row.name),
    sequences: sequences.rows.map((row) => row.name),
  });
  const rows = await client.query(
    `SELECT hash, created_at FROM drizzle.__drizzle_migrations`,
  );
  if (rows.rows.length)
    throw new Error("disposable database has pre-existing migrations");
}

async function readCatalog(client) {
  const objects = await client.query(`
    SELECT c.relname AS name
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
  `);
  const tables = await client.query(`
    SELECT c.relname AS table_name
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  `);
  const columns = await client.query(`
    SELECT c.relname AS table_name, a.attname AS name,
           format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS not_null,
           pg_get_expr(d.adbin, d.adrelid, true) AS default_expression
    FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    LEFT JOIN pg_catalog.pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY c.relname, a.attnum
  `);
  const constraints = await client.query(`
    SELECT con.conname AS name, rel.relname AS table_name, con.contype,
           pg_get_constraintdef(con.oid, true) AS definition,
           con.condeferrable AS deferrable, con.condeferred AS initially_deferred,
           CASE con.confmatchtype WHEN 'f' THEN 'full' WHEN 'p' THEN 'partial' ELSE 'simple' END AS match_type,
           CASE con.confdeltype WHEN 'c' THEN 'cascade' WHEN 'r' THEN 'restrict' WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default' ELSE 'no action' END AS on_delete,
           CASE con.confupdtype WHEN 'c' THEN 'cascade' WHEN 'r' THEN 'restrict' WHEN 'n' THEN 'set null' WHEN 'd' THEN 'set default' ELSE 'no action' END AS on_update,
           ref_ns.nspname AS referenced_schema, ref.relname AS referenced_table,
           (SELECT array_agg(src.attname::text ORDER BY key.ord) FROM unnest(con.conkey) WITH ORDINALITY AS key(attnum, ord) JOIN pg_catalog.pg_attribute src ON src.attrelid = con.conrelid AND src.attnum = key.attnum) AS source_columns,
           (SELECT array_agg(dst.attname::text ORDER BY key.ord) FROM unnest(con.confkey) WITH ORDINALITY AS key(attnum, ord) JOIN pg_catalog.pg_attribute dst ON dst.attrelid = con.confrelid AND dst.attnum = key.attnum) AS referenced_columns
    FROM pg_catalog.pg_constraint con JOIN pg_catalog.pg_class rel ON rel.oid = con.conrelid
    JOIN pg_catalog.pg_namespace ns ON ns.oid = rel.relnamespace LEFT JOIN pg_catalog.pg_class ref ON ref.oid = con.confrelid
    LEFT JOIN pg_catalog.pg_namespace ref_ns ON ref_ns.oid = ref.relnamespace
    WHERE ns.nspname = 'public' AND con.contype IN ('p', 'u', 'c', 'f')
  `);
  const indexes = await client.query(`
    SELECT idx.relname AS name, table_rel.relname AS table_name, i.indisunique AS unique,
           am.amname AS method, pg_get_indexdef(idx.oid, 0, true) AS definition,
           COALESCE(pg_get_expr(i.indpred, i.indrelid, true), '') AS predicate,
           COALESCE((SELECT jsonb_agg(jsonb_build_object('value', pg_get_indexdef(idx.oid, positions.ord, true), 'included', positions.ord > i.indnkeyatts) ORDER BY positions.ord) FROM generate_series(1, i.indnatts) AS positions(ord)), '[]'::jsonb) AS index_columns
    FROM pg_catalog.pg_class idx JOIN pg_catalog.pg_namespace ns ON ns.oid = idx.relnamespace
    JOIN pg_catalog.pg_index i ON i.indexrelid = idx.oid JOIN pg_catalog.pg_class table_rel ON table_rel.oid = i.indrelid
    JOIN pg_catalog.pg_am am ON am.oid = idx.relam
    WHERE ns.nspname = 'public' AND idx.relkind = 'i'
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_constraint con WHERE con.conindid = idx.oid)
  `);
  const groupedColumns = Object.groupBy(columns.rows, (column) => column.table_name);
  return {
    objects: objects.rows.map((row) => row.name),
    tables: tables.rows.map((row) => row.table_name),
    columns: Object.fromEntries(
      Object.entries(groupedColumns).map(([table, rows]) => [
        table,
        rows.map((row) => ({
          name: row.name,
          type: row.type,
          notNull: row.not_null,
          defaultExpression: row.default_expression ?? "",
        })),
      ]),
    ),
    constraints: constraints.rows.map((row) => ({
      name: row.name,
      table: row.table_name,
      type:
        { p: "primary key", u: "unique", c: "check", f: "foreign key" }[row.contype] ??
        row.contype,
      definition: row.definition,
      deferrable: row.deferrable,
      initiallyDeferred: row.initially_deferred,
    })),
    foreignKeys: constraints.rows
      .filter((row) => row.contype === "f")
      .map((row) => ({
        name: row.name,
        table: row.table_name,
        referencedSchema: row.referenced_schema,
        sourceColumns: row.source_columns,
        referencedTable: row.referenced_table,
        referencedColumns: row.referenced_columns,
        onDelete: row.on_delete,
        onUpdate: row.on_update,
        matchType: row.match_type,
        deferrable: row.deferrable,
        initiallyDeferred: row.initially_deferred,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    indexes: indexes.rows.map((row) => ({
      name: row.name,
      table: row.table_name,
      unique: row.unique,
      method: row.method,
      definition: row.definition,
      predicate: row.predicate,
      columns: (row.index_columns ?? [])
        .filter((column) => !column.included)
        .map((column) => column.value),
      includedColumns: (row.index_columns ?? [])
        .filter((column) => column.included)
        .map((column) => column.value),
    })),
  };
}

async function main() {
  let client;
  let snapshot;
  await runMigrationLifecycle(
    async () => {
      const manifest = await loadMigrationManifest(process.cwd());
      const expectedCatalog = expectedCatalogFromManifest(manifest);
      snapshot = await createMigrationSnapshot(os.tmpdir(), manifest);
      client = new Client({ connectionString, connectionTimeoutMillis: 10000 });
      await client.connect();
      await readExistingJournal(client);
      const db = drizzle({ client });
      await migrate(db, { migrationsFolder: path.join(snapshot, "drizzle") });
      const journal = await client.query(
        `SELECT hash, created_at FROM drizzle.__drizzle_migrations ORDER BY created_at ASC`,
      );
      validateJournalRows(journal.rows, manifest);
      validateCatalog(await readCatalog(client), expectedCatalog);
    },
    (operationError) => cleanupMigrationResources(client, snapshot, operationError),
    () => console.log("migration manifest, journal and catalog verification passed"),
  );
}

main().catch((error) => {
  console.error(
    `migration preparation failed: ${error instanceof Error ? error.message : "unknown error"}`,
  );
  process.exitCode = 1;
});
