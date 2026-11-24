-- USDC on Solana (2026-11-24): players send USDC to Wildcard's Altitude account; a watcher reads the
-- account's transactions into chain_transfers and credits the deposit whose exact amount matches
-- (deposits_usdc_pending_amount_uq keeps open USDC amounts unique). Withdrawals can be paid in USDC to
-- the address the player saved (payout_destinations), copied onto the withdrawal when requested.
CREATE TABLE "chain_cursors" (
	"account" text PRIMARY KEY NOT NULL,
	"last_signature" text,
	"last_slot" bigint,
	"last_success_at" timestamp with time zone,
	"last_error" text,
	"last_error_at" timestamp with time zone,
	"lease_until" timestamp with time zone,
	"lease_owner" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chain_transfers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"signature" text NOT NULL,
	"account" text NOT NULL,
	"slot" bigint NOT NULL,
	"block_time" timestamp with time zone,
	"direction" text NOT NULL,
	"amount_micro" bigint NOT NULL,
	"counterparty" text,
	"counterparty_token_account" text,
	"status" text NOT NULL,
	"deposit_id" uuid,
	"withdrawal_id" uuid,
	"note" text,
	"raw" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "chain_transfers_signature_unique" UNIQUE("signature"),
	CONSTRAINT "chain_transfers_direction_known" CHECK ("chain_transfers"."direction" IN ('in', 'out', 'none')),
	CONSTRAINT "chain_transfers_status_known" CHECK ("chain_transfers"."status" IN ('received', 'credited', 'unmatched', 'ignored', 'manual_credit', 'refunded', 'outgoing', 'payout')),
	CONSTRAINT "chain_transfers_amount_nonneg" CHECK ("chain_transfers"."amount_micro" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payout_destinations" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"method" text NOT NULL,
	"address" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payout_destinations_method_known" CHECK ("payout_destinations"."method" IN ('usdc_solana', 'bank')),
	CONSTRAINT "payout_destinations_address" CHECK (("payout_destinations"."method" = 'usdc_solana') = ("payout_destinations"."address" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "deposits" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_method" text;--> statement-breakpoint
ALTER TABLE "withdrawals" ADD COLUMN "payout_address" text;--> statement-breakpoint
ALTER TABLE "chain_transfers" ADD CONSTRAINT "chain_transfers_deposit_id_deposits_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."deposits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chain_transfers" ADD CONSTRAINT "chain_transfers_withdrawal_id_withdrawals_id_fk" FOREIGN KEY ("withdrawal_id") REFERENCES "public"."withdrawals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_destinations" ADD CONSTRAINT "payout_destinations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chain_transfers_status_idx" ON "chain_transfers" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "chain_transfers_deposit_uq" ON "chain_transfers" USING btree ("deposit_id") WHERE "chain_transfers"."deposit_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "chain_transfers_withdrawal_uq" ON "chain_transfers" USING btree ("withdrawal_id") WHERE "chain_transfers"."withdrawal_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "deposits_usdc_pending_amount_uq" ON "deposits" USING btree ("amount_cents") WHERE "deposits"."provider" = 'usdc' AND "deposits"."status" = 'pending' AND "deposits"."provider_ref" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "withdrawals_usdc_reference_uq" ON "withdrawals" USING btree ("reference") WHERE "withdrawals"."payout_method" = 'usdc_solana' AND "withdrawals"."reference" IS NOT NULL;