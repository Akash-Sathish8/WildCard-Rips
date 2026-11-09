ALTER TABLE "auth_identities" ADD COLUMN "refresh_token_enc" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deleted_at" timestamp with time zone;