CREATE TYPE "public"."email_code_purpose" AS ENUM('login', 'password_reset');--> statement-breakpoint
CREATE TABLE "invites" (
	"email" text PRIMARY KEY NOT NULL,
	"invited_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "email_login_codes" ADD COLUMN "purpose" "email_code_purpose" DEFAULT 'login' NOT NULL;