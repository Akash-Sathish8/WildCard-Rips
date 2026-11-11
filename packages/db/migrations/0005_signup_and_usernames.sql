ALTER TABLE "users" ADD COLUMN "home_region" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "terms_accepted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "terms_version" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "username" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "collection_public" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "users_username_uq" ON "users" USING btree (lower("username"));--> statement-breakpoint
-- Accounts that finished the old sign-up (name, birthday 18+, address, "by continuing you agree")
-- count as having accepted the Terms then, and their address's state becomes their home state.
UPDATE "users" SET "terms_accepted_at" = "onboarded_at", "terms_version" = 'legacy' WHERE "onboarded_at" IS NOT NULL AND "terms_accepted_at" IS NULL;--> statement-breakpoint
UPDATE "users" u SET "home_region" = a."region" FROM "addresses" a WHERE a."user_id" = u."id" AND u."home_region" IS NULL;
