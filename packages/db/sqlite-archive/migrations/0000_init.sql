CREATE TABLE `addresses` (
	`user_id` text PRIMARY KEY NOT NULL,
	`recipient_name` text,
	`line1` text NOT NULL,
	`line2` text,
	`city` text NOT NULL,
	`region` text NOT NULL,
	`postal_code` text NOT NULL,
	`country` text DEFAULT 'US' NOT NULL,
	`verified_at` integer,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `audit_log` (
	`id` integer PRIMARY KEY DEFAULT NULL NOT NULL,
	`actor_user_id` text,
	`actor_type` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` text NOT NULL,
	`before` text,
	`after` text,
	`reason` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `audit_log_entity_idx` ON `audit_log` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE TABLE `auth_identities` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`subject` text NOT NULL,
	`email` text,
	`refresh_token_enc` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `auth_identities_provider_subject_idx` ON `auth_identities` (`provider`,`subject`);--> statement-breakpoint
CREATE INDEX `auth_identities_user_idx` ON `auth_identities` (`user_id`);--> statement-breakpoint
CREATE TABLE `blocked_regions` (
	`code` text PRIMARY KEY NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `chain_cursors` (
	`account` text PRIMARY KEY NOT NULL,
	`last_signature` text,
	`last_slot` integer,
	`last_success_at` integer,
	`last_error` text,
	`last_error_at` integer,
	`lease_until` integer,
	`lease_owner` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `chain_transfers` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`signature` text NOT NULL,
	`account` text NOT NULL,
	`slot` integer NOT NULL,
	`block_time` integer,
	`direction` text NOT NULL,
	`amount_micro` integer NOT NULL,
	`counterparty` text,
	`counterparty_token_account` text,
	`status` text NOT NULL,
	`deposit_id` text,
	`withdrawal_id` text,
	`note` text,
	`raw` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`deposit_id`) REFERENCES `deposits`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`withdrawal_id`) REFERENCES `withdrawals`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "chain_transfers_direction_known" CHECK("chain_transfers"."direction" IN ('in', 'out', 'none')),
	CONSTRAINT "chain_transfers_status_known" CHECK("chain_transfers"."status" IN ('received', 'credited', 'unmatched', 'ignored', 'manual_credit', 'refunded', 'outgoing', 'payout')),
	CONSTRAINT "chain_transfers_amount_nonneg" CHECK("chain_transfers"."amount_micro" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `chain_transfers_signature_unique` ON `chain_transfers` (`signature`);--> statement-breakpoint
CREATE INDEX `chain_transfers_status_idx` ON `chain_transfers` (`status`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `chain_transfers_deposit_uq` ON `chain_transfers` (`deposit_id`) WHERE "chain_transfers"."deposit_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `chain_transfers_withdrawal_uq` ON `chain_transfers` (`withdrawal_id`) WHERE "chain_transfers"."withdrawal_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `deposit_refunds` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`deposit_id` text NOT NULL,
	`provider` text NOT NULL,
	`payment_ref` text NOT NULL,
	`provider_ref` text NOT NULL,
	`kind` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`deposit_id`) REFERENCES `deposits`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "deposit_refunds_kind_known" CHECK("deposit_refunds"."kind" IN ('refund', 'void')),
	CONSTRAINT "deposit_refunds_amount_nonneg" CHECK("deposit_refunds"."amount_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deposit_refunds_provider_ref_uq` ON `deposit_refunds` (`provider`,`provider_ref`);--> statement-breakpoint
CREATE INDEX `deposit_refunds_payment_idx` ON `deposit_refunds` (`provider`,`payment_ref`);--> statement-breakpoint
CREATE TABLE `deposits` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`provider_ref` text,
	`amount_cents` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`idempotency_key` text NOT NULL,
	`ledger_transaction_id` text,
	`failure_reason` text,
	`expires_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`ledger_transaction_id`) REFERENCES `ledger_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "deposits_positive" CHECK("deposits"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `deposits_provider_ref_unique` ON `deposits` (`provider_ref`);--> statement-breakpoint
CREATE UNIQUE INDEX `deposits_user_idem_uq` ON `deposits` (`user_id`,`idempotency_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `deposits_usdc_pending_amount_uq` ON `deposits` (`amount_cents`) WHERE "deposits"."provider" = 'usdc' AND "deposits"."status" = 'pending' AND "deposits"."provider_ref" IS NULL;--> statement-breakpoint
CREATE TABLE `email_login_codes` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`email` text NOT NULL,
	`code_hash` text NOT NULL,
	`pending_password_hash` text,
	`purpose` text DEFAULT 'login' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`expires_at` integer NOT NULL,
	`consumed_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE INDEX `email_login_codes_email_idx` ON `email_login_codes` (`email`,`created_at`);--> statement-breakpoint
CREATE TABLE `fairness_seeds` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`user_id` text NOT NULL,
	`server_seed_enc` text NOT NULL,
	`server_seed_hash` text NOT NULL,
	`server_seed_revealed` text,
	`client_seed` text NOT NULL,
	`next_nonce` integer DEFAULT 0 NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`revealed_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `fairness_seeds_user_active_uq` ON `fairness_seeds` (`user_id`) WHERE "fairness_seeds"."status" = 'active';--> statement-breakpoint
CREATE TABLE `feature_flag_users` (
	`flag` text NOT NULL,
	`user_id` text NOT NULL,
	`enabled` integer NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`flag`, `user_id`),
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `feature_flag_users_user_idx` ON `feature_flag_users` (`user_id`);--> statement-breakpoint
CREATE TABLE `feature_flags` (
	`flag` text NOT NULL,
	`region` text NOT NULL,
	`enabled` integer NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	PRIMARY KEY(`flag`, `region`)
);
--> statement-breakpoint
CREATE TABLE `idempotency_keys` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`principal` text NOT NULL,
	`scope` text NOT NULL,
	`key` text NOT NULL,
	`request_hash` text NOT NULL,
	`response_status` integer NOT NULL,
	`response_body` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `idempotency_keys_uq` ON `idempotency_keys` (`principal`,`scope`,`key`);--> statement-breakpoint
CREATE TABLE `invites` (
	`email` text PRIMARY KEY NOT NULL,
	`invited_by` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`accepted_at` integer,
	`revoked_at` integer
);
--> statement-breakpoint
CREATE TABLE `items` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`category_id` text NOT NULL,
	`title` text NOT NULL,
	`product_key` text,
	`attributes` text NOT NULL,
	`status` text DEFAULT 'pending_auth' NOT NULL,
	`owner_user_id` text,
	`cost_basis_cents` integer NOT NULL,
	`oracle_fmv_cents` integer,
	`oracle_fmv_source` text,
	`oracle_fmv_at` integer,
	`fmv_override_cents` integer,
	`fmv_override_reason` text,
	`fmv_override_at` integer,
	`fmv_cents` integer GENERATED ALWAYS AS (COALESCE(fmv_override_cents, oracle_fmv_cents)) VIRTUAL,
	`auth_result` text,
	`authenticated_at` integer,
	`vault_provider` text DEFAULT 'internal' NOT NULL,
	`storage_location` text,
	`photos` text DEFAULT '[]' NOT NULL,
	`photo_credit` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "items_cost_nonneg" CHECK("items"."cost_basis_cents" >= 0),
	CONSTRAINT "items_owner_matches_status" CHECK(("items"."status" IN ('owned','ship_requested','shipped')) = ("items"."owner_user_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX `items_category_status_idx` ON `items` (`category_id`,`status`);--> statement-breakpoint
CREATE INDEX `items_owner_idx` ON `items` (`owner_user_id`);--> statement-breakpoint
CREATE INDEX `items_product_key_idx` ON `items` (`product_key`);--> statement-breakpoint
CREATE TABLE `job_runs` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`job` text NOT NULL,
	`run_date` text NOT NULL,
	`status` text NOT NULL,
	`attempts` integer DEFAULT 1 NOT NULL,
	`started_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`finished_at` integer,
	`report` text,
	`error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_runs_job_day_uq` ON `job_runs` (`job`,`run_date`);--> statement-breakpoint
CREATE TABLE `ledger_accounts` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`code` text NOT NULL,
	`kind` text NOT NULL,
	`type` text NOT NULL,
	`user_id` text,
	`currency` text DEFAULT 'USD' NOT NULL,
	`balance` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ledger_accounts_user_cash_no_overdraft" CHECK("ledger_accounts"."kind" <> 'user_cash' OR "ledger_accounts"."balance" <= 0),
	CONSTRAINT "ledger_accounts_user_receivable_nonneg" CHECK("ledger_accounts"."kind" <> 'user_receivable' OR "ledger_accounts"."balance" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_accounts_code_unique` ON `ledger_accounts` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_accounts_user_kind_uq` ON `ledger_accounts` (`user_id`,`kind`) WHERE "ledger_accounts"."user_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `ledger_entries` (
	`id` integer PRIMARY KEY DEFAULT NULL NOT NULL,
	`transaction_id` text NOT NULL,
	`account_id` text NOT NULL,
	`amount` integer NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `ledger_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`account_id`) REFERENCES `ledger_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ledger_entries_nonzero" CHECK("ledger_entries"."amount" <> 0)
);
--> statement-breakpoint
CREATE INDEX `ledger_entries_txn_idx` ON `ledger_entries` (`transaction_id`);--> statement-breakpoint
CREATE INDEX `ledger_entries_account_idx` ON `ledger_entries` (`account_id`,`id`);--> statement-breakpoint
CREATE TABLE `ledger_transactions` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`kind` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`description` text,
	`metadata` text DEFAULT '{}' NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ledger_transactions_idempotency_key_unique` ON `ledger_transactions` (`idempotency_key`);--> statement-breakpoint
CREATE TABLE `packs` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`slug` text NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`category_id` text NOT NULL,
	`tier` text NOT NULL,
	`shelf` text DEFAULT '' NOT NULL,
	`price_cents` integer NOT NULL,
	`target_ev_bps` integer NOT NULL,
	`ev_band_low_bps` integer NOT NULL,
	`ev_band_high_bps` integer NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`paused_reason` text,
	`paused_by` text,
	`paused_at` integer,
	`image_url` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	CONSTRAINT "packs_price_positive" CHECK("packs"."price_cents" > 0),
	CONSTRAINT "packs_ev_band_valid" CHECK(0 <= "packs"."ev_band_low_bps" AND "packs"."ev_band_low_bps" <= "packs"."target_ev_bps" AND "packs"."target_ev_bps" <= "packs"."ev_band_high_bps")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `packs_slug_unique` ON `packs` (`slug`);--> statement-breakpoint
CREATE TABLE `payment_declines` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`user_id` text NOT NULL,
	`deposit_id` text,
	`provider` text NOT NULL,
	`reason` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deposit_id`) REFERENCES `deposits`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `payment_declines_user_idx` ON `payment_declines` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `payment_declines_deposit_idx` ON `payment_declines` (`deposit_id`);--> statement-breakpoint
CREATE TABLE `payout_destinations` (
	`user_id` text PRIMARY KEY NOT NULL,
	`method` text NOT NULL,
	`address` text,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "payout_destinations_method_known" CHECK("payout_destinations"."method" IN ('usdc_solana', 'bank')),
	CONSTRAINT "payout_destinations_address" CHECK(("payout_destinations"."method" = 'usdc_solana') = ("payout_destinations"."address" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE `pool_entries` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`pack_id` text NOT NULL,
	`item_id` text NOT NULL,
	`weight` integer NOT NULL,
	`weight_steady` integer,
	`weight_wild` integer,
	`status` text DEFAULT 'active' NOT NULL,
	`added_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`removed_at` integer,
	`removed_reason` text,
	`pulled_at` integer,
	FOREIGN KEY (`pack_id`) REFERENCES `packs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pool_entries_weight_positive" CHECK("pool_entries"."weight" > 0),
	CONSTRAINT "pool_entries_weight_steady_positive" CHECK("pool_entries"."weight_steady" IS NULL OR "pool_entries"."weight_steady" > 0),
	CONSTRAINT "pool_entries_weight_wild_positive" CHECK("pool_entries"."weight_wild" IS NULL OR "pool_entries"."weight_wild" > 0)
);
--> statement-breakpoint
CREATE INDEX `pool_entries_pack_idx` ON `pool_entries` (`pack_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `pool_entries_item_active_uq` ON `pool_entries` (`item_id`) WHERE "pool_entries"."status" = 'active';--> statement-breakpoint
CREATE TABLE `price_quotes` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`item_id` text NOT NULL,
	`cents` integer NOT NULL,
	`floor_cents` integer,
	`source` text NOT NULL,
	`as_of` integer NOT NULL,
	`components` text DEFAULT '{}' NOT NULL,
	`is_override` integer DEFAULT false NOT NULL,
	`reason` text,
	`created_by` text,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `price_quotes_item_idx` ON `price_quotes` (`item_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `product_prices` (
	`product_key` text PRIMARY KEY NOT NULL,
	`retail_cents` integer NOT NULL,
	`cost_cents` integer,
	`in_stock` integer,
	`source` text NOT NULL,
	`as_of` integer NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	CONSTRAINT "product_prices_retail_positive" CHECK("product_prices"."retail_cents" > 0)
);
--> statement-breakpoint
CREATE TABLE `pulls` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`user_id` text NOT NULL,
	`pack_id` text NOT NULL,
	`item_id` text NOT NULL,
	`price_cents` integer NOT NULL,
	`fmv_at_reveal_cents` integer NOT NULL,
	`fmv_source` text NOT NULL,
	`buyback_policy` text NOT NULL,
	`seed_id` text NOT NULL,
	`server_seed_hash` text NOT NULL,
	`client_seed` text NOT NULL,
	`nonce` integer NOT NULL,
	`hmac_hex` text NOT NULL,
	`roll` text NOT NULL,
	`total_weight` integer NOT NULL,
	`pool_snapshot` text NOT NULL,
	`selected_index` integer NOT NULL,
	`volatility` text DEFAULT 'classic' NOT NULL,
	`purchase_transaction_id` text NOT NULL,
	`status` text DEFAULT 'revealed' NOT NULL,
	`decided_at` integer,
	`sold_for_cents` integer,
	`sold_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pack_id`) REFERENCES `packs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`seed_id`) REFERENCES `fairness_seeds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`purchase_transaction_id`) REFERENCES `ledger_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "pulls_volatility_known" CHECK("pulls"."volatility" IN ('steady', 'classic', 'wild'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pulls_seed_nonce_uq` ON `pulls` (`seed_id`,`nonce`);--> statement-breakpoint
CREATE UNIQUE INDEX `pulls_item_live_uq` ON `pulls` (`item_id`) WHERE "pulls"."status" <> 'sold';--> statement-breakpoint
CREATE INDEX `pulls_user_idx` ON `pulls` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`expires_at` integer NOT NULL,
	`last_seen_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`revoked_at` integer,
	`user_agent` text,
	`ip` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_token_hash_unique` ON `sessions` (`token_hash`);--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shipments` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`user_id` text NOT NULL,
	`pull_id` text NOT NULL,
	`item_id` text NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`fee_cents` integer NOT NULL,
	`fee_transaction_id` text,
	`recipient_name` text NOT NULL,
	`line1` text NOT NULL,
	`line2` text,
	`city` text NOT NULL,
	`region` text NOT NULL,
	`postal_code` text NOT NULL,
	`country` text DEFAULT 'US' NOT NULL,
	`carrier` text,
	`tracking_number` text,
	`shipped_at` integer,
	`delivered_at` integer,
	`canceled_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pull_id`) REFERENCES `pulls`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`fee_transaction_id`) REFERENCES `ledger_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "shipments_fee_nonneg" CHECK("shipments"."fee_cents" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shipments_pull_live_uq` ON `shipments` (`pull_id`) WHERE "shipments"."status" <> 'canceled';--> statement-breakpoint
CREATE INDEX `shipments_user_idx` ON `shipments` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `shipments_status_idx` ON `shipments` (`status`,`created_at`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`email` text NOT NULL,
	`display_name` text,
	`role` text DEFAULT 'user' NOT NULL,
	`kyc_status` text DEFAULT 'none' NOT NULL,
	`kyc_verified_at` integer,
	`date_of_birth` text,
	`legal_first_name` text,
	`legal_last_name` text,
	`claimed_date_of_birth` text,
	`onboarded_at` integer,
	`password_hash` text,
	`signup_region` text,
	`home_region` text,
	`terms_accepted_at` integer,
	`terms_version` text,
	`username` text,
	`collection_public` integer DEFAULT false NOT NULL,
	`unplayed_deposit_cents` integer DEFAULT 0 NOT NULL,
	`payout_provider_account_id` text,
	`blocked_at` integer,
	`deleted_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`payments_hold_at` integer,
	`hold_reason` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_payout_provider_account_id_unique` ON `users` (`payout_provider_account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_uq` ON `users` (lower("username"));--> statement-breakpoint
CREATE TABLE `withdrawals` (
	`id` text PRIMARY KEY DEFAULT (lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' || substr(lower(hex(randomblob(2))), 2) || '-' || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(lower(hex(randomblob(2))), 2) || '-' || lower(hex(randomblob(6)))) NOT NULL,
	`user_id` text NOT NULL,
	`amount_cents` integer NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`idempotency_key` text NOT NULL,
	`reference` text,
	`payout_method` text,
	`payout_address` text,
	`request_transaction_id` text,
	`settle_transaction_id` text,
	`decided_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`request_transaction_id`) REFERENCES `ledger_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`settle_transaction_id`) REFERENCES `ledger_transactions`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "withdrawals_positive" CHECK("withdrawals"."amount_cents" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `withdrawals_user_idem_uq` ON `withdrawals` (`user_id`,`idempotency_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `withdrawals_usdc_reference_uq` ON `withdrawals` (`reference`) WHERE "withdrawals"."payout_method" = 'usdc_solana' AND "withdrawals"."reference" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `withdrawals_status_idx` ON `withdrawals` (`status`,`created_at`);