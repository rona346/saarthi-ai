CREATE TABLE "roadmap_milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"version_id" uuid NOT NULL,
	"milestone_key" text NOT NULL,
	"position" integer NOT NULL,
	"goal" text NOT NULL,
	CONSTRAINT "roadmap_milestones_owner_version_id_unique" UNIQUE("owner_id","version_id","id"),
	CONSTRAINT "roadmap_milestones_version_key_unique" UNIQUE("version_id","milestone_key"),
	CONSTRAINT "roadmap_milestones_version_position_unique" UNIQUE("version_id","position"),
	CONSTRAINT "roadmap_milestones_key_check" CHECK ("roadmap_milestones"."milestone_key" IN ('core', 'supporting')),
	CONSTRAINT "roadmap_milestones_position_check" CHECK ("roadmap_milestones"."position" > 0),
	CONSTRAINT "roadmap_milestones_goal_check" CHECK (length(btrim("roadmap_milestones"."goal")) > 0)
);
--> statement-breakpoint
CREATE TABLE "roadmap_task_completions" (
	"owner_id" text NOT NULL,
	"task_id" uuid NOT NULL,
	"completed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"carried_from_task_id" uuid,
	CONSTRAINT "roadmap_task_completions_pk" PRIMARY KEY("owner_id","task_id"),
	CONSTRAINT "roadmap_completions_distinct_source_check" CHECK ("roadmap_task_completions"."carried_from_task_id" <> "roadmap_task_completions"."task_id")
);
--> statement-breakpoint
CREATE TABLE "roadmap_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"version_id" uuid NOT NULL,
	"milestone_id" uuid NOT NULL,
	"task_key" text NOT NULL,
	"skill_slug" varchar(80) NOT NULL,
	"purpose" text NOT NULL,
	"position" integer NOT NULL,
	"objective" text NOT NULL,
	"activity" text NOT NULL,
	"completion_criteria" jsonb NOT NULL,
	"evidence" jsonb NOT NULL,
	"explanation" jsonb NOT NULL,
	CONSTRAINT "roadmap_tasks_owner_id_unique" UNIQUE("owner_id","id"),
	CONSTRAINT "roadmap_tasks_version_key_unique" UNIQUE("version_id","task_key"),
	CONSTRAINT "roadmap_tasks_milestone_position_unique" UNIQUE("milestone_id","position"),
	CONSTRAINT "roadmap_tasks_purpose_check" CHECK ("roadmap_tasks"."purpose" IN ('practice', 'gather-evidence', 'apply')),
	CONSTRAINT "roadmap_tasks_position_check" CHECK ("roadmap_tasks"."position" > 0),
	CONSTRAINT "roadmap_tasks_text_check" CHECK (length(btrim("roadmap_tasks"."task_key")) > 0 AND length(btrim("roadmap_tasks"."objective")) > 0 AND length(btrim("roadmap_tasks"."activity")) > 0),
	CONSTRAINT "roadmap_tasks_completion_criteria_check" CHECK (CASE WHEN jsonb_typeof("roadmap_tasks"."completion_criteria") = 'array'
        THEN jsonb_array_length("roadmap_tasks"."completion_criteria") > 0
          AND NOT jsonb_path_exists("roadmap_tasks"."completion_criteria", '$[*] ? (@.type() != "string" || @ like_regex "^[[:space:]]*$")')
        ELSE false END),
	CONSTRAINT "roadmap_tasks_evidence_shape_check" CHECK ((
        jsonb_typeof("roadmap_tasks"."evidence") = 'object'
        AND "roadmap_tasks"."evidence" ?& ARRAY['assessment', 'selfReported', 'limitation']
        AND "roadmap_tasks"."evidence" - ARRAY['assessment', 'selfReported', 'limitation'] = '{}'::jsonb
        AND jsonb_typeof("roadmap_tasks"."evidence"->'assessment') IN ('object', 'null')
        AND jsonb_typeof("roadmap_tasks"."evidence"->'selfReported') IN ('object', 'null')
        AND ("roadmap_tasks"."evidence"->'limitation' = 'null'::jsonb
          OR "roadmap_tasks"."evidence"->>'limitation' IN ('no-assessment-evidence', 'single-question', 'different-role-diagnostic'))
      ) IS TRUE),
	CONSTRAINT "roadmap_tasks_explanation_shape_check" CHECK ((
        jsonb_typeof("roadmap_tasks"."explanation") = 'object'
        AND "roadmap_tasks"."explanation" - ARRAY['roleRationale', 'source', 'evidenceReason'] = '{}'::jsonb
        AND jsonb_typeof("roadmap_tasks"."explanation"->'roleRationale') = 'string'
        AND length(btrim("roadmap_tasks"."explanation"->>'roleRationale')) > 0
        AND jsonb_typeof("roadmap_tasks"."explanation"->'evidenceReason') = 'string'
        AND length(btrim("roadmap_tasks"."explanation"->>'evidenceReason')) > 0
        AND jsonb_typeof("roadmap_tasks"."explanation"->'source') = 'object'
        AND ("roadmap_tasks"."explanation"->'source') - ARRAY['title', 'url'] = '{}'::jsonb
        AND jsonb_typeof("roadmap_tasks"."explanation"->'source'->'title') = 'string'
        AND length(btrim("roadmap_tasks"."explanation"->'source'->>'title')) > 0
        AND jsonb_typeof("roadmap_tasks"."explanation"->'source'->'url') = 'string'
        AND "roadmap_tasks"."explanation"->'source'->>'url' ~ '^https://[^[:space:]]+$'
      ) IS TRUE)
);
--> statement-breakpoint
CREATE TABLE "roadmap_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"roadmap_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"planning_version" integer NOT NULL,
	"catalog_version" integer NOT NULL,
	"target_role_label" text NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"save_request_id" uuid NOT NULL,
	CONSTRAINT "roadmap_versions_owner_id_unique" UNIQUE("owner_id","id"),
	CONSTRAINT "roadmap_versions_roadmap_revision_unique" UNIQUE("roadmap_id","revision"),
	CONSTRAINT "roadmap_versions_owner_request_unique" UNIQUE("owner_id","save_request_id"),
	CONSTRAINT "roadmap_versions_positive_check" CHECK ("roadmap_versions"."revision" > 0 AND "roadmap_versions"."planning_version" > 0 AND "roadmap_versions"."catalog_version" > 0),
	CONSTRAINT "roadmap_versions_role_label_check" CHECK (length(btrim("roadmap_versions"."target_role_label")) > 0),
	CONSTRAINT "roadmap_versions_content_hash_check" CHECK ("roadmap_versions"."content_hash" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "student_roadmaps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"target_role_slug" varchar(80) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "student_roadmaps_owner_id_unique" UNIQUE("owner_id","id"),
	CONSTRAINT "student_roadmaps_archive_time_check" CHECK ("student_roadmaps"."archived_at" >= "student_roadmaps"."created_at")
);
--> statement-breakpoint
ALTER TABLE "roadmap_milestones" ADD CONSTRAINT "roadmap_milestones_owner_version_fk" FOREIGN KEY ("owner_id","version_id") REFERENCES "public"."roadmap_versions"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roadmap_task_completions" ADD CONSTRAINT "roadmap_completions_owner_task_fk" FOREIGN KEY ("owner_id","task_id") REFERENCES "public"."roadmap_tasks"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roadmap_task_completions" ADD CONSTRAINT "roadmap_completions_owner_source_task_fk" FOREIGN KEY ("owner_id","carried_from_task_id") REFERENCES "public"."roadmap_tasks"("owner_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_tasks_skill_slug_skills_slug_fk" FOREIGN KEY ("skill_slug") REFERENCES "public"."skills"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roadmap_tasks" ADD CONSTRAINT "roadmap_tasks_owner_version_milestone_fk" FOREIGN KEY ("owner_id","version_id","milestone_id") REFERENCES "public"."roadmap_milestones"("owner_id","version_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "roadmap_versions" ADD CONSTRAINT "roadmap_versions_owner_roadmap_fk" FOREIGN KEY ("owner_id","roadmap_id") REFERENCES "public"."student_roadmaps"("owner_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_roadmaps" ADD CONSTRAINT "student_roadmaps_owner_id_student_profiles_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."student_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_roadmaps" ADD CONSTRAINT "student_roadmaps_target_role_slug_career_roles_slug_fk" FOREIGN KEY ("target_role_slug") REFERENCES "public"."career_roles"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "roadmap_completions_carry_source_idx" ON "roadmap_task_completions" USING btree ("owner_id","carried_from_task_id") WHERE "roadmap_task_completions"."carried_from_task_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "roadmap_tasks_milestone_idx" ON "roadmap_tasks" USING btree ("milestone_id");--> statement-breakpoint
CREATE UNIQUE INDEX "student_roadmaps_one_active_per_owner" ON "student_roadmaps" USING btree ("owner_id") WHERE "student_roadmaps"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "student_roadmaps_owner_history_idx" ON "student_roadmaps" USING btree ("owner_id","created_at" DESC NULLS LAST);