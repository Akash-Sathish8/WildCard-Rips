CREATE TYPE "public"."pack_audience" AS ENUM('him', 'her');--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "audience" "pack_audience" DEFAULT 'him' NOT NULL;