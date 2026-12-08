CREATE TABLE "tutor_application_quota_windows" (
	"window_started_at" timestamp with time zone PRIMARY KEY NOT NULL,
	"window_expires_at" timestamp with time zone NOT NULL,
	"accepted_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tutor_application_quota_count_check" CHECK ("tutor_application_quota_windows"."accepted_count" >= 0),
	CONSTRAINT "tutor_application_quota_window_check" CHECK ("tutor_application_quota_windows"."window_expires_at" > "tutor_application_quota_windows"."window_started_at")
);
--> statement-breakpoint
CREATE TABLE "tutor_request_admissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"request_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"admission_expires_at" timestamp with time zone NOT NULL,
	"dispatch_claimed_at" timestamp with time zone,
	"dispatch_deadline_at" timestamp with time zone,
	"provider_finished_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"rejection_code" text,
	"failure_code" text,
	CONSTRAINT "tutor_admissions_owner_request_unique" UNIQUE("owner_id","request_id"),
	CONSTRAINT "tutor_admissions_status_check" CHECK ("tutor_request_admissions"."status" IN ('pending', 'accepted', 'dispatching', 'completed', 'provider_failed', 'dispatch_unknown', 'rejected', 'expired')),
	CONSTRAINT "tutor_admissions_admission_time_check" CHECK ("tutor_request_admissions"."admission_expires_at" >= "tutor_request_admissions"."created_at"),
	CONSTRAINT "tutor_admissions_dispatch_time_check" CHECK (("tutor_request_admissions"."dispatch_claimed_at" IS NULL AND "tutor_request_admissions"."dispatch_deadline_at" IS NULL)
        OR ("tutor_request_admissions"."dispatch_claimed_at" IS NOT NULL AND "tutor_request_admissions"."dispatch_deadline_at" IS NOT NULL
          AND "tutor_request_admissions"."dispatch_deadline_at" >= "tutor_request_admissions"."dispatch_claimed_at")),
	CONSTRAINT "tutor_admissions_provider_time_check" CHECK ("tutor_request_admissions"."provider_finished_at" IS NULL
        OR ("tutor_request_admissions"."dispatch_claimed_at" IS NOT NULL AND "tutor_request_admissions"."provider_finished_at" >= "tutor_request_admissions"."dispatch_claimed_at")),
	CONSTRAINT "tutor_admissions_state_time_check" CHECK ((
        ("tutor_request_admissions"."status" IN ('pending', 'accepted')
          AND "tutor_request_admissions"."dispatch_claimed_at" IS NULL
          AND "tutor_request_admissions"."dispatch_deadline_at" IS NULL
          AND "tutor_request_admissions"."provider_finished_at" IS NULL
          AND "tutor_request_admissions"."resolved_at" IS NULL)
        OR ("tutor_request_admissions"."status" = 'dispatching'
          AND "tutor_request_admissions"."dispatch_claimed_at" IS NOT NULL
          AND "tutor_request_admissions"."dispatch_deadline_at" IS NOT NULL
          AND "tutor_request_admissions"."provider_finished_at" IS NULL
          AND "tutor_request_admissions"."resolved_at" IS NULL)
        OR ("tutor_request_admissions"."status" IN ('completed', 'provider_failed')
          AND "tutor_request_admissions"."dispatch_claimed_at" IS NOT NULL
          AND "tutor_request_admissions"."dispatch_deadline_at" IS NOT NULL
          AND "tutor_request_admissions"."provider_finished_at" IS NOT NULL
          AND "tutor_request_admissions"."resolved_at" IS NOT NULL)
        OR ("tutor_request_admissions"."status" = 'dispatch_unknown'
          AND "tutor_request_admissions"."dispatch_claimed_at" IS NOT NULL
          AND "tutor_request_admissions"."dispatch_deadline_at" IS NOT NULL
          AND "tutor_request_admissions"."provider_finished_at" IS NULL
          AND "tutor_request_admissions"."resolved_at" IS NOT NULL)
        OR ("tutor_request_admissions"."status" IN ('rejected', 'expired')
          AND "tutor_request_admissions"."dispatch_claimed_at" IS NULL
          AND "tutor_request_admissions"."dispatch_deadline_at" IS NULL
          AND "tutor_request_admissions"."provider_finished_at" IS NULL
          AND "tutor_request_admissions"."resolved_at" IS NOT NULL)
      )),
	CONSTRAINT "tutor_admissions_resolution_state_check" CHECK ("tutor_request_admissions"."resolved_at" IS NULL
        OR "tutor_request_admissions"."status" IN ('completed', 'provider_failed', 'dispatch_unknown', 'rejected', 'expired')),
	CONSTRAINT "tutor_admissions_resolution_time_check" CHECK ("tutor_request_admissions"."resolved_at" IS NULL OR "tutor_request_admissions"."resolved_at" >= "tutor_request_admissions"."created_at"),
	CONSTRAINT "tutor_admissions_rejection_code_check" CHECK ("tutor_request_admissions"."rejection_code" IS NULL
        OR ("tutor_request_admissions"."status" = 'rejected' AND "tutor_request_admissions"."rejection_code" IN ('invalid-input', 'unauthenticated', 'context-unavailable', 'stale-context', 'unsupported-skill', 'rate-limited', 'feature-unavailable', 'duplicate-request'))),
	CONSTRAINT "tutor_admissions_failure_code_check" CHECK ("tutor_request_admissions"."failure_code" IS NULL
        OR ("tutor_request_admissions"."status" IN ('provider_failed', 'dispatch_unknown') AND "tutor_request_admissions"."failure_code" IN ('provider-timeout', 'provider-unavailable', 'content-unavailable', 'rate-limited', 'dispatch-unknown')))
);
--> statement-breakpoint
CREATE TABLE "tutor_student_quota_windows" (
	"owner_id" text NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"window_expires_at" timestamp with time zone NOT NULL,
	"accepted_count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tutor_student_quota_windows_owner_id_window_started_at_pk" PRIMARY KEY("owner_id","window_started_at"),
	CONSTRAINT "tutor_student_quota_count_check" CHECK ("tutor_student_quota_windows"."accepted_count" >= 0),
	CONSTRAINT "tutor_student_quota_window_check" CHECK ("tutor_student_quota_windows"."window_expires_at" > "tutor_student_quota_windows"."window_started_at")
);
--> statement-breakpoint
ALTER TABLE "tutor_request_admissions" ADD CONSTRAINT "tutor_admissions_owner_student_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."student_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tutor_student_quota_windows" ADD CONSTRAINT "tutor_student_quota_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."student_profiles"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tutor_application_quota_expiry_idx" ON "tutor_application_quota_windows" USING btree ("window_expires_at");--> statement-breakpoint
CREATE INDEX "tutor_admissions_owner_created_idx" ON "tutor_request_admissions" USING btree ("owner_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "tutor_admissions_expiry_idx" ON "tutor_request_admissions" USING btree ("admission_expires_at") WHERE "tutor_request_admissions"."status" = 'accepted';--> statement-breakpoint
CREATE INDEX "tutor_admissions_dispatch_deadline_idx" ON "tutor_request_admissions" USING btree ("dispatch_deadline_at") WHERE "tutor_request_admissions"."status" IN ('dispatching', 'dispatch_unknown');--> statement-breakpoint
CREATE INDEX "tutor_student_quota_expiry_idx" ON "tutor_student_quota_windows" USING btree ("window_expires_at");