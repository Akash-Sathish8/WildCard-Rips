ALTER TABLE "packs" ADD COLUMN "wild_offered" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "chase_one_in_steady" integer;--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "chase_one_in_classic" integer;--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "chase_one_in_wild" integer;--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "chase_retro_one_in_steady" integer;--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "chase_retro_one_in_classic" integer;--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "chase_retro_one_in_wild" integer;--> statement-breakpoint
ALTER TABLE "pool_entries" ADD COLUMN "chase_group" text;--> statement-breakpoint
ALTER TABLE "packs" ADD CONSTRAINT "packs_chase_one_in_valid" CHECK (("packs"."chase_one_in_steady" IS NULL OR "packs"."chase_one_in_steady" >= 2) AND ("packs"."chase_one_in_classic" IS NULL OR "packs"."chase_one_in_classic" >= 2) AND ("packs"."chase_one_in_wild" IS NULL OR "packs"."chase_one_in_wild" >= 2) AND ("packs"."chase_retro_one_in_steady" IS NULL OR "packs"."chase_retro_one_in_steady" >= 2) AND ("packs"."chase_retro_one_in_classic" IS NULL OR "packs"."chase_retro_one_in_classic" >= 2) AND ("packs"."chase_retro_one_in_wild" IS NULL OR "packs"."chase_retro_one_in_wild" >= 2));--> statement-breakpoint
ALTER TABLE "pool_entries" ADD CONSTRAINT "pool_entries_chase_group" CHECK ("pool_entries"."chase_group" IS NULL OR "pool_entries"."chase_group" IN ('new', 'retro'));