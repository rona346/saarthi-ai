import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const APPROVED_MIGRATIONS = [
  [
    "0000_identity",
    1796035995419,
    "cf8f7eb9bfcead29b618b0ee26d2fb761f72e526f07fc62b1083c2dcff5b7b0e",
  ],
  [
    "0001_student_onboarding",
    1796038663639,
    "e7e76fd17a6171f024d91889738ef16de4bafdaba5d51c185cd423a0585febd4",
  ],
  [
    "0002_frontend_diagnostic",
    1796040273430,
    "39cbbbb4cecc68200c137d8a2be41712161ea41ae95263845e618dd6f2ae4648",
  ],
  [
    "0003_roadmap_persistence",
    1796200609767,
    "fceeb6d3267d2e18fc05df6a96d174e671c902d5b10a7b3071e614980d47eee8",
  ],
  [
    "0004_auth_rate_limit",
    1796572900159,
    "9c9fbbd2e132eb435feff5c06b4ddd54da6c1f5a0d9fb618c37f7406f7f0a58d",
  ],
  [
    "0005_tutor_shared_admission",
    1796732286724,
    "4100923353bb620e5b667a4cb8d79e68b864704bd5142bc669fc854b98c16a44",
  ],
];

const migrationPattern = /^(\d{4}_[a-z0-9_]+)\.sql$/;
const hashSqlBytes = (bytes) => createHash("sha256").update(bytes).digest("hex");

function truncateIdentifier(value) {
  const bytes = Buffer.from(value, "utf8");
  return bytes.length <= 63 ? value : bytes.subarray(0, 63).toString("utf8");
}

function splitTopLevel(value, delimiter = ",") {
  const parts = [];
  let start = 0;
  let depth = 0;
  let quote = null;
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (quote) {
      if (char === quote && value[index + 1] === quote) index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === delimiter && depth === 0) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts.filter(Boolean);
}

function splitStatements(sql) {
  const statements = [];
  let start = 0;
  let quote = null;
  let depth = 0;
  for (let index = 0; index < sql.length; index += 1) {
    const char = sql[index];
    if (quote) {
      if (char === quote && sql[index + 1] === quote) index += 1;
      else if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (char === ";" && depth === 0) {
      statements.push(
        sql
          .slice(start, index)
          .replace(/--> statement-breakpoint/g, "")
          .trim(),
      );
      start = index + 1;
    }
  }
  const tail = sql
    .slice(start)
    .replace(/--> statement-breakpoint/g, "")
    .trim();
  if (tail) statements.push(tail);
  return statements;
}

function tokenize(value) {
  const tokens = [];
  for (let index = 0; index < value.length;) {
    if (/\s/.test(value[index])) {
      index += 1;
      continue;
    }
    const quote = value[index];
    if (quote === "'" || quote === '"') {
      let end = index + 1;
      for (; end < value.length; end += 1) {
        if (value[end] === quote && value[end + 1] === quote) end += 1;
        else if (value[end] === quote) {
          end += 1;
          break;
        }
      }
      tokens.push({
        kind: quote === "'" ? "string" : "identifier",
        value: value.slice(index, end),
      });
      index = end;
      continue;
    }
    const word = value.slice(index).match(/^[A-Za-z_][A-Za-z0-9_$]*/)?.[0];
    if (word) {
      tokens.push({ kind: "word", value: word.toLowerCase() });
      index += word.length;
      continue;
    }
    const number = value.slice(index).match(/^(?:\d+(?:\.\d+)?)/)?.[0];
    if (number) {
      tokens.push({ kind: "number", value: number });
      index += number.length;
      continue;
    }
    tokens.push({ kind: "punctuation", value: value[index] });
    index += 1;
  }
  return tokens;
}

function canonicalSql(value, tableName) {
  const tokens = tokenize(String(value));
  const filtered = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (
      token.kind === "string" &&
      tokens[index + 1]?.value === ":" &&
      tokens[index + 2]?.value === ":" &&
      tokens[index + 3]?.kind === "word" &&
      tokens[index + 3].value === "text"
    )
      index += 3;
    filtered.push(token);
  }
  const result = [];
  for (let index = 0; index < filtered.length; index += 1) {
    const token = filtered[index];
    if (
      tableName &&
      (token.kind === "word" || token.kind === "identifier") &&
      token.value.replace(/^"|"$/g, "") === tableName &&
      filtered[index + 1]?.value === "."
    ) {
      index += 1;
      continue;
    }
    result.push(token);
  }
  let output = result
    .map((token) => {
      if (token.kind !== "identifier") return token.value;
      const identifier = token.value.slice(1, -1);
      return /^[a-z_][a-z0-9_$]*$/.test(identifier) ? identifier : token.value;
    })
    .join(" ")
    .replace(/\s+([(),.\[\]])/g, "$1")
    .replace(/([.(\[])\s+/g, "$1")
    .replace(/\s*::\s*/g, "::");
  output = output.replace(
    /\bin\s*\(('(?:''|[^'])*'(?:\s*,\s*'(?:''|[^'])*')*)\)/gi,
    "= any ( array[$1] )",
  );
  output = output
    .replace(/\b(any|array)\s+\(/g, "$1(")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")");
  output = output.replace(/\s+on delete no action\b|\s+on update no action\b/g, "");
  return output.trim();
}

const normalizeSql = (value) => canonicalSql(value);
const normalizeType = (value) => {
  const type = String(value ?? "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*\(\s*(\d+)\s*\)/, "($1)")
    .trim();
  const varchar = type.replace(/^character varying(?=\(|$)/, "varchar");
  const timestampWithZone = varchar.match(/^timestamp(?:\((\d+)\))? with time zone$/);
  if (timestampWithZone)
    return timestampWithZone[1]
      ? `timestamptz(${timestampWithZone[1]})`
      : "timestamptz";
  const timestampWithoutZone = varchar.match(
    /^timestamp(?:\((\d+)\))? without time zone$/,
  );
  if (timestampWithoutZone)
    return timestampWithoutZone[1]
      ? `timestamp(${timestampWithoutZone[1]})`
      : "timestamp";
  return varchar.replace(/^double precision$/, "float8");
};

function assertJournalShape(journal) {
  if (!journal || journal.version !== "7" || journal.dialect !== "postgresql")
    throw new Error("migration journal metadata is incompatible");
  if (
    !Array.isArray(journal.entries) ||
    journal.entries.length !== APPROVED_MIGRATIONS.length
  )
    throw new Error("migration journal must contain exactly six entries");
  journal.entries.forEach((entry, index) => {
    const [tag, when] = APPROVED_MIGRATIONS[index];
    if (
      entry.idx !== index ||
      entry.version !== "7" ||
      entry.tag !== tag ||
      entry.when !== when ||
      entry.breakpoints !== true
    )
      throw new Error(`migration journal entry ${index} is invalid`);
  });
}

export async function loadMigrationManifest(root) {
  const drizzleDir = path.join(root, "drizzle");
  const journalBytes = await readFile(path.join(drizzleDir, "meta", "_journal.json"));
  assertJournalShape(JSON.parse(journalBytes.toString("utf8")));
  const names = (await readdir(drizzleDir)).filter((name) =>
    migrationPattern.test(name),
  );
  const expectedNames = APPROVED_MIGRATIONS.map(([tag]) => `${tag}.sql`);
  if (
    names.length !== expectedNames.length ||
    names.some((name) => !expectedNames.includes(name))
  )
    throw new Error("migration directory contains an unexpected or missing migration");
  const entries = [];
  for (const [tag, when, expectedHash] of APPROVED_MIGRATIONS) {
    const bytes = await readFile(path.join(drizzleDir, `${tag}.sql`));
    const hash = hashSqlBytes(bytes);
    if (hash !== expectedHash) throw new Error(`migration SQL hash differs for ${tag}`);
    entries.push({ tag, when, hash, bytes, sql: bytes.toString("utf8") });
  }
  entries.entries = entries;
  entries.journalBytes = journalBytes;
  return entries;
}

export async function createMigrationSnapshot(parent, manifest) {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const snapshot = await mkdtemp(path.join(parent, "saarthi-migrations-"));
  try {
    await mkdir(path.join(snapshot, "drizzle", "meta"), { recursive: true });
    await writeFile(
      path.join(snapshot, "drizzle", "meta", "_journal.json"),
      manifest.journalBytes,
    );
    for (const entry of manifest.entries)
      await writeFile(path.join(snapshot, "drizzle", `${entry.tag}.sql`), entry.bytes);
    const copied = await loadMigrationManifest(snapshot);
    if (
      copied.entries.some((entry, index) => entry.hash !== manifest.entries[index].hash)
    )
      throw new Error("validated migration snapshot hash differs");
    return snapshot;
  } catch (error) {
    await rm(snapshot, { recursive: true, force: true });
    throw error;
  }
}

export function validateJournalRows(rows, manifest) {
  const entries = Array.isArray(manifest) ? manifest : manifest.entries;
  if (!Array.isArray(rows) || rows.length !== entries.length)
    throw new Error("database migration journal count differs from manifest");
  rows.forEach((row, index) => {
    const expected = entries[index];
    const createdAt = Number(row.created_at);
    if (
      row.hash !== expected.hash ||
      !Number.isSafeInteger(createdAt) ||
      createdAt !== expected.when
    )
      throw new Error(
        `database migration journal entry ${index} differs from manifest`,
      );
  });
  return true;
}

export function validateEmptyCatalog(objects) {
  if (!Array.isArray(objects) || objects.length !== 0)
    throw new Error("disposable database has pre-existing schema objects");
  return true;
}

export function validateUnexpectedSchemaObjects(objects, message) {
  if (Array.isArray(objects) && objects.length === 0) return true;
  throw new Error(message);
}

export function validateJournalStructure(info) {
  const columns = [
    { name: "id", dataType: "integer", nullable: "NO" },
    { name: "hash", dataType: "text", nullable: "YES" },
    { name: "created_at", dataType: "bigint", nullable: "YES" },
  ];
  if (JSON.stringify(info?.columns) !== JSON.stringify(columns))
    throw new Error("drizzle migration journal table shape differs");
  if (JSON.stringify(info.primaryKeys) !== JSON.stringify(["id"]))
    throw new Error("drizzle migration journal primary key differs");
  if (
    JSON.stringify(info.sequences) !== JSON.stringify(["__drizzle_migrations_id_seq"])
  )
    throw new Error("drizzle migration journal sequence ownership differs");
  return true;
}

export async function closeClientWithTimeout(client, timeoutMs = 5000) {
  if (!client) return;
  await Promise.race([
    client.end(),
    new Promise((resolve) => setTimeout(resolve, timeoutMs)),
  ]);
}

function parseType(definition) {
  return (
    definition.match(
      /^(uuid|text|jsonb|integer|smallint|bigint|boolean|double precision|character varying(?:\s*\(\s*\d+\s*\))?|varchar(?:\s*\(\s*\d+\s*\))?|timestamp(?:\s*\(\s*\d+\s*\))?(?:\s+with(?:out)?\s+time\s+zone)?)/i,
    )?.[1] ?? ""
  );
}

function findKeyword(value, keyword, start = 0) {
  let quote = null;
  for (let index = start; index < value.length; index += 1) {
    if (quote) {
      if (value[index] === quote && value[index + 1] === quote) index += 1;
      else if (value[index] === quote) quote = null;
      continue;
    }
    if (value[index] === "'" || value[index] === '"') {
      quote = value[index];
      continue;
    }
    const match = value.slice(index).match(/^[A-Za-z_][A-Za-z0-9_$]*/)?.[0];
    if (match) {
      if (match.toLowerCase() === keyword.toLowerCase()) return index;
      index += match.length - 1;
    }
  }
  return -1;
}

function parseColumn(name, definition) {
  const type = parseType(definition);
  const defaultAt = findKeyword(definition, "default");
  let defaultExpression = "";
  if (defaultAt >= 0) {
    const end =
      ["not", "primary", "unique", "check"]
        .map((keyword) => findKeyword(definition, keyword, defaultAt + 7))
        .filter((position) => position >= 0)
        .sort((a, b) => a - b)[0] ?? definition.length;
    defaultExpression = definition.slice(defaultAt + 7, end).trim();
  }
  return {
    name,
    type: normalizeType(type),
    notNull: /\bNOT\s+NULL\b/i.test(definition),
    defaultExpression: canonicalSql(defaultExpression),
  };
}

function parseConstraint(table, name, definition) {
  const type =
    /^(PRIMARY KEY|UNIQUE|CHECK|FOREIGN KEY)/i.exec(definition)?.[1]?.toLowerCase() ??
    "";
  const notDeferrable = /\bNOT\s+DEFERRABLE\b/i.test(definition);
  return {
    name: truncateIdentifier(name),
    table,
    type,
    definition: canonicalSql(definition, table),
    deferrable: !notDeferrable && /\bDEFERRABLE\b/i.test(definition),
    initiallyDeferred: /\bINITIALLY\s+DEFERRED\b/i.test(definition),
  };
}

function parseForeignKey(table, name, definition) {
  const match = definition.match(
    /FOREIGN KEY\s*\(([^)]+)\)\s*REFERENCES\s+(?:("?[A-Za-z0-9_]+"?)\.)?("?[A-Za-z0-9_]+"?)\s*\(([^)]+)\)([\s\S]*)/i,
  );
  if (!match) throw new Error(`cannot parse foreign key ${name}`);
  const actions = match[5];
  const action = (kind) =>
    actions
      .match(
        new RegExp(
          `${kind}\\s+([a-z ]+?)(?=\\s+ON |\\s+MATCH|\\s+DEFERRABLE|\\s+NOT|$)`,
          "i",
        ),
      )?.[1]
      ?.trim()
      .toLowerCase() ?? "no action";
  return {
    name: truncateIdentifier(name),
    table,
    sourceColumns: match[1]
      .split(",")
      .map((value) => value.trim().replace(/^"|"$/g, "")),
    referencedSchema: (match[2] ?? "public").replace(/^"|"$/g, ""),
    referencedTable: match[3].replace(/^"|"$/g, ""),
    referencedColumns: match[4]
      .split(",")
      .map((value) => value.trim().replace(/^"|"$/g, "")),
    onDelete: action("ON DELETE"),
    onUpdate: action("ON UPDATE"),
    matchType:
      actions.match(/MATCH\s+(full|partial|simple)/i)?.[1]?.toLowerCase() ?? "simple",
    deferrable:
      /\bDEFERRABLE\b/i.test(actions) && !/\bNOT\s+DEFERRABLE\b/i.test(actions),
    initiallyDeferred: /\bINITIALLY\s+DEFERRED\b/i.test(actions),
  };
}

function parseIndex(statement) {
  const match = statement.match(
    /^CREATE\s+(UNIQUE\s+)?INDEX\s+"([^"]+)"\s+ON\s+"([^"]+)"\s+USING\s+([A-Za-z0-9_]+)\s*/i,
  );
  if (!match) throw new Error("cannot parse index");
  const open = statement.indexOf("(", match[0].length);
  let depth = 0;
  let close = -1;
  for (let index = open; index < statement.length; index += 1) {
    if (statement[index] === "(") depth += 1;
    else if (statement[index] === ")" && --depth === 0) {
      close = index;
      break;
    }
  }
  const columns = splitTopLevel(statement.slice(open + 1, close)).map((value) =>
    canonicalSql(value),
  );
  const after = statement.slice(close + 1);
  const includeMatch = after.match(/\bINCLUDE\s*\(([^)]+)\)/i);
  const predicate = after.match(/\bWHERE\s+([\s\S]*)$/i)?.[1] ?? "";
  return {
    name: truncateIdentifier(match[2]),
    table: match[3],
    unique: Boolean(match[1]),
    method: match[4].toLowerCase(),
    columns,
    includedColumns: includeMatch
      ? splitTopLevel(includeMatch[1]).map((value) => canonicalSql(value))
      : [],
    definition: canonicalSql(statement, match[3]),
    predicate: canonicalSql(predicate, match[3]),
  };
}

export function expectedCatalogFromManifest(manifest) {
  const entries = Array.isArray(manifest) ? manifest : manifest.entries;
  const tables = new Map();
  const constraints = new Map();
  const foreignKeys = new Map();
  const indexes = new Map();
  for (const migration of entries) {
    for (const statement of splitStatements(migration.sql)) {
      const tableMatch = statement.match(/^CREATE TABLE\s+"([^"]+)"\s*\(([\s\S]*)\)$/i);
      if (tableMatch) {
        const table = tableMatch[1];
        const columns = [];
        for (const part of splitTopLevel(tableMatch[2])) {
          const columnMatch = part.match(/^"([^"]+)"\s+([\s\S]*)$/);
          if (columnMatch) {
            const column = parseColumn(columnMatch[1], columnMatch[2]);
            columns.push(column);
            if (/\bPRIMARY\s+KEY\b/i.test(columnMatch[2]))
              constraints.set(
                `${table}_pkey`,
                parseConstraint(
                  table,
                  `${table}_pkey`,
                  `PRIMARY KEY (${columnMatch[1]})`,
                ),
              );
            if (/\bUNIQUE\b/i.test(columnMatch[2]))
              constraints.set(
                `${table}_${columnMatch[1]}_unique`,
                parseConstraint(
                  table,
                  `${table}_${columnMatch[1]}_unique`,
                  `UNIQUE (${columnMatch[1]})`,
                ),
              );
          } else {
            const constraintMatch = part.match(/^CONSTRAINT\s+"([^"]+)"\s+([\s\S]*)$/i);
            if (!constraintMatch)
              throw new Error(`unrecognized table definition in ${table}`);
            const constraint = parseConstraint(
              table,
              constraintMatch[1],
              constraintMatch[2],
            );
            constraints.set(constraint.name, constraint);
          }
        }
        tables.set(table, { name: table, columns });
        continue;
      }
      if (/^CREATE\s+(?:UNIQUE\s+)?INDEX/i.test(statement)) {
        const index = parseIndex(statement);
        indexes.set(index.name, index);
        continue;
      }
      const foreignKey = statement.match(
        /^ALTER TABLE\s+"([^"]+)"\s+ADD CONSTRAINT\s+"([^"]+)"\s+([\s\S]*)$/i,
      );
      if (foreignKey) {
        const parsed = parseForeignKey(foreignKey[1], foreignKey[2], foreignKey[3]);
        foreignKeys.set(parsed.name, parsed);
        constraints.set(
          parsed.name,
          parseConstraint(parsed.table, parsed.name, foreignKey[3]),
        );
        continue;
      }
      if (
        !/^INSERT\s+INTO\s+(?:"public"\.)?"(?:career_roles|skills|assessment_versions|assessment_questions)"\s*\(/i.test(
          statement,
        )
      )
        throw new Error("unsupported migration statement in expected catalog");
    }
  }
  const named = [...constraints.values()];
  if (new Set(named.map(({ name }) => name)).size !== named.length)
    throw new Error("approved constraint names collide after PostgreSQL truncation");
  return {
    tables: [...tables.values()],
    constraints: named.sort((a, b) => a.name.localeCompare(b.name)),
    foreignKeys: [...foreignKeys.values()].sort((a, b) => a.name.localeCompare(b.name)),
    indexes: [...indexes.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

function compareArrays(actual, expected, message) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(message);
}

export function validateCatalog(catalog, expected) {
  compareArrays(
    [...catalog.tables].sort(),
    expected.tables.map(({ name }) => name).sort(),
    "database table catalog differs",
  );
  if (catalog.objects)
    compareArrays(
      [...catalog.objects].sort(),
      expected.tables.map(({ name }) => name).sort(),
      "database public object catalog differs",
    );
  for (const table of expected.tables) {
    const actualColumns = catalog.columns?.[table.name];
    if (!actualColumns || actualColumns.length !== table.columns.length)
      throw new Error(`column catalog differs for ${table.name}`);
    for (const expectedColumn of table.columns) {
      const actualColumn = actualColumns.find(
        ({ name }) => name === expectedColumn.name,
      );
      if (
        !actualColumn ||
        normalizeType(actualColumn.type) !== expectedColumn.type ||
        actualColumn.notNull !== expectedColumn.notNull ||
        canonicalSql(actualColumn.defaultExpression ?? "") !==
          expectedColumn.defaultExpression
      )
        throw new Error(
          `column catalog differs for ${table.name}.${expectedColumn.name}`,
        );
    }
  }
  const normalizeConstraint = (constraint) => ({
    ...constraint,
    definition: canonicalSql(constraint.definition, constraint.table),
  });
  compareArrays(
    (catalog.constraints ?? [])
      .map(normalizeConstraint)
      .sort((a, b) => a.name.localeCompare(b.name)),
    expected.constraints
      .map(normalizeConstraint)
      .sort((a, b) => a.name.localeCompare(b.name)),
    "database constraint catalog differs",
  );
  compareArrays(
    (catalog.foreignKeys ?? []).sort((a, b) => a.name.localeCompare(b.name)),
    expected.foreignKeys,
    "database foreign-key catalog differs",
  );
  const normalizeIndex = (index) => ({
    ...index,
    definition: canonicalSql(index.definition, index.table),
    predicate: canonicalSql(index.predicate ?? "", index.table),
    columns: (index.columns ?? []).map((value) => canonicalSql(value, index.table)),
    includedColumns: (index.includedColumns ?? []).map((value) =>
      canonicalSql(value, index.table),
    ),
  });
  compareArrays(
    (catalog.indexes ?? [])
      .map(normalizeIndex)
      .sort((a, b) => a.name.localeCompare(b.name)),
    expected.indexes.map(normalizeIndex).sort((a, b) => a.name.localeCompare(b.name)),
    "database index catalog differs",
  );
  return true;
}

export { hashSqlBytes, normalizeSql, normalizeType, truncateIdentifier };

export async function cleanupMigrationResources(
  client,
  snapshot,
  operationError,
  remove = rm,
) {
  let cleanupError;
  try {
    await closeClientWithTimeout(client);
  } catch (error) {
    cleanupError = error;
  }
  try {
    if (snapshot) await remove(snapshot, { recursive: true, force: true });
  } catch (error) {
    cleanupError ??= error;
  }
  if (cleanupError && !operationError) throw cleanupError;
}

export async function runMigrationLifecycle(execute, cleanup, onSuccess) {
  let operationError;
  try {
    await execute();
  } catch (error) {
    operationError = error;
    throw error;
  } finally {
    try {
      await cleanup(operationError);
    } catch (cleanupError) {
      if (!operationError) throw cleanupError;
    }
  }
  onSuccess();
}
