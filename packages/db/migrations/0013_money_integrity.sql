-- Money integrity (review 2026-11-21 #11 #15 #22 #25 #36 #39): payments holds on users, withdrawals
-- that come back after being paid ('returned'), our own refund/void ids, and every card decline.
-- A user's receivable (kind 'user_receivable', asset) is a ledger account like user_cash; it holds
-- the part of a reversed deposit the balance couldn't cover, and never goes below zero.
-- ADD VALUE runs inside the migrator's transaction (Postgres 12+); nothing here uses 'returned', and a
-- later migration in the same batch must not either.
ALTER TYPE "public"."withdrawal_status" ADD VALUE 'returned';--> statement-breakpoint
CREATE TABLE "deposit_refunds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deposit_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"payment_ref" text NOT NULL,
	"provider_ref" text NOT NULL,
	"kind" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposit_refunds_kind_known" CHECK ("deposit_refunds"."kind" IN ('refund', 'void')),
	CONSTRAINT "deposit_refunds_amount_nonneg" CHECK ("deposit_refunds"."amount_cents" >= 0)
);
--> statement-breakpoint
CREATE TABLE "payment_declines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"deposit_id" uuid,
	"provider" text NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "payments_hold_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "hold_reason" text;--> statement-breakpoint
ALTER TABLE "deposit_refunds" ADD CONSTRAINT "deposit_refunds_deposit_id_deposits_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."deposits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_declines" ADD CONSTRAINT "payment_declines_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_declines" ADD CONSTRAINT "payment_declines_deposit_id_deposits_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."deposits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "deposit_refunds_provider_ref_uq" ON "deposit_refunds" USING btree ("provider","provider_ref");--> statement-breakpoint
CREATE INDEX "deposit_refunds_payment_idx" ON "deposit_refunds" USING btree ("provider","payment_ref");--> statement-breakpoint
CREATE INDEX "payment_declines_user_idx" ON "payment_declines" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_declines_deposit_idx" ON "payment_declines" USING btree ("deposit_id");--> statement-breakpoint
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_user_receivable_nonneg" CHECK ("ledger_accounts"."kind" <> 'user_receivable' OR "ledger_accounts"."balance" >= 0);