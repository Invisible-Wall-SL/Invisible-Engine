CREATE TABLE "info_shot_jobs" (
	"job_ref" text PRIMARY KEY NOT NULL,
	"client_key" text NOT NULL,
	"project_key" text NOT NULL,
	"source" text NOT NULL,
	"snapshot_id" text,
	"reason" text NOT NULL,
	"requested_by" text,
	"state" text NOT NULL,
	"basis" text,
	"draft_id" text,
	"slots" integer,
	"result" jsonb,
	"error" text,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "info_shot_jobs_state_check" CHECK ("info_shot_jobs"."state" in ('queued', 'playing', 'applied', 'failed', 'expired')),
	CONSTRAINT "info_shot_jobs_reason_check" CHECK ("info_shot_jobs"."reason" in ('manual', 'publish')),
	CONSTRAINT "info_shot_jobs_source_check" CHECK ("info_shot_jobs"."source" in ('project', 'snapshot') and ("info_shot_jobs"."source" = 'snapshot') = ("info_shot_jobs"."snapshot_id" is not null)),
	CONSTRAINT "info_shot_jobs_finished_check" CHECK (("info_shot_jobs"."state" in ('queued', 'playing')) = ("info_shot_jobs"."finished_at" is null))
);
--> statement-breakpoint
ALTER TABLE "info_shot_jobs" ADD CONSTRAINT "info_shot_jobs_project_key_projects_key_fk" FOREIGN KEY ("project_key") REFERENCES "public"."projects"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "info_shot_jobs" ADD CONSTRAINT "info_shot_jobs_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "info_shot_jobs_project_idx" ON "info_shot_jobs" USING btree ("project_key","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "info_shot_jobs_active_idx" ON "info_shot_jobs" USING btree ("project_key") WHERE "info_shot_jobs"."state" in ('queued', 'playing');