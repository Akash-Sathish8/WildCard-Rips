DROP INDEX "withdrawals_payout_open_idx";--> statement-breakpoint
DROP INDEX "withdrawals_payout_arrived_idx";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payout_own_method_id" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payout_own_kind" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payout_own_label" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payout_own_supported_id" text;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_label" text;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_source" text;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_transfer_id" text;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_return_transfer_id" text;--> statement-breakpoint
CREATE INDEX "withdrawals_payout_open_idx" ON "withdrawals" USING btree ("payout_checked_at") WHERE "withdrawals"."status" = 'paid' AND "withdrawals"."payout_method" IN ('whop_bank', 'whop_own') AND "withdrawals"."payout_arrived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "withdrawals_payout_arrived_idx" ON "withdrawals" USING btree ("payout_arrived_at") WHERE "withdrawals"."status" = 'paid' AND "withdrawals"."payout_method" IN ('whop_bank', 'whop_own') AND "withdrawals"."payout_arrived_at" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_payout_own_method_id_unique" UNIQUE("payout_own_method_id");