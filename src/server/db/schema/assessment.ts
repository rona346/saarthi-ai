import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { FieldFeedback, QuestionKind } from "../../../features/assessment/model";
import { careerRoles, skills, studentProfiles } from "./student";

export const assessmentVersions = pgTable(
  "assessment_versions",
  {
    id: text("id").primaryKey(),
    roleSlug: text("role_slug")
      .notNull()
      .references(() => careerRoles.slug),
    version: integer("version").notNull(),
    fingerprint: text("fingerprint").notNull(),
  },
  (t) => [
    unique("assessment_role_version_unique").on(t.roleSlug, t.version),
    check("assessment_version_positive", sql`${t.version} > 0`),
  ],
);

export const assessmentQuestions = pgTable(
  "assessment_questions",
  {
    versionId: text("version_id")
      .notNull()
      .references(() => assessmentVersions.id),
    questionId: text("question_id").notNull(),
    skillSlug: text("skill_slug")
      .notNull()
      .references(() => skills.slug),
    position: integer("position").notNull(),
    kind: text("kind").$type<QuestionKind>().notNull(),
    maxPoints: integer("max_points").notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.versionId, t.questionId],
      name: "assessment_questions_pk",
    }),
    unique("assessment_question_position_unique").on(t.versionId, t.position),
    check(
      "assessment_question_points_positive",
      sql`${t.maxPoints} > 0 AND ${t.position} > 0`,
    ),
    check(
      "assessment_question_kind_check",
      sql`${t.kind} IN ('mcq', 'code', 'practical')`,
    ),
  ],
);

export const assessmentAttempts = pgTable(
  "assessment_attempts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => studentProfiles.userId, { onDelete: "cascade" }),
    versionId: text("version_id")
      .notNull()
      .references(() => assessmentVersions.id),
    attemptNumber: integer("attempt_number").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    totalPoints: integer("total_points"),
    maxPoints: integer("max_points"),
  },
  (t) => [
    unique("assessment_attempt_number_unique").on(
      t.userId,
      t.versionId,
      t.attemptNumber,
    ),
    unique("assessment_attempt_id_version_unique").on(t.id, t.versionId),
    uniqueIndex("assessment_one_active_per_student")
      .on(t.userId)
      .where(sql`${t.submittedAt} IS NULL`),
    index("assessment_attempt_history_idx").on(t.userId, t.startedAt),
    check("assessment_attempt_number_check", sql`${t.attemptNumber} BETWEEN 1 AND 3`),
    check(
      "assessment_submission_check",
      sql`
    (${t.submittedAt} IS NULL AND ${t.totalPoints} IS NULL AND ${t.maxPoints} IS NULL)
    OR (${t.submittedAt} IS NOT NULL AND ${t.totalPoints} IS NOT NULL AND ${t.maxPoints} IS NOT NULL
      AND ${t.maxPoints} > 0 AND ${t.totalPoints} BETWEEN 0 AND ${t.maxPoints})
  `,
    ),
  ],
);

export const assessmentResponses = pgTable(
  "assessment_responses",
  {
    attemptId: uuid("attempt_id").notNull(),
    versionId: text("version_id").notNull(),
    questionId: text("question_id").notNull(),
    answers: jsonb("answers").$type<Record<string, string>>().notNull(),
    awardedPoints: integer("awarded_points"),
    feedback: jsonb("feedback").$type<FieldFeedback[]>(),
  },
  (t) => [
    primaryKey({
      columns: [t.attemptId, t.questionId],
      name: "assessment_responses_pk",
    }),
    foreignKey({
      name: "assessment_response_attempt_version_fk",
      columns: [t.attemptId, t.versionId],
      foreignColumns: [assessmentAttempts.id, assessmentAttempts.versionId],
    }).onDelete("cascade"),
    foreignKey({
      name: "assessment_response_question_version_fk",
      columns: [t.versionId, t.questionId],
      foreignColumns: [assessmentQuestions.versionId, assessmentQuestions.questionId],
    }),
    check(
      "assessment_response_score_check",
      sql`
    (${t.awardedPoints} IS NULL AND ${t.feedback} IS NULL)
    OR (${t.awardedPoints} IS NOT NULL AND ${t.awardedPoints} >= 0 AND ${t.feedback} IS NOT NULL)
  `,
    ),
  ],
);

export const assessmentSkillEvidence = pgTable(
  "assessment_skill_evidence",
  {
    attemptId: uuid("attempt_id")
      .notNull()
      .references(() => assessmentAttempts.id, { onDelete: "cascade" }),
    skillSlug: text("skill_slug")
      .notNull()
      .references(() => skills.slug),
    awardedPoints: integer("awarded_points").notNull(),
    maxPoints: integer("max_points").notNull(),
    questionCount: integer("question_count").notNull(),
  },
  (t) => [
    primaryKey({
      columns: [t.attemptId, t.skillSlug],
      name: "assessment_skill_evidence_pk",
    }),
    check(
      "assessment_skill_evidence_points_check",
      sql`
    ${t.questionCount} > 0 AND ${t.maxPoints} > 0 AND ${t.awardedPoints} BETWEEN 0 AND ${t.maxPoints}
  `,
    ),
  ],
);
