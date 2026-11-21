-- Packs sit on a category-defined shelf (a manifest shelf id) instead of the fragrance-only
-- him/her enum. Existing packs keep their tab: 'him' -> 'him', 'her' -> 'her'.
ALTER TABLE "packs" ADD COLUMN "shelf" text DEFAULT '' NOT NULL;--> statement-breakpoint
UPDATE "packs" SET "shelf" = "audience"::text;--> statement-breakpoint
ALTER TABLE "packs" DROP COLUMN "audience";--> statement-breakpoint
DROP TYPE "public"."pack_audience";
