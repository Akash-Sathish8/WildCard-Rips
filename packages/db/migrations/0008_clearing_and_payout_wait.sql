ALTER TABLE "deposits" ADD COLUMN "clears_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payout_changed_at" timestamp with time zone;