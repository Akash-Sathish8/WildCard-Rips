-- Tables in the order a purchase takes them (packs, pool_entries, pack_odds_revisions), one ALTER each: the
-- old release is selling meanwhile, and locks taken the other way round would deadlock with it. No table is rewritten.
ALTER TABLE "packs"
	ADD COLUMN "wild_offered" boolean DEFAULT true NOT NULL,
	ADD COLUMN "chase_one_in_steady" integer,
	ADD COLUMN "chase_one_in_classic" integer,
	ADD COLUMN "chase_one_in_wild" integer,
	ADD COLUMN "chase_retro_one_in_steady" integer,
	ADD COLUMN "chase_retro_one_in_classic" integer,
	ADD COLUMN "chase_retro_one_in_wild" integer,
	ADD CONSTRAINT "packs_chase_one_in_valid" CHECK (("packs"."chase_one_in_steady" IS NULL OR "packs"."chase_one_in_steady" BETWEEN 2 AND 1000000) AND ("packs"."chase_one_in_classic" IS NULL OR "packs"."chase_one_in_classic" BETWEEN 2 AND 1000000) AND ("packs"."chase_one_in_wild" IS NULL OR "packs"."chase_one_in_wild" BETWEEN 2 AND 1000000) AND ("packs"."chase_retro_one_in_steady" IS NULL OR "packs"."chase_retro_one_in_steady" BETWEEN 2 AND 1000000) AND ("packs"."chase_retro_one_in_classic" IS NULL OR "packs"."chase_retro_one_in_classic" BETWEEN 2 AND 1000000) AND ("packs"."chase_retro_one_in_wild" IS NULL OR "packs"."chase_retro_one_in_wild" BETWEEN 2 AND 1000000));--> statement-breakpoint
ALTER TABLE "pool_entries"
	ADD COLUMN "chase_group" text,
	ADD CONSTRAINT "pool_entries_chase_group" CHECK ("pool_entries"."chase_group" IS NULL OR "pool_entries"."chase_group" IN ('new', 'retro'));--> statement-breakpoint
ALTER TABLE "pack_odds_revisions"
	ADD COLUMN "wild_offered" boolean,
	ADD COLUMN "chase_one_in" jsonb,
	ADD COLUMN "chase_one_in_retro" jsonb;