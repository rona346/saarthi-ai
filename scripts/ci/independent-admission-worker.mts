import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";

// The worker is launched by the CI harness, outside Next.js. Stub only the
// server-only marker so the real repository can be exercised in Node.
const require = createRequire(import.meta.url);
const moduleLoader = require("node:module") as {
  _load: (request: string, parent: unknown, isMain: boolean) => unknown;
};
const originalLoad = moduleLoader._load;
moduleLoader._load = function load(request, parent, isMain) {
  if (request === "server-only") return {};
  return originalLoad.call(this, request, parent, isMain);
};

const [{ createTutorAdmissionRepository }, schemaModule] = await Promise.all([
  import("../../src/server/tutor/admission"),
  import("../../src/server/db/schema/index"),
]);

const pool = new Pool({ connectionString: process.env.CI_ADMISSION_DATABASE_URL });
const db = drizzle({ client: pool, schema: schemaModule });
const repository = createTutorAdmissionRepository(db);
const policy = {
  studentDailyLimit: Number(process.env.CI_STUDENT_LIMIT),
  applicationDailyLimit: Number(process.env.CI_APPLICATION_LIMIT),
  admissionLeaseMs: 300_000,
  dispatchDeadlineMs: 12_000,
};

const send = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);
const backend = await pool.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
send({ type: "ready", pid: process.pid, backendPid: backend.rows[0]?.pid });

const input = createInterface({ input: process.stdin });
for await (const line of input) {
  const message = JSON.parse(line) as {
    type: "arm" | "go" | "run" | "stop";
    operation?: string;
    ownerId?: string;
    requestId?: string;
    limit?: number;
  };
  if (message.type === "arm") {
    send({ type: "armed", pid: process.pid });
    continue;
  }
  if (message.type === "go") {
    send({ type: "go", pid: process.pid });
    continue;
  }
  if (message.type === "stop") break;
  if (message.type !== "run") continue;
  try {
    let value: unknown;
    if (message.operation === "admit") {
      value = await repository.admit(message.ownerId!, message.requestId!, policy);
    } else if (message.operation === "claim") {
      value = await repository.claimDispatch(
        message.ownerId!,
        message.requestId!,
        policy,
      );
    } else if (message.operation === "admit-claim") {
      const admission = await repository.admit(
        message.ownerId!,
        message.requestId!,
        policy,
      );
      value = {
        admission,
        claimed:
          admission.kind === "accepted"
            ? await repository.claimDispatch(
                message.ownerId!,
                message.requestId!,
                policy,
              )
            : false,
      };
    } else if (message.operation === "recover") {
      value = await repository.recoverExpiredDispatches(message.limit ?? 10);
    } else if (message.operation === "interrupt") {
      await pool.end();
      try {
        value = await repository.admit(message.ownerId!, message.requestId!, policy);
      } catch {
        value = { interrupted: true };
      }
    } else {
      throw new Error("unknown worker operation");
    }
    send({ type: "done", pid: process.pid, value });
  } catch {
    send({ type: "error", pid: process.pid });
  }
}

await pool.end().catch(() => undefined);
