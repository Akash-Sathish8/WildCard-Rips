ALTER TABLE "withdrawals" ADD COLUMN "payout_status" text;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_expected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_expected_by" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_arrived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_checked_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "withdrawals_payout_open_idx" ON "withdrawals" USING btree ("payout_checked_at") WHERE "withdrawals"."status" = 'paid' AND "withdrawals"."payout_method" = 'whop_bank' AND "withdrawals"."payout_arrived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "withdrawals_payout_arrived_idx" ON "withdrawals" USING btree ("payout_arrived_at") WHERE "withdrawals"."status" = 'paid' AND "withdrawals"."payout_method" = 'whop_bank' AND "withdrawals"."payout_arrived_at" IS NOT NULL;