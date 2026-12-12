import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { getDatabase } from "@/server/db/client";
import {
  tutorApplicationQuotaWindows,
  tutorRequestAdmissions,
  tutorStudentQuotaWindows,
} from "@/server/db/schema";

type Database = ReturnType<typeof getDatabase>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

const POSTGRES_INTEGER_MAX = 2_147_483_647;
const MAX_DATE_MS = 8_640_000_000_000_000;
const MAX_RECOVERY_BATCH = 1_000;

class QuotaExhausted extends Error {}

export type TutorAdmissionPolicy = {
  studentDailyLimit: number;
  applicationDailyLimit: number;
  admissionLeaseMs: number;
  dispatchDeadlineMs: number;
};

export type TutorAdmissionResult =
  | { kind: "accepted"; requestId: string }
  | { kind: "rejected"; requestId: string; code: "rate-limited" }
  | { kind: "duplicate"; requestId: string };

export type TutorAdmissionRepository = {
  admit(
    ownerId: string,
    requestId: string,
    policy: TutorAdmissionPolicy,
  ): Promise<TutorAdmissionResult>;
  claimDispatch(
    ownerId: string,
    requestId: string,
    policy: TutorAdmissionPolicy,
  ): Promise<boolean>;
  complete(ownerId: string, requestId: string): Promise<boolean>;
  providerFailed(ownerId: string, requestId: string, code: string): Promise<boolean>;
  dispatchUnknown(ownerId: string, requestId: string): Promise<boolean>;
  expireAccepted(ownerId: string, requestId: string): Promise<boolean>;
  expireUnknown(ownerId: string, requestId: string): Promise<boolean>;
  recoverExpiredDispatches(limit: number): Promise<number>;
};

const positiveInteger = (value: string | undefined, max = Number.MAX_SAFE_INTEGER) =>
  value &&
  /^\d+$/.test(value) &&
  Number(value) > 0 &&
  Number.isSafeInteger(Number(value)) &&
  Number(value) <= max
    ? Number(value)
    : null;

export function readTutorAdmissionPolicy(
  env: Record<string, string | undefined> = process.env,
): TutorAdmissionPolicy | null {
  const studentDailyLimit = positiveInteger(
    env.TUTOR_STUDENT_DAILY_LIMIT,
    POSTGRES_INTEGER_MAX,
  );
  const applicationDailyLimit = positiveInteger(
    env.TUTOR_APPLICATION_DAILY_LIMIT,
    POSTGRES_INTEGER_MAX,
  );
  const dateDurationMax = MAX_DATE_MS - Date.now();
  const admissionLeaseMs = positiveInteger(
    env.TUTOR_ADMISSION_LEASE_MS,
    dateDurationMax,
  );
  const dispatchDeadlineMs = positiveInteger(
    env.TUTOR_DISPATCH_DEADLINE_MS,
    dateDurationMax,
  );
  if (
    !studentDailyLimit ||
    !applicationDailyLimit ||
    !admissionLeaseMs ||
    !dispatchDeadlineMs
  )
    return null;
  return {
    studentDailyLimit,
    applicationDailyLimit,
    admissionLeaseMs,
    dispatchDeadlineMs,
  };
}

function validPolicy(policy: TutorAdmissionPolicy) {
  const dateDurationMax = MAX_DATE_MS - Date.now();
  return (
    Number.isSafeInteger(policy.studentDailyLimit) &&
    policy.studentDailyLimit > 0 &&
    policy.studentDailyLimit <= POSTGRES_INTEGER_MAX &&
    Number.isSafeInteger(policy.applicationDailyLimit) &&
    policy.applicationDailyLimit > 0 &&
    policy.applicationDailyLimit <= POSTGRES_INTEGER_MAX &&
    Number.isSafeInteger(policy.admissionLeaseMs) &&
    policy.admissionLeaseMs > 0 &&
    policy.admissionLeaseMs <= dateDurationMax &&
    Number.isSafeInteger(policy.dispatchDeadlineMs) &&
    policy.dispatchDeadlineMs > 0 &&
    policy.dispatchDeadlineMs <= dateDurationMax
  );
}

function utcWindow(now: Date) {
  const start = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
  const expires = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  return { start, expires };
}

async function reserveStudent(
  tx: Transaction,
  ownerId: string,
  window: ReturnType<typeof utcWindow>,
  limit: number,
) {
  const rows = await tx
    .insert(tutorStudentQuotaWindows)
    .values({
      ownerId,
      windowStartedAt: window.start,
      windowExpiresAt: window.expires,
      acceptedCount: 1,
    })
    .onConflictDoUpdate({
      target: [
        tutorStudentQuotaWindows.ownerId,
        tutorStudentQuotaWindows.windowStartedAt,
      ],
      set: { acceptedCount: sql`${tutorStudentQuotaWindows.acceptedCount} + 1` },
      where: sql`${tutorStudentQuotaWindows.acceptedCount} < ${limit}`,
    })
    .returning({ ownerId: tutorStudentQuotaWindows.ownerId });
  return rows.length === 1;
}

async function reserveApplication(
  tx: Transaction,
  window: ReturnType<typeof utcWindow>,
  limit: number,
) {
  const rows = await tx
    .insert(tutorApplicationQuotaWindows)
    .values({
      windowStartedAt: window.start,
      windowExpiresAt: window.expires,
      acceptedCount: 1,
    })
    .onConflictDoUpdate({
      target: tutorApplicationQuotaWindows.windowStartedAt,
      set: { acceptedCount: sql`${tutorApplicationQuotaWindows.acceptedCount} + 1` },
      where: sql`${tutorApplicationQuotaWindows.acceptedCount} < ${limit}`,
    })
    .returning({ windowStartedAt: tutorApplicationQuotaWindows.windowStartedAt });
  return rows.length === 1;
}

export function createTutorAdmissionRepository(
  db: Database = getDatabase(),
): TutorAdmissionRepository {
  return {
    async admit(ownerId, requestId, policy) {
      if (!validPolicy(policy)) throw new Error("invalid-tutor-admission-policy");
      const now = new Date();
      const window = utcWindow(now);
      return db.transaction(async (tx) => {
        const inserted = await tx
          .insert(tutorRequestAdmissions)
          .values({
            ownerId,
            requestId,
            status: "pending",
            createdAt: now,
            updatedAt: now,
            admissionExpiresAt: new Date(now.getTime() + policy.admissionLeaseMs),
          })
          .onConflictDoNothing({
            target: [tutorRequestAdmissions.ownerId, tutorRequestAdmissions.requestId],
          })
          .returning({ id: tutorRequestAdmissions.id });
        if (!inserted.length) return { kind: "duplicate", requestId } as const;
        try {
          await tx.transaction(async (quotaTx) => {
            if (
              !(await reserveStudent(
                quotaTx,
                ownerId,
                window,
                policy.studentDailyLimit,
              ))
            )
              throw new QuotaExhausted("student-quota-exhausted");
            if (
              !(await reserveApplication(quotaTx, window, policy.applicationDailyLimit))
            )
              throw new QuotaExhausted("application-quota-exhausted");
          });
        } catch (error) {
          if (!(error instanceof QuotaExhausted)) throw error;
          await tx
            .update(tutorRequestAdmissions)
            .set({
              status: "rejected",
              rejectionCode: "rate-limited",
              resolvedAt: now,
              updatedAt: now,
            })
            .where(
              and(
                eq(tutorRequestAdmissions.ownerId, ownerId),
                eq(tutorRequestAdmissions.requestId, requestId),
                eq(tutorRequestAdmissions.status, "pending"),
              ),
            );
          return { kind: "rejected", requestId, code: "rate-limited" } as const;
        }
        await tx
          .update(tutorRequestAdmissions)
          .set({ status: "accepted", updatedAt: now })
          .where(
            and(
              eq(tutorRequestAdmissions.ownerId, ownerId),
              eq(tutorRequestAdmissions.requestId, requestId),
              eq(tutorRequestAdmissions.status, "pending"),
            ),
          );
        return { kind: "accepted", requestId } as const;
      });
    },
    async claimDispatch(ownerId, requestId, policy) {
      if (!validPolicy(policy)) throw new Error("invalid-tutor-admission-policy");
      const now = new Date();
      const rows = await db
        .update(tutorRequestAdmissions)
        .set({
          status: "dispatching",
          dispatchClaimedAt: now,
          dispatchDeadlineAt: new Date(now.getTime() + policy.dispatchDeadlineMs),
          updatedAt: now,
        })
        .where(
          and(
            eq(tutorRequestAdmissions.ownerId, ownerId),
            eq(tutorRequestAdmissions.requestId, requestId),
            eq(tutorRequestAdmissions.status, "accepted"),
          ),
        )
        .returning({ id: tutorRequestAdmissions.id });
      return rows.length === 1;
    },
    async complete(ownerId, requestId) {
      const now = new Date();
      const rows = await db
        .update(tutorRequestAdmissions)
        .set({
          status: "completed",
          providerFinishedAt: now,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(tutorRequestAdmissions.ownerId, ownerId),
            eq(tutorRequestAdmissions.requestId, requestId),
            eq(tutorRequestAdmissions.status, "dispatching"),
          ),
        )
        .returning({ id: tutorRequestAdmissions.id });
      return rows.length === 1;
    },
    async providerFailed(ownerId, requestId, code) {
      const now = new Date();
      const rows = await db
        .update(tutorRequestAdmissions)
        .set({
          status: "provider_failed",
          failureCode: code,
          providerFinishedAt: now,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(tutorRequestAdmissions.ownerId, ownerId),
            eq(tutorRequestAdmissions.requestId, requestId),
            eq(tutorRequestAdmissions.status, "dispatching"),
          ),
        )
        .returning({ id: tutorRequestAdmissions.id });
      return rows.length === 1;
    },
    async dispatchUnknown(ownerId, requestId) {
      const now = new Date();
      const rows = await db
        .update(tutorRequestAdmissions)
        .set({
          status: "dispatch_unknown",
          failureCode: "dispatch-unknown",
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(tutorRequestAdmissions.ownerId, ownerId),
            eq(tutorRequestAdmissions.requestId, requestId),
            eq(tutorRequestAdmissions.status, "dispatching"),
          ),
        )
        .returning({ id: tutorRequestAdmissions.id });
      return rows.length === 1;
    },
    async expireAccepted(ownerId, requestId) {
      const now = new Date();
      const rows = await db
        .update(tutorRequestAdmissions)
        .set({ status: "expired", resolvedAt: now, updatedAt: now })
        .where(
          and(
            eq(tutorRequestAdmissions.ownerId, ownerId),
            eq(tutorRequestAdmissions.requestId, requestId),
            eq(tutorRequestAdmissions.status, "accepted"),
            sql`${tutorRequestAdmissions.admissionExpiresAt} <= ${now}`,
          ),
        )
        .returning({ id: tutorRequestAdmissions.id });
      return rows.length === 1;
    },
    async expireUnknown(ownerId, requestId) {
      const now = new Date();
      const rows = await db
        .update(tutorRequestAdmissions)
        .set({
          status: "expired",
          dispatchClaimedAt: null,
          dispatchDeadlineAt: null,
          failureCode: null,
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(tutorRequestAdmissions.ownerId, ownerId),
            eq(tutorRequestAdmissions.requestId, requestId),
            eq(tutorRequestAdmissions.status, "dispatch_unknown"),
            sql`${tutorRequestAdmissions.dispatchDeadlineAt} <= ${now}`,
          ),
        )
        .returning({ id: tutorRequestAdmissions.id });
      return rows.length === 1;
    },
    async recoverExpiredDispatches(limit) {
      if (!Number.isSafeInteger(limit) || limit <= 0 || limit > MAX_RECOVERY_BATCH)
        throw new Error("invalid-recovery-limit");
      const rows = await db.execute(sql`
        WITH candidates AS (
          SELECT id
          FROM tutor_request_admissions
          WHERE status = 'dispatching'
            AND dispatch_deadline_at <= now()
          ORDER BY dispatch_deadline_at, id
          FOR UPDATE SKIP LOCKED
          LIMIT ${limit}
        )
        UPDATE tutor_request_admissions AS admission
        SET status = 'dispatch_unknown',
            failure_code = 'dispatch-unknown',
            resolved_at = now(),
            updated_at = now()
        FROM candidates
        WHERE admission.id = candidates.id
        RETURNING admission.id
      `);
      const result = rows as unknown as { rows?: unknown[] } | unknown[];
      return Array.isArray(result) ? result.length : (result.rows?.length ?? 0);
    },
  };
}
