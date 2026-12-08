import { randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import * as schema from "@/server/db/schema";
import {
  createTutorAdmissionRepository,
  readTutorAdmissionPolicy,
  type TutorAdmissionPolicy,
} from "./admission";

vi.mock("server-only", () => ({}));

const local = new PGlite();
const db = drizzle({ client: local, schema });
const policy: TutorAdmissionPolicy = {
  studentDailyLimit: 2,
  applicationDailyLimit: 3,
  admissionLeaseMs: 300_000,
  dispatchDeadlineMs: 12_000,
};
const ownerA = "admission-owner-a";
const ownerB = "admission-owner-b";

async function seedOwner(id: string) {
  await db.insert(schema.user).values({ id, name: id, email: `${id}@example.test` });
  await db.insert(schema.studentProfiles).values({
    userId: id,
    educationLevel: "undergraduate",
    program: "Computer Science",
    academicStatus: "year-1",
    completedStep: 1,
  });
}

beforeAll(async () => {
  const ddl = await generateMigration(
    generateDrizzleJson({}),
    generateDrizzleJson(schema),
  );
  for (const statement of ddl) await local.exec(statement);
  await seedOwner(ownerA);
  await seedOwner(ownerB);
}, 30_000);

beforeEach(async () => {
  await db.delete(schema.tutorRequestAdmissions);
  await db.delete(schema.tutorStudentQuotaWindows);
  await db.delete(schema.tutorApplicationQuotaWindows);
});

afterAll(() => local.close());

const repo = () => createTutorAdmissionRepository(db as never);
const admission = (ownerId: string, requestId = randomUUID()) =>
  repo()
    .admit(ownerId, requestId, policy)
    .then((result) => ({ result, requestId }));

describe("atomic Tutor shared admission", () => {
  it("requires every policy value instead of applying numeric defaults", () => {
    expect(readTutorAdmissionPolicy({})).toBeNull();
    expect(
      readTutorAdmissionPolicy({
        TUTOR_STUDENT_DAILY_LIMIT: "2",
        TUTOR_APPLICATION_DAILY_LIMIT: "3",
        TUTOR_ADMISSION_LEASE_MS: "300000",
        TUTOR_DISPATCH_DEADLINE_MS: "12000",
      }),
    ).toEqual(policy);
    expect(
      readTutorAdmissionPolicy({
        TUTOR_STUDENT_DAILY_LIMIT: "2147483648",
        TUTOR_APPLICATION_DAILY_LIMIT: "3",
        TUTOR_ADMISSION_LEASE_MS: "300000",
        TUTOR_DISPATCH_DEADLINE_MS: "12000",
      }),
    ).toBeNull();
    expect(
      readTutorAdmissionPolicy({
        TUTOR_STUDENT_DAILY_LIMIT: "2",
        TUTOR_APPLICATION_DAILY_LIMIT: "3",
        TUTOR_ADMISSION_LEASE_MS: "8640000000000000",
        TUTOR_DISPATCH_DEADLINE_MS: "12000",
      }),
    ).toBeNull();
  });

  it("deduplicates owner/request pairs while allowing another owner", async () => {
    const first = await admission(ownerA);
    expect(first.result.kind).toBe("accepted");
    expect((await repo().admit(ownerA, first.requestId, policy)).kind).toBe(
      "duplicate",
    );
    expect((await repo().admit(ownerB, first.requestId, policy)).kind).toBe("accepted");
  });

  it("accepts only one concurrent admission for an owner/request pair", async () => {
    const requestId = randomUUID();
    const results = await Promise.all([
      repo().admit(ownerA, requestId, policy),
      repo().admit(ownerA, requestId, policy),
    ]);
    expect(results.map((result) => result.kind).sort()).toEqual([
      "accepted",
      "duplicate",
    ]);
    const counters = await db.select().from(schema.tutorStudentQuotaWindows);
    expect(counters[0]?.acceptedCount).toBe(1);
  });

  it("rolls both quota counters back when the application quota is exhausted", async () => {
    const now = new Date();
    await db.insert(schema.tutorApplicationQuotaWindows).values({
      windowStartedAt: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      ),
      windowExpiresAt: new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
      ),
      acceptedCount: policy.applicationDailyLimit,
    });
    const { result } = await admission(ownerA);
    expect(result).toEqual({
      kind: "rejected",
      requestId: expect.any(String),
      code: "rate-limited",
    });
    const studentRows = await db.select().from(schema.tutorStudentQuotaWindows);
    expect(studentRows).toHaveLength(0);
    expect((await db.select().from(schema.tutorRequestAdmissions))[0]?.status).toBe(
      "rejected",
    );
  });

  it("allows only one concurrent dispatch claimant", async () => {
    const { requestId } = await admission(ownerA);
    const [first, second] = await Promise.all([
      repo().claimDispatch(ownerA, requestId, policy),
      repo().claimDispatch(ownerA, requestId, policy),
    ]);
    expect([first, second].sort()).toEqual([false, true]);
    expect(await repo().complete(ownerA, requestId)).toBe(true);
    expect(await repo().complete(ownerA, requestId)).toBe(false);
  });

  it("recovers expired dispatches once and leaves non-expired rows alone", async () => {
    const stale = await admission(ownerA);
    await repo().claimDispatch(ownerA, stale.requestId, policy);
    await db
      .update(schema.tutorRequestAdmissions)
      .set({
        dispatchClaimedAt: new Date(Date.now() - 2_000),
        dispatchDeadlineAt: new Date(Date.now() - 1_000),
      })
      .where(eq(schema.tutorRequestAdmissions.requestId, stale.requestId));
    const live = await admission(ownerB);
    await repo().claimDispatch(ownerB, live.requestId, policy);
    const [first, second] = await Promise.all([
      repo().recoverExpiredDispatches(10),
      repo().recoverExpiredDispatches(10),
    ]);
    expect(first + second).toBe(1);
    const rows = await db
      .select({ status: schema.tutorRequestAdmissions.status })
      .from(schema.tutorRequestAdmissions);
    expect(rows.map((row) => row.status).sort()).toEqual([
      "dispatch_unknown",
      "dispatching",
    ]);
  });

  it("records uncertain and definitive terminal outcomes without provider payloads", async () => {
    const unknown = await admission(ownerA);
    await repo().claimDispatch(ownerA, unknown.requestId, policy);
    expect(await repo().dispatchUnknown(ownerA, unknown.requestId)).toBe(true);
    const failed = await admission(ownerB);
    await repo().claimDispatch(ownerB, failed.requestId, policy);
    expect(await repo().providerFailed(ownerB, failed.requestId, "rate-limited")).toBe(
      true,
    );
    const rows = await db
      .select({
        status: schema.tutorRequestAdmissions.status,
        failure: schema.tutorRequestAdmissions.failureCode,
      })
      .from(schema.tutorRequestAdmissions)
      .where(
        sql`${schema.tutorRequestAdmissions.requestId} IN (${unknown.requestId}, ${failed.requestId})`,
      );
    expect(rows.map((row) => row.status).sort()).toEqual([
      "dispatch_unknown",
      "provider_failed",
    ]);
    expect(rows.map((row) => row.failure).sort()).toEqual([
      "dispatch-unknown",
      "rate-limited",
    ]);
  });

  it("keeps owner filtering on terminal transitions", async () => {
    const { requestId } = await admission(ownerA);
    expect(await repo().claimDispatch(ownerB, requestId, policy)).toBe(false);
    expect(
      await db
        .select()
        .from(schema.tutorRequestAdmissions)
        .where(eq(schema.tutorRequestAdmissions.requestId, requestId)),
    ).toHaveLength(1);
  });

  it("fails closed when the database transaction cannot start", async () => {
    const unavailable = createTutorAdmissionRepository({
      transaction: async () => {
        throw new Error("database unavailable");
      },
    } as never);
    await expect(unavailable.admit(ownerA, randomUUID(), policy)).rejects.toThrow(
      "database unavailable",
    );
  });

  it("rolls back the admission and first quota reservation on an unexpected quota error", async () => {
    const brokenDb = {
      transaction: (callback: (tx: never) => Promise<unknown>) =>
        db.transaction(async (tx) => {
          const wrapped = Object.create(tx) as typeof tx & {
            transaction: () => Promise<never>;
          };
          wrapped.transaction = async () => {
            throw new Error("quota database unavailable");
          };
          return callback(wrapped as never);
        }),
    };
    const unavailable = createTutorAdmissionRepository(brokenDb as never);
    await expect(unavailable.admit(ownerA, randomUUID(), policy)).rejects.toThrow(
      "quota database unavailable",
    );
    expect(await db.select().from(schema.tutorRequestAdmissions)).toHaveLength(0);
    expect(await db.select().from(schema.tutorStudentQuotaWindows)).toHaveLength(0);
  });
});
