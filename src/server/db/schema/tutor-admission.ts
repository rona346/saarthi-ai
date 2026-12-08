import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { studentProfiles } from "./student";

const requestStates = [
  "pending",
  "accepted",
  "dispatching",
  "completed",
  "provider_failed",
  "dispatch_unknown",
  "rejected",
  "expired",
] as const;

const rejectionCodes = [
  "invalid-input",
  "unauthenticated",
  "context-unavailable",
  "stale-context",
  "unsupported-skill",
  "rate-limited",
  "feature-unavailable",
  "duplicate-request",
] as const;

const failureCodes = [
  "provider-timeout",
  "provider-unavailable",
  "content-unavailable",
  "rate-limited",
  "dispatch-unknown",
] as const;

const stateList = sql.join(
  requestStates.map((value) => sql`${sql.raw("'" + value + "'")}`),
  sql`, `,
);
const rejectionList = sql.join(
  rejectionCodes.map((value) => sql`${sql.raw("'" + value + "'")}`),
  sql`, `,
);
const failureList = sql.join(
  failureCodes.map((value) => sql`${sql.raw("'" + value + "'")}`),
  sql`, `,
);

export const tutorRequestAdmissions = pgTable(
  "tutor_request_admissions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    requestId: uuid("request_id").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    admissionExpiresAt: timestamp("admission_expires_at", {
      withTimezone: true,
    }).notNull(),
    dispatchClaimedAt: timestamp("dispatch_claimed_at", { withTimezone: true }),
    dispatchDeadlineAt: timestamp("dispatch_deadline_at", { withTimezone: true }),
    providerFinishedAt: timestamp("provider_finished_at", { withTimezone: true }),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    rejectionCode: text("rejection_code"),
    failureCode: text("failure_code"),
  },
  (table) => [
    foreignKey({
      name: "tutor_admissions_owner_student_fk",
      columns: [table.ownerId],
      foreignColumns: [studentProfiles.userId],
    }).onDelete("cascade"),
    unique("tutor_admissions_owner_request_unique").on(table.ownerId, table.requestId),
    index("tutor_admissions_owner_created_idx").on(
      table.ownerId,
      table.createdAt.desc(),
    ),
    index("tutor_admissions_expiry_idx")
      .on(table.admissionExpiresAt)
      .where(sql`${table.status} = 'accepted'`),
    index("tutor_admissions_dispatch_deadline_idx")
      .on(table.dispatchDeadlineAt)
      .where(sql`${table.status} IN ('dispatching', 'dispatch_unknown')`),
    check("tutor_admissions_status_check", sql`${table.status} IN (${stateList})`),
    check(
      "tutor_admissions_admission_time_check",
      sql`${table.admissionExpiresAt} >= ${table.createdAt}`,
    ),
    check(
      "tutor_admissions_dispatch_time_check",
      sql`(${table.dispatchClaimedAt} IS NULL AND ${table.dispatchDeadlineAt} IS NULL)
        OR (${table.dispatchClaimedAt} IS NOT NULL AND ${table.dispatchDeadlineAt} IS NOT NULL
          AND ${table.dispatchDeadlineAt} >= ${table.dispatchClaimedAt})`,
    ),
    check(
      "tutor_admissions_provider_time_check",
      sql`${table.providerFinishedAt} IS NULL
        OR (${table.dispatchClaimedAt} IS NOT NULL AND ${table.providerFinishedAt} >= ${table.dispatchClaimedAt})`,
    ),
    check(
      "tutor_admissions_state_time_check",
      sql`(
        (${table.status} IN ('pending', 'accepted')
          AND ${table.dispatchClaimedAt} IS NULL
          AND ${table.dispatchDeadlineAt} IS NULL
          AND ${table.providerFinishedAt} IS NULL
          AND ${table.resolvedAt} IS NULL)
        OR (${table.status} = 'dispatching'
          AND ${table.dispatchClaimedAt} IS NOT NULL
          AND ${table.dispatchDeadlineAt} IS NOT NULL
          AND ${table.providerFinishedAt} IS NULL
          AND ${table.resolvedAt} IS NULL)
        OR (${table.status} IN ('completed', 'provider_failed')
          AND ${table.dispatchClaimedAt} IS NOT NULL
          AND ${table.dispatchDeadlineAt} IS NOT NULL
          AND ${table.providerFinishedAt} IS NOT NULL
          AND ${table.resolvedAt} IS NOT NULL)
        OR (${table.status} = 'dispatch_unknown'
          AND ${table.dispatchClaimedAt} IS NOT NULL
          AND ${table.dispatchDeadlineAt} IS NOT NULL
          AND ${table.providerFinishedAt} IS NULL
          AND ${table.resolvedAt} IS NOT NULL)
        OR (${table.status} IN ('rejected', 'expired')
          AND ${table.dispatchClaimedAt} IS NULL
          AND ${table.dispatchDeadlineAt} IS NULL
          AND ${table.providerFinishedAt} IS NULL
          AND ${table.resolvedAt} IS NOT NULL)
      )`,
    ),
    check(
      "tutor_admissions_resolution_state_check",
      sql`${table.resolvedAt} IS NULL
        OR ${table.status} IN ('completed', 'provider_failed', 'dispatch_unknown', 'rejected', 'expired')`,
    ),
    check(
      "tutor_admissions_resolution_time_check",
      sql`${table.resolvedAt} IS NULL OR ${table.resolvedAt} >= ${table.createdAt}`,
    ),
    check(
      "tutor_admissions_rejection_code_check",
      sql`${table.rejectionCode} IS NULL
        OR (${table.status} = 'rejected' AND ${table.rejectionCode} IN (${rejectionList}))`,
    ),
    check(
      "tutor_admissions_failure_code_check",
      sql`${table.failureCode} IS NULL
        OR (${table.status} IN ('provider_failed', 'dispatch_unknown') AND ${table.failureCode} IN (${failureList}))`,
    ),
  ],
);

export const tutorStudentQuotaWindows = pgTable(
  "tutor_student_quota_windows",
  {
    ownerId: text("owner_id").notNull(),
    windowStartedAt: timestamp("window_started_at", { withTimezone: true }).notNull(),
    windowExpiresAt: timestamp("window_expires_at", { withTimezone: true }).notNull(),
    acceptedCount: integer("accepted_count").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.windowStartedAt] }),
    foreignKey({
      name: "tutor_student_quota_owner_fk",
      columns: [table.ownerId],
      foreignColumns: [studentProfiles.userId],
    }).onDelete("cascade"),
    index("tutor_student_quota_expiry_idx").on(table.windowExpiresAt),
    check("tutor_student_quota_count_check", sql`${table.acceptedCount} >= 0`),
    check(
      "tutor_student_quota_window_check",
      sql`${table.windowExpiresAt} > ${table.windowStartedAt}`,
    ),
  ],
);

export const tutorApplicationQuotaWindows = pgTable(
  "tutor_application_quota_windows",
  {
    windowStartedAt: timestamp("window_started_at", {
      withTimezone: true,
    }).primaryKey(),
    windowExpiresAt: timestamp("window_expires_at", { withTimezone: true }).notNull(),
    acceptedCount: integer("accepted_count").notNull().default(0),
  },
  (table) => [
    index("tutor_application_quota_expiry_idx").on(table.windowExpiresAt),
    check("tutor_application_quota_count_check", sql`${table.acceptedCount} >= 0`),
    check(
      "tutor_application_quota_window_check",
      sql`${table.windowExpiresAt} > ${table.windowStartedAt}`,
    ),
  ],
);
