CREATE TABLE "career_roles" (
	"slug" varchar(80) PRIMARY KEY NOT NULL,
	"label" varchar(120) NOT NULL,
	CONSTRAINT "career_roles_label_unique" UNIQUE("label")
);
--> statement-breakpoint
CREATE TABLE "skills" (
	"slug" varchar(80) PRIMARY KEY NOT NULL,
	"label" varchar(120) NOT NULL,
	CONSTRAINT "skills_label_unique" UNIQUE("label")
);
--> statement-breakpoint
CREATE TABLE "student_career_goals" (
	"user_id" text PRIMARY KEY NOT NULL,
	"role_slug" varchar(80) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "student_career_interests" (
	"user_id" text NOT NULL,
	"role_slug" varchar(80) NOT NULL,
	CONSTRAINT "student_career_interests_user_id_role_slug_pk" PRIMARY KEY("user_id","role_slug")
);
--> statement-breakpoint
CREATE TABLE "student_profiles" (
	"user_id" text PRIMARY KEY NOT NULL,
	"education_level" text NOT NULL,
	"program" varchar(120) NOT NULL,
	"academic_status" text NOT NULL,
	"completed_step" smallint DEFAULT 1 NOT NULL,
	"skills_skipped" boolean,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_profiles_education_level_check" CHECK ("student_profiles"."education_level" IN ('diploma', 'undergraduate', 'postgraduate', 'other')),
	CONSTRAINT "student_profiles_program_check" CHECK (length(btrim("student_profiles"."program")) > 0),
	CONSTRAINT "student_profiles_academic_status_check" CHECK ("student_profiles"."academic_status" IN ('year-1', 'year-2', 'year-3', 'year-4', 'year-5-plus', 'graduated')),
	CONSTRAINT "student_profiles_completed_step_check" CHECK ("student_profiles"."completed_step" BETWEEN 1 AND 3),
	CONSTRAINT "student_profiles_completion_check" CHECK (
    ("student_profiles"."completed_step" = 3 AND "student_profiles"."completed_at" IS NOT NULL AND "student_profiles"."skills_skipped" IS NOT NULL)
    OR ("student_profiles"."completed_step" < 3 AND "student_profiles"."completed_at" IS NULL AND "student_profiles"."skills_skipped" IS NULL)
  )
);
--> statement-breakpoint
CREATE TABLE "student_self_reported_skills" (
	"user_id" text NOT NULL,
	"skill_slug" varchar(80) NOT NULL,
	"confidence" smallint NOT NULL,
	CONSTRAINT "student_self_reported_skills_user_id_skill_slug_pk" PRIMARY KEY("user_id","skill_slug"),
	CONSTRAINT "student_self_reported_skills_confidence_check" CHECK ("student_self_reported_skills"."confidence" BETWEEN 1 AND 4)
);
--> statement-breakpoint
ALTER TABLE "student_career_goals" ADD CONSTRAINT "student_career_goals_user_id_student_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."student_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_career_goals" ADD CONSTRAINT "student_career_goals_role_slug_career_roles_slug_fk" FOREIGN KEY ("role_slug") REFERENCES "public"."career_roles"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_career_interests" ADD CONSTRAINT "student_career_interests_user_id_student_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."student_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_career_interests" ADD CONSTRAINT "student_career_interests_role_slug_career_roles_slug_fk" FOREIGN KEY ("role_slug") REFERENCES "public"."career_roles"("slug") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_profiles" ADD CONSTRAINT "student_profiles_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_self_reported_skills" ADD CONSTRAINT "student_self_reported_skills_user_id_student_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."student_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_self_reported_skills" ADD CONSTRAINT "student_self_reported_skills_skill_slug_skills_slug_fk" FOREIGN KEY ("skill_slug") REFERENCES "public"."skills"("slug") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
INSERT INTO "public"."career_roles" ("slug", "label") VALUES
  ('frontend-developer', 'Frontend Developer'),
  ('backend-developer', 'Backend Developer'),
  ('data-analyst', 'Data Analyst'),
  ('product-designer', 'Product Designer'),
  ('software-tester', 'Software Tester');
--> statement-breakpoint
INSERT INTO "public"."skills" ("slug", "label") VALUES
  ('html', 'HTML'),
  ('css', 'CSS'),
  ('javascript', 'JavaScript'),
  ('react', 'React'),
  ('git', 'Git'),
  ('sql', 'SQL'),
  ('python', 'Python'),
  ('accessibility', 'Web accessibility'),
  ('wireframing', 'Wireframing'),
  ('software-testing', 'Software testing');
