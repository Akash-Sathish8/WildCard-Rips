ALTER TABLE "withdrawals" ADD COLUMN "payout_promised_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_promised_by" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_delayed" boolean;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_receive_cents" bigint;