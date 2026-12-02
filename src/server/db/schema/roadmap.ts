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
  varchar,
} from "drizzle-orm/pg-core";
import type { RoadmapPreview } from "../../roadmap/contract";
import { careerRoles, skills, studentProfiles } from "./student";

type RoadmapMilestone = RoadmapPreview["milestones"][number];
type RoadmapTask = RoadmapMilestone["tasks"][number];

export const studentRoadmaps = pgTable(
  "student_roadmaps",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => studentProfiles.userId, { onDelete: "cascade" }),
    targetRoleSlug: varchar("target_role_slug", { length: 80 })
      .notNull()
      .references(() => careerRoles.slug),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    unique("student_roadmaps_owner_id_unique").on(t.ownerId, t.id),
    uniqueIndex("student_roadmaps_one_active_per_owner")
      .on(t.ownerId)
      .where(sql`${t.archivedAt} IS NULL`),
    index("student_roadmaps_owner_history_idx").on(t.ownerId, t.createdAt.desc()),
    check(
      "student_roadmaps_archive_time_check",
      sql`${t.archivedAt} >= ${t.createdAt}`,
    ),
  ],
);

export const roadmapVersions = pgTable(
  "roadmap_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    roadmapId: uuid("roadmap_id").notNull(),
    revision: integer("revision").notNull(),
    planningVersion: integer("planning_version").notNull(),
    catalogVersion: integer("catalog_version").notNull(),
    targetRoleLabel: text("target_role_label").notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    contentHash: varchar("content_hash", { length: 64 }).notNull(),
    saveRequestId: uuid("save_request_id").notNull(),
  },
  (t) => [
    foreignKey({
      name: "roadmap_versions_owner_roadmap_fk",
      columns: [t.ownerId, t.roadmapId],
      foreignColumns: [studentRoadmaps.ownerId, studentRoadmaps.id],
    }).onDelete("cascade"),
    unique("roadmap_versions_owner_id_unique").on(t.ownerId, t.id),
    unique("roadmap_versions_roadmap_revision_unique").on(t.roadmapId, t.revision),
    unique("roadmap_versions_owner_request_unique").on(t.ownerId, t.saveRequestId),
    check(
      "roadmap_versions_positive_check",
      sql`${t.revision} > 0 AND ${t.planningVersion} > 0 AND ${t.catalogVersion} > 0`,
    ),
    check(
      "roadmap_versions_role_label_check",
      sql`length(btrim(${t.targetRoleLabel})) > 0`,
    ),
    check(
      "roadmap_versions_content_hash_check",
      sql`${t.contentHash} ~ '^[0-9a-f]{64}$'`,
    ),
  ],
);

export const roadmapMilestones = pgTable(
  "roadmap_milestones",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    versionId: uuid("version_id").notNull(),
    milestoneKey: text("milestone_key").$type<RoadmapMilestone["id"]>().notNull(),
    position: integer("position").notNull(),
    goal: text("goal").notNull(),
  },
  (t) => [
    foreignKey({
      name: "roadmap_milestones_owner_version_fk",
      columns: [t.ownerId, t.versionId],
      foreignColumns: [roadmapVersions.ownerId, roadmapVersions.id],
    }).onDelete("cascade"),
    unique("roadmap_milestones_owner_version_id_unique").on(
      t.ownerId,
      t.versionId,
      t.id,
    ),
    unique("roadmap_milestones_version_key_unique").on(t.versionId, t.milestoneKey),
    unique("roadmap_milestones_version_position_unique").on(t.versionId, t.position),
    check(
      "roadmap_milestones_key_check",
      sql`${t.milestoneKey} IN ('core', 'supporting')`,
    ),
    check("roadmap_milestones_position_check", sql`${t.position} > 0`),
    check("roadmap_milestones_goal_check", sql`length(btrim(${t.goal})) > 0`),
  ],
);

export const roadmapTasks = pgTable(
  "roadmap_tasks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: text("owner_id").notNull(),
    versionId: uuid("version_id").notNull(),
    milestoneId: uuid("milestone_id").notNull(),
    taskKey: text("task_key").notNull(),
    skillSlug: varchar("skill_slug", { length: 80 })
      .notNull()
      .references(() => skills.slug),
    purpose: text("purpose").$type<RoadmapTask["purpose"]>().notNull(),
    position: integer("position").notNull(),
    objective: text("objective").notNull(),
    activity: text("activity").notNull(),
    completionCriteria: jsonb("completion_criteria")
      .$type<RoadmapTask["completionCriteria"]>()
      .notNull(),
    evidence: jsonb("evidence").$type<RoadmapTask["evidence"]>().notNull(),
    explanation: jsonb("explanation").$type<RoadmapTask["explanation"]>().notNull(),
  },
  (t) => [
    foreignKey({
      name: "roadmap_tasks_owner_version_milestone_fk",
      columns: [t.ownerId, t.versionId, t.milestoneId],
      foreignColumns: [
        roadmapMilestones.ownerId,
        roadmapMilestones.versionId,
        roadmapMilestones.id,
      ],
    }).onDelete("cascade"),
    unique("roadmap_tasks_owner_id_unique").on(t.ownerId, t.id),
    unique("roadmap_tasks_version_key_unique").on(t.versionId, t.taskKey),
    unique("roadmap_tasks_milestone_position_unique").on(t.milestoneId, t.position),
    index("roadmap_tasks_milestone_idx").on(t.milestoneId),
    check(
      "roadmap_tasks_purpose_check",
      sql`${t.purpose} IN ('practice', 'gather-evidence', 'apply')`,
    ),
    check("roadmap_tasks_position_check", sql`${t.position} > 0`),
    check(
      "roadmap_tasks_text_check",
      sql`length(btrim(${t.taskKey})) > 0 AND length(btrim(${t.objective})) > 0 AND length(btrim(${t.activity})) > 0`,
    ),
    check(
      "roadmap_tasks_completion_criteria_check",
      sql`CASE WHEN jsonb_typeof(${t.completionCriteria}) = 'array'
        THEN jsonb_array_length(${t.completionCriteria}) > 0
          AND NOT jsonb_path_exists(${t.completionCriteria}, '$[*] ? (@.type() != "string" || @ like_regex "^[[:space:]]*$")')
        ELSE false END`,
    ),
    check(
      "roadmap_tasks_evidence_shape_check",
      sql`(
        jsonb_typeof(${t.evidence}) = 'object'
        AND ${t.evidence} ?& ARRAY['assessment', 'selfReported', 'limitation']
        AND ${t.evidence} - ARRAY['assessment', 'selfReported', 'limitation'] = '{}'::jsonb
        AND jsonb_typeof(${t.evidence}->'assessment') IN ('object', 'null')
        AND jsonb_typeof(${t.evidence}->'selfReported') IN ('object', 'null')
        AND (${t.evidence}->'limitation' = 'null'::jsonb
          OR ${t.evidence}->>'limitation' IN ('no-assessment-evidence', 'single-question', 'different-role-diagnostic'))
      ) IS TRUE`,
    ),
    check(
      "roadmap_tasks_explanation_shape_check",
      sql`(
        jsonb_typeof(${t.explanation}) = 'object'
        AND ${t.explanation} - ARRAY['roleRationale', 'source', 'evidenceReason'] = '{}'::jsonb
        AND jsonb_typeof(${t.explanation}->'roleRationale') = 'string'
        AND length(btrim(${t.explanation}->>'roleRationale')) > 0
        AND jsonb_typeof(${t.explanation}->'evidenceReason') = 'string'
        AND length(btrim(${t.explanation}->>'evidenceReason')) > 0
        AND jsonb_typeof(${t.explanation}->'source') = 'object'
        AND (${t.explanation}->'source') - ARRAY['title', 'url'] = '{}'::jsonb
        AND jsonb_typeof(${t.explanation}->'source'->'title') = 'string'
        AND length(btrim(${t.explanation}->'source'->>'title')) > 0
        AND jsonb_typeof(${t.explanation}->'source'->'url') = 'string'
        AND ${t.explanation}->'source'->>'url' ~ '^https://[^[:space:]]+$'
      ) IS TRUE`,
    ),
  ],
);

export const roadmapTaskCompletions = pgTable(
  "roadmap_task_completions",
  {
    ownerId: text("owner_id").notNull(),
    taskId: uuid("task_id").notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    carriedFromTaskId: uuid("carried_from_task_id"),
  },
  (t) => [
    primaryKey({ name: "roadmap_task_completions_pk", columns: [t.ownerId, t.taskId] }),
    foreignKey({
      name: "roadmap_completions_owner_task_fk",
      columns: [t.ownerId, t.taskId],
      foreignColumns: [roadmapTasks.ownerId, roadmapTasks.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "roadmap_completions_owner_source_task_fk",
      columns: [t.ownerId, t.carriedFromTaskId],
      foreignColumns: [roadmapTasks.ownerId, roadmapTasks.id],
    }),
    index("roadmap_completions_carry_source_idx")
      .on(t.ownerId, t.carriedFromTaskId)
      .where(sql`${t.carriedFromTaskId} IS NOT NULL`),
    check(
      "roadmap_completions_distinct_source_check",
      sql`${t.carriedFromTaskId} <> ${t.taskId}`,
    ),
  ],
);
