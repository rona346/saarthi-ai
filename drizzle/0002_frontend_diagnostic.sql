CREATE TABLE "assessment_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"version_id" text NOT NULL,
	"attempt_number" integer NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"total_points" integer,
	"max_points" integer,
	CONSTRAINT "assessment_attempt_number_unique" UNIQUE("user_id","version_id","attempt_number"),
	CONSTRAINT "assessment_attempt_id_version_unique" UNIQUE("id","version_id"),
	CONSTRAINT "assessment_attempt_number_check" CHECK ("assessment_attempts"."attempt_number" BETWEEN 1 AND 3),
	CONSTRAINT "assessment_submission_check" CHECK (
    ("assessment_attempts"."submitted_at" IS NULL AND "assessment_attempts"."total_points" IS NULL AND "assessment_attempts"."max_points" IS NULL)
    OR ("assessment_attempts"."submitted_at" IS NOT NULL AND "assessment_attempts"."total_points" IS NOT NULL AND "assessment_attempts"."max_points" IS NOT NULL
      AND "assessment_attempts"."max_points" > 0 AND "assessment_attempts"."total_points" BETWEEN 0 AND "assessment_attempts"."max_points")
  )
);
--> statement-breakpoint
CREATE TABLE "assessment_questions" (
	"version_id" text NOT NULL,
	"question_id" text NOT NULL,
	"skill_slug" text NOT NULL,
	"position" integer NOT NULL,
	"kind" text NOT NULL,
	"max_points" integer NOT NULL,
	CONSTRAINT "assessment_questions_pk" PRIMARY KEY("version_id","question_id"),
	CONSTRAINT "assessment_question_position_unique" UNIQUE("version_id","position"),
	CONSTRAINT "assessment_question_points_positive" CHECK ("assessment_questions"."max_points" > 0 AND "assessment_questions"."position" > 0),
	CONSTRAINT "assessment_question_kind_check" CHECK ("assessment_questions"."kind" IN ('mcq', 'code', 'practical'))
);
--> statement-breakpoint
CREATE TABLE "assessment_responses" (
	"attempt_id" uuid NOT NULL,
	"version_id" text NOT NULL,
	"question_id" text NOT NULL,
	"answers" jsonb NOT NULL,
	"awarded_points" integer,
	"feedback" jsonb,
	CONSTRAINT "assessment_responses_pk" PRIMARY KEY("attempt_id","question_id"),
	CONSTRAINT "assessment_response_score_check" CHECK (
    ("assessment_responses"."awarded_points" IS NULL AND "assessment_responses"."feedback" IS NULL)
    OR ("assessment_responses"."awarded_points" IS NOT NULL AND "assessment_responses"."awarded_points" >= 0 AND "assessment_responses"."feedback" IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE TABLE "assessment_skill_evidence" (
	"attempt_id" uuid NOT NULL,
	"skill_slug" text NOT NULL,
	"awarded_points" integer NOT NULL,
	"max_points" integer NOT NULL,
	"question_count" integer NOT NULL,
	CONSTRAINT "assessment_skill_evidence_pk" PRIMARY KEY("attempt_id","skill_slug"),
	CONSTRAINT "assessment_skill_evidence_points_check" CHECK (
    "assessment_skill_evidence"."question_count" > 0 AND "assessment_skill_evidence"."max_points" > 0 AND "assessment_skill_evidence"."awarded_points" BETWEEN 0 AND "assessment_skill_evidence"."max_points"
  )
);
--> statement-breakpoint
CREATE TABLE "assessment_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"role_slug" text NOT NULL,
	"version" integer NOT NULL,
	"fingerprint" text NOT NULL,
	CONSTRAINT "assessment_role_version_unique" UNIQUE("role_slug","version"),
	CONSTRAINT "assessment_version_positive" CHECK ("assessment_versions"."version" > 0)
);
--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_user_id_student_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."student_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_attempts" ADD CONSTRAINT "assessment_attempts_version_id_assessment_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."assessment_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_version_id_assessment_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."assessment_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_questions" ADD CONSTRAINT "assessment_questions_skill_slug_skills_slug_fk" FOREIGN KEY ("skill_slug") REFERENCES "public"."skills"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_responses" ADD CONSTRAINT "assessment_response_attempt_version_fk" FOREIGN KEY ("attempt_id","version_id") REFERENCES "public"."assessment_attempts"("id","version_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_responses" ADD CONSTRAINT "assessment_response_question_version_fk" FOREIGN KEY ("version_id","question_id") REFERENCES "public"."assessment_questions"("version_id","question_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_skill_evidence" ADD CONSTRAINT "assessment_skill_evidence_attempt_id_assessment_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."assessment_attempts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_skill_evidence" ADD CONSTRAINT "assessment_skill_evidence_skill_slug_skills_slug_fk" FOREIGN KEY ("skill_slug") REFERENCES "public"."skills"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assessment_versions" ADD CONSTRAINT "assessment_versions_role_slug_career_roles_slug_fk" FOREIGN KEY ("role_slug") REFERENCES "public"."career_roles"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assessment_one_active_per_student" ON "assessment_attempts" USING btree ("user_id") WHERE "assessment_attempts"."submitted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "assessment_attempt_history_idx" ON "assessment_attempts" USING btree ("user_id","started_at");--> statement-breakpoint
INSERT INTO "assessment_versions" ("id", "role_slug", "version", "fingerprint")
VALUES ('frontend-v1', 'frontend-developer', 1, '2e2e624bc21e9851eaa420a4fc7912f323036d0c78591f8306e498e9873423f7');--> statement-breakpoint
INSERT INTO "assessment_questions" ("version_id", "question_id", "skill_slug", "position", "kind", "max_points") VALUES
  ('frontend-v1', 'semantic-article', 'html', 1, 'mcq', 1),
  ('frontend-v1', 'selector-specificity', 'css', 2, 'mcq', 1),
  ('frontend-v1', 'array-filter', 'javascript', 3, 'mcq', 1),
  ('frontend-v1', 'button-default', 'html', 4, 'code', 1),
  ('frontend-v1', 'async-return', 'javascript', 5, 'code', 1),
  ('frontend-v1', 'label-association', 'accessibility', 6, 'code', 1),
  ('frontend-v1', 'flex-card-repair', 'css', 7, 'practical', 2),
  ('frontend-v1', 'icon-control-repair', 'accessibility', 8, 'practical', 2);
