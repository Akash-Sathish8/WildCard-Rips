-- Volatility (Steady / Classic / Wild). Classic odds stay in pool_entries.weight; Steady and Wild
-- are null until solved, and those levels are not offered until then. After migrating, run
-- `pnpm --filter @rip/api ops rebalance` to solve them for every pack.
ALTER TABLE "pool_entries" ADD COLUMN "weight_steady" integer;--> statement-breakpoint
ALTER TABLE "pool_entries" ADD COLUMN "weight_wild" integer;--> statement-breakpoint
ALTER TABLE "pulls" ADD COLUMN "volatility" text DEFAULT 'classic' NOT NULL;--> statement-breakpoint
ALTER TABLE "pool_entries" ADD CONSTRAINT "pool_entries_weight_steady_positive" CHECK ("pool_entries"."weight_steady" IS NULL OR "pool_entries"."weight_steady" > 0);--> statement-breakpoint
ALTER TABLE "pool_entries" ADD CONSTRAINT "pool_entries_weight_wild_positive" CHECK ("pool_entries"."weight_wild" IS NULL OR "pool_entries"."weight_wild" > 0);--> statement-breakpoint
ALTER TABLE "pulls" ADD CONSTRAINT "pulls_volatility_known" CHECK ("pulls"."volatility" IN ('steady', 'classic', 'wild'));