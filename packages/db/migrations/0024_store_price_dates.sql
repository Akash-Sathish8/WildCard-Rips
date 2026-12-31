ALTER TABLE "product_prices" ADD COLUMN "price_source" text;--> statement-breakpoint
ALTER TABLE "product_prices" ADD COLUMN "price_as_of" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "product_prices" ADD COLUMN "regular_cents" bigint;--> statement-breakpoint
ALTER TABLE "product_prices" ADD COLUMN "held_cents" bigint;--> statement-breakpoint
ALTER TABLE "product_prices" ADD COLUMN "held_as_of" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "product_prices" ADD COLUMN "omitted_at" timestamp with time zone;