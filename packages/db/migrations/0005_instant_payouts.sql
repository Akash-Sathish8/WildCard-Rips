ALTER TABLE "users" ADD COLUMN "payout_instant_method_id" text;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_speed" text DEFAULT 'standard' NOT NULL;