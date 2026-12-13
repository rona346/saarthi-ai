import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import type { TutorTransport } from "../../src/server/tutor/provider";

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

const [
  { createTutorAdmissionRepository },
  schemaModule,
  { createTutorExplanationService },
] = await Promise.all([
  import("../../src/server/tutor/admission"),
  import("../../src/server/db/schema/index"),
  import("../../src/server/tutor/service"),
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
const tutorOwner = process.env.CI_TUTOR_OWNER ?? "ci-admission-owner-a";
const tutorContext = {
  ok: true as const,
  ownerId: tutorOwner,
  goalSlug: "frontend-developer",
  context: {
    basis: "saved-goal-skill" as const,
    skillSlug: "html",
    skillLabel: "HTML",
    objective: "Study HTML for the synthetic CI Tutor scenario.",
  },
};

const send = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);
const pendingProvider = new Map<string, (error: Error) => void>();
let activeProviderRequest: string | undefined;
const transport: TutorTransport = async () => {
  if (!activeProviderRequest) throw new Error("provider request is not active");
  const requestId = activeProviderRequest;
  send({ type: "provider-dispatch", requestId });
  return new Promise<Response>((_resolve, reject) => {
    pendingProvider.set(requestId, reject);
  });
};
const tutorService = createTutorExplanationService({
  env: {
    TUTOR_ENABLED: "true",
    TUTOR_PRIMARY_PROVIDER: "openrouter",
    OPENROUTER_API_KEY: "synthetic-ci-provider-key",
    OPENROUTER_MODEL: "fixture/tutor",
    TUTOR_STUDENT_DAILY_LIMIT: String(process.env.CI_STUDENT_LIMIT),
    TUTOR_APPLICATION_DAILY_LIMIT: String(process.env.CI_APPLICATION_LIMIT),
    TUTOR_ADMISSION_LEASE_MS: "300000",
    TUTOR_DISPATCH_DEADLINE_MS: "12000",
  },
  transport,
  admission: repository,
  studentResolver: async () => ({ id: tutorOwner, name: "Synthetic CI Student" }),
  contextResolver: async () => tutorContext,
});

function handleProviderResult(message: { requestId?: string; outcome?: string }) {
  if (message.outcome !== "uncertain" || !message.requestId) return;
  const reject = pendingProvider.get(message.requestId);
  if (!reject) return;
  pendingProvider.delete(message.requestId);
  reject(new Error("synthetic uncertain provider transport"));
}

let releaseReady = false;
async function runOperation(message: {
  operation?: string;
  ownerId?: string;
  requestId?: string;
  limit?: number;
}) {
  if (!releaseReady) {
    send({ type: "error", pid: process.pid });
    return;
  }
  releaseReady = false;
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
    } else if (message.operation === "service") {
      activeProviderRequest = message.requestId;
      const response = await tutorService({
        version: 1,
        requestId: message.requestId!,
        operation: "explain",
        target: { kind: "skill", skillSlug: "html" },
        language: "en",
        question: "Why use semantic HTML?",
      });
      value = response.ok
        ? { ok: true }
        : { ok: false, errorCode: response.error.code };
    } else {
      throw new Error("unknown worker operation");
    }
    send({ type: "done", pid: process.pid, value });
  } catch {
    send({ type: "error", pid: process.pid });
  } finally {
    activeProviderRequest = undefined;
  }
}

const input = createInterface({ input: process.stdin });
for await (const line of input) {
  const message = JSON.parse(line) as {
    type: "arm" | "go" | "run" | "stop" | "provider-result";
    operation?: string;
    ownerId?: string;
    requestId?: string;
    limit?: number;
    outcome?: string;
  };
  if (message.type === "provider-result") {
    handleProviderResult(message);
    continue;
  }
  if (message.type === "arm") {
    releaseReady = false;
    send({ type: "armed", pid: process.pid });
    continue;
  }
  if (message.type === "go") {
    // Acknowledge release readiness, but do not start database work until the
    // parent has received this acknowledgement from every worker.
    releaseReady = true;
    send({ type: "go", pid: process.pid });
    continue;
  }
  if (message.type === "stop") break;
  if (message.type === "run") void runOperation(message);
}

await pool.end().catch(() => undefined);
