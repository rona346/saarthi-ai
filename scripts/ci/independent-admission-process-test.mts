import { randomUUID } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Pool } from "pg";

const connectionString = process.env.CI_ADMISSION_DATABASE_URL;
if (!connectionString) throw new Error("CI_ADMISSION_DATABASE_URL is required");

const worker = fileURLToPath(
  new URL("./independent-admission-worker.mts", import.meta.url),
);
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const ownerA = "ci-admission-owner-a";
const ownerB = "ci-admission-owner-b";
const pool = new Pool({ connectionString });

type Message = { type: string; pid?: number; backendPid?: number; value?: unknown };

class Child {
  readonly process: ChildProcessWithoutNullStreams;
  readonly messages: Message[] = [];
  private waiters: Array<{ type: string; resolve: (message: Message) => void }> = [];

  constructor(limits: { student: number; application: number }) {
    this.process = spawn(pnpm, ["exec", "tsx", worker], {
      env: {
        ...process.env,
        CI_ADMISSION_DATABASE_URL: connectionString,
        CI_STUDENT_LIMIT: String(limits.student),
        CI_APPLICATION_LIMIT: String(limits.application),
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let buffered = "";
    this.process.stdout.on("data", (chunk) => {
      buffered += String(chunk);
      for (;;) {
        const newline = buffered.indexOf("\n");
        if (newline < 0) break;
        const line = buffered.slice(0, newline).trim();
        buffered = buffered.slice(newline + 1);
        if (!line) continue;
        const message = JSON.parse(line) as Message;
        const waiterIndex = this.waiters.findIndex(
          (waiter) => waiter.type === message.type,
        );
        if (waiterIndex >= 0) {
          const [waiter] = this.waiters.splice(waiterIndex, 1);
          waiter?.resolve(message);
        } else {
          this.messages.push(message);
        }
      }
    });
    this.process.stderr.on("data", (chunk) => process.stderr.write(String(chunk)));
  }

  send(message: object) {
    this.process.stdin.write(`${JSON.stringify(message)}\n`);
  }

  next(type: string) {
    const index = this.messages.findIndex((message) => message.type === type);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
    return new Promise<Message>((resolve) => {
      this.waiters.push({ type, resolve });
    });
  }

  stop() {
    this.send({ type: "stop" });
    this.process.kill();
  }
}

const objectValue = (message: Message) => message.value as Record<string, unknown>;

async function reset() {
  await pool.query("DELETE FROM tutor_request_admissions");
  await pool.query("DELETE FROM tutor_student_quota_windows");
  await pool.query("DELETE FROM tutor_application_quota_windows");
}

async function seed() {
  for (const owner of [ownerA, ownerB]) {
    await pool.query(
      'INSERT INTO "user" (id, name, email) VALUES ($1, $1, $2) ON CONFLICT (id) DO NOTHING',
      [owner, `${owner}@example.test`],
    );
    await pool.query(
      `INSERT INTO student_profiles
       (user_id, education_level, program, academic_status, completed_step)
       VALUES ($1, 'undergraduate', 'Computer Science', 'year-1', 1)
       ON CONFLICT (user_id) DO NOTHING`,
      [owner],
    );
  }
}

async function race(
  operation: string,
  payload: Record<string, unknown>,
  limits = { student: 10, application: 10 },
) {
  const children = [new Child(limits), new Child(limits)];
  try {
    const ready = await Promise.all(children.map((child) => child.next("ready")));
    assert.notEqual(ready[0].backendPid, ready[1].backendPid);
    children.forEach((child) => child.send({ type: "arm" }));
    await Promise.all(children.map((child) => child.next("armed")));
    children.forEach((child, index) => {
      child.send({ type: "go" });
      const requestId = payload.requestId;
      const ownerId = payload.ownerId;
      child.send({
        type: "run",
        operation,
        ...payload,
        ...(Array.isArray(requestId) && { requestId: requestId[index] }),
        ...(Array.isArray(ownerId) && { ownerId: ownerId[index] }),
      });
    });
    return await Promise.all(children.map((child) => child.next("done")));
  } finally {
    children.forEach((child) => child.stop());
  }
}

async function status(requestId: string) {
  const result = await pool.query<{ status: string }>(
    "SELECT status FROM tutor_request_admissions WHERE request_id = $1",
    [requestId],
  );
  return result.rows[0]?.status;
}

async function main() {
  await seed();

  await reset();
  const duplicateId = randomUUID();
  const duplicate = await race("admit", { ownerId: ownerA, requestId: duplicateId });
  assert.deepEqual(duplicate.map((result) => objectValue(result).kind).sort(), [
    "accepted",
    "duplicate",
  ]);
  const duplicateQuota = await pool.query<{ accepted_count: number }>(
    "SELECT accepted_count FROM tutor_student_quota_windows",
  );
  assert.equal(duplicateQuota.rows[0]?.accepted_count, 1);

  await reset();
  const boundary = await race(
    "admit",
    { ownerId: ownerA, requestId: [randomUUID(), randomUUID()] },
    { student: 1, application: 10 },
  );
  assert.deepEqual(boundary.map((result) => objectValue(result).kind).sort(), [
    "accepted",
    "rejected",
  ]);
  const boundaryQuota = await pool.query<{ accepted_count: number }>(
    "SELECT accepted_count FROM tutor_student_quota_windows",
  );
  assert.equal(boundaryQuota.rows[0]?.accepted_count, 1);

  await reset();
  const application = await race(
    "admit",
    { ownerId: [ownerA, ownerB], requestId: [randomUUID(), randomUUID()] },
    { student: 10, application: 1 },
  );
  assert.deepEqual(application.map((result) => objectValue(result).kind).sort(), [
    "accepted",
    "rejected",
  ]);
  const applicationQuota = await pool.query<{ accepted_count: number }>(
    "SELECT accepted_count FROM tutor_application_quota_windows",
  );
  assert.equal(applicationQuota.rows[0]?.accepted_count, 1);

  await reset();
  const claimId = randomUUID();
  const admitted = await race("admit", { ownerId: ownerA, requestId: claimId });
  assert.equal(
    admitted.filter((result) => objectValue(result).kind === "accepted").length,
    1,
  );
  const claims = await race("claim", { ownerId: ownerA, requestId: claimId });
  const dispatchAttempts = claims.filter((result) => result.value === true).length;
  assert.equal(dispatchAttempts, 1);
  assert.deepEqual(claims.map((result) => result.value).sort(), [false, true]);

  await reset();
  const staleId = randomUUID();
  const stale = await race("admit-claim", { ownerId: ownerA, requestId: staleId });
  assert.equal(
    stale.some((result) => objectValue(result).claimed === true),
    true,
  );
  await pool.query(
    "UPDATE tutor_request_admissions SET dispatch_claimed_at = now() - interval '2 seconds', dispatch_deadline_at = now() - interval '1 second' WHERE request_id = $1",
    [staleId],
  );
  const recovered = await race("recover", {});
  assert.equal(Number(recovered[0].value) + Number(recovered[1].value), 1);
  assert.equal(await status(staleId), "dispatch_unknown");

  await reset();
  const interrupted = await race("interrupt", {
    ownerId: ownerA,
    requestId: randomUUID(),
  });
  assert.equal(
    interrupted.every((result) => objectValue(result).interrupted === true),
    true,
  );
  const interruptedRows = await pool.query("SELECT 1 FROM tutor_request_admissions");
  assert.equal(interruptedRows.rowCount, 0);

  await reset();
  const killedId = randomUUID();
  const fenced = new Child({ student: 10, application: 10 });
  const ready = await fenced.next("ready");
  assert.equal(typeof ready.backendPid, "number");
  fenced.send({
    type: "run",
    operation: "admit-claim",
    ownerId: ownerA,
    requestId: killedId,
  });
  const fencedResult = await fenced.next("done");
  assert.equal(objectValue(fencedResult).claimed, true);
  fenced.process.kill();
  const secondClaim = await race("claim", { ownerId: ownerA, requestId: killedId });
  assert.deepEqual(secondClaim.map((result) => result.value).sort(), [false, false]);
  await pool.query(
    "UPDATE tutor_request_admissions SET dispatch_claimed_at = now() - interval '2 seconds', dispatch_deadline_at = now() - interval '1 second' WHERE request_id = $1",
    [killedId],
  );
  await race("recover", {});
  assert.equal(await status(killedId), "dispatch_unknown");
  console.log("independent admission process scenarios passed");
}

try {
  await main();
} finally {
  await pool.end();
}
