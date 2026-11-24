-- Per-user feature flags (2026-11-23): a hidden category (CategoryPlugin.defaultEnabled false) is
-- tested in production by admins and by users given its flag (ops flag:user) before it launches.
CREATE TABLE "feature_flag_users" (
	"flag" text NOT NULL,
	"user_id" uuid NOT NULL,
	"enabled" boolean NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "feature_flag_users_flag_user_id_pk" PRIMARY KEY("flag","user_id")
);
--> statement-breakpoint
ALTER TABLE "feature_flag_users" ADD CONSTRAINT "feature_flag_users_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "feature_flag_users_user_idx" ON "feature_flag_users" USING btree ("user_id");