import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/pg-core";
import {
  academicStatuses,
  educationLevels,
  type confidenceLevels,
  type OnboardingStep,
} from "../../../features/onboarding/choices";
import { user } from "./auth";

const educationList = sql.join(
  educationLevels.map(([value]) => sql`${sql.raw("'" + value + "'")}`),
  sql`, `,
);
const academicList = sql.join(
  academicStatuses.map(([value]) => sql`${sql.raw("'" + value + "'")}`),
  sql`, `,
);

export const careerRoles = pgTable("career_roles", {
  slug: varchar("slug", { length: 80 }).primaryKey(),
  label: varchar("label", { length: 120 }).notNull().unique(),
});

export const skills = pgTable("skills", {
  slug: varchar("slug", { length: 80 }).primaryKey(),
  label: varchar("label", { length: 120 }).notNull().unique(),
});

export const studentProfiles = pgTable(
  "student_profiles",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    educationLevel: text("education_level")
      .$type<(typeof educationLevels)[number][0]>()
      .notNull(),
    program: varchar("program", { length: 120 }).notNull(),
    academicStatus: text("academic_status")
      .$type<(typeof academicStatuses)[number][0]>()
      .notNull(),
    completedStep: smallint("completed_step")
      .$type<OnboardingStep>()
      .notNull()
      .default(1),
    skillsSkipped: boolean("skills_skipped"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    check(
      "student_profiles_education_level_check",
      sql`${table.educationLevel} IN (${educationList})`,
    ),
    check("student_profiles_program_check", sql`length(btrim(${table.program})) > 0`),
    check(
      "student_profiles_academic_status_check",
      sql`${table.academicStatus} IN (${academicList})`,
    ),
    check(
      "student_profiles_completed_step_check",
      sql`${table.completedStep} BETWEEN 1 AND 3`,
    ),
    check(
      "student_profiles_completion_check",
      sql`
    (${table.completedStep} = 3 AND ${table.completedAt} IS NOT NULL AND ${table.skillsSkipped} IS NOT NULL)
    OR (${table.completedStep} < 3 AND ${table.completedAt} IS NULL AND ${table.skillsSkipped} IS NULL)
  `,
    ),
  ],
);

export const studentCareerInterests = pgTable(
  "student_career_interests",
  {
    userId: text("user_id")
      .notNull()
      .references(() => studentProfiles.userId, { onDelete: "cascade" }),
    roleSlug: varchar("role_slug", { length: 80 })
      .notNull()
      .references(() => careerRoles.slug),
  },
  (table) => [primaryKey({ columns: [table.userId, table.roleSlug] })],
);

export const studentCareerGoals = pgTable("student_career_goals", {
  userId: text("user_id")
    .primaryKey()
    .references(() => studentProfiles.userId, { onDelete: "cascade" }),
  roleSlug: varchar("role_slug", { length: 80 })
    .notNull()
    .references(() => careerRoles.slug),
});

export const studentSelfReportedSkills = pgTable(
  "student_self_reported_skills",
  {
    userId: text("user_id")
      .notNull()
      .references(() => studentProfiles.userId, { onDelete: "cascade" }),
    skillSlug: varchar("skill_slug", { length: 80 })
      .notNull()
      .references(() => skills.slug),
    confidence: smallint("confidence")
      .$type<(typeof confidenceLevels)[number][0]>()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.skillSlug] }),
    check(
      "student_self_reported_skills_confidence_check",
      sql`${table.confidence} BETWEEN 1 AND 4`,
    ),
  ],
);
