import { randomUUID } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { Pool } from "pg";

const connectionString = process.env.CI_ADMISSION_DATABASE_URL;
if (!connectionString) throw new Error("CI_ADMISSION_DATABASE_URL is required");

const worker = fileURLToPath(
  new URL("./independent-admission-worker.ts", import.meta.url),
);
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const ownerA = "ci-admission-owner-a";
const ownerB = "ci-admission-owner-b";
const pool = new Pool({ connectionString });

type Message = {
  type: string;
  pid?: number;
  backendPid?: number;
  requestId?: string;
  outcome?: string;
  value?: unknown;
};
type BarrierChild = Pick<Child, "send" | "next">;
type MessageListener = (message: Message) => void;

class Child {
  readonly process: ChildProcessWithoutNullStreams;
  readonly messages: Message[] = [];
  private waiters: Array<(message: Message) => void> = [];
  private listeners: MessageListener[] = [];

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
        this.listeners.forEach((listener) => listener(message));
        const waiter = this.waiters.shift();
        if (waiter) waiter(message);
        else this.messages.push(message);
      }
    });
    this.process.stderr.on("data", (chunk) => process.stderr.write(String(chunk)));
  }

  watch(listener: MessageListener) {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((candidate) => candidate !== listener);
    };
  }

  send(message: object) {
    this.process.stdin.write(`${JSON.stringify(message)}\n`);
  }

  next(type: string, timeoutMs = 30_000) {
    const index = this.messages.findIndex((message) => message.type === type);
    if (index >= 0) return Promise.resolve(this.messages.splice(index, 1)[0]);
    return new Promise<Message>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`timed out waiting for ${type}`)),
        timeoutMs,
      );
      this.waiters.push((message) => {
        if (message.type === type) {
          clearTimeout(timer);
          resolve(message);
        } else this.messages.push(message);
      });
    });
  }

  stop() {
    try {
      if (!this.process.killed) this.send({ type: "stop" });
    } catch {
      // The child may have exited while the parent was handling a barrier failure.
    }
    this.process.kill();
  }
}

export async function releaseAfterGo(
  children: readonly BarrierChild[],
  operation: string,
  payload: Record<string, unknown>,
  expectedPids?: readonly (number | undefined)[],
) {
  // Phase B1: ask every worker to enter release-ready state. Workers must not
  // begin the operation in response to this message.
  children.forEach((child) => child.send({ type: "go" }));
  const acknowledgements = await Promise.all(children.map((child) => child.next("go")));
  const acknowledgedPids = acknowledgements.map((message) => message.pid);
  if (new Set(acknowledgedPids).size !== acknowledgements.length)
    throw new Error("duplicate or missing worker release acknowledgement");
  if (
    expectedPids &&
    acknowledgements.some((message, index) => message.pid !== expectedPids[index])
  )
    throw new Error("worker release acknowledgement identity mismatch");

  // Phase B2: only after every worker acknowledged release readiness may the
  // parent enqueue either operation. The sends happen in one parent turn.
  children.forEach((child, index) => {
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
    await releaseAfterGo(
      children,
      operation,
      payload,
      ready.map((message) => message.pid),
    );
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

async function serviceUncertainDispatch() {
  await reset();
  const requestId = randomUUID();
  const children = [
    new Child({ student: 10, application: 10 }),
    new Child({ student: 10, application: 10 }),
  ];
  const dispatchEvents: Array<{ index: number; requestId?: string }> = [];
  const unwatch = children.map((child, index) =>
    child.watch((message) => {
      if (message.type !== "provider-dispatch") return;
      dispatchEvents.push({
        index,
        requestId: message.requestId as string | undefined,
      });
      if (dispatchEvents.length === 1)
        child.send({ type: "provider-result", requestId, outcome: "uncertain" });
    }),
  );
  try {
    const ready = await Promise.all(children.map((child) => child.next("ready")));
    assert.notEqual(ready[0].pid, ready[1].pid);
    assert.notEqual(ready[0].backendPid, ready[1].backendPid);
    children.forEach((child) => child.send({ type: "arm" }));
    await Promise.all(children.map((child) => child.next("armed")));
    await releaseAfterGo(
      children,
      "service",
      { ownerId: ownerA, requestId },
      ready.map((message) => message.pid),
    );
    await Promise.all(children.map((child) => child.next("done")));
    assert.equal(dispatchEvents.length, 1);
    assert.equal(dispatchEvents[0]?.requestId, requestId);
    assert.equal(await status(requestId), "dispatch_unknown");

    const loser = children[1 - dispatchEvents[0]!.index]!;
    loser.send({ type: "go" });
    await loser.next("go");
    loser.send({ type: "run", operation: "service", ownerId: ownerA, requestId });
    const retry = await loser.next("done");
    assert.deepEqual(retry.value, { ok: false, errorCode: "duplicate-request" });
    assert.equal(dispatchEvents.length, 1);
    assert.equal(await status(requestId), "dispatch_unknown");
  } finally {
    unwatch.forEach((stop) => stop());
    children.forEach((child) => child.stop());
  }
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

  await serviceUncertainDispatch();
  console.log("independent admission process scenarios passed");
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  try {
    await main();
  } finally {
    await pool.end();
  }
}
