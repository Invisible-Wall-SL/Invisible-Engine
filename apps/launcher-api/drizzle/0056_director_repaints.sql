CREATE TABLE "director_repaints" (
	"source_project_key" text PRIMARY KEY NOT NULL,
	"copy_project_key" text NOT NULL,
	"owner_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ready_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "director_repaints" ADD CONSTRAINT "director_repaints_source_project_key_projects_key_fk" FOREIGN KEY ("source_project_key") REFERENCES "public"."projects"("key") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "director_repaints" ADD CONSTRAINT "director_repaints_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "director_repaints_copy_idx" ON "director_repaints" USING btree ("copy_project_key");