CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job" text NOT NULL,
	"run_date" date NOT NULL,
	"status" text NOT NULL,
	"attempts" integer DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"report" jsonb,
	"error" text
);
--> statement-breakpoint
CREATE TABLE "product_prices" (
	"product_key" text PRIMARY KEY NOT NULL,
	"retail_cents" bigint NOT NULL,
	"cost_cents" bigint,
	"in_stock" boolean,
	"source" text NOT NULL,
	"as_of" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "product_prices_retail_positive" CHECK ("product_prices"."retail_cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "product_key" text;--> statement-breakpoint
ALTER TABLE "packs" ADD COLUMN "paused_by" text;--> statement-breakpoint
ALTER TABLE "pool_entries" ADD COLUMN "removed_reason" text;--> statement-breakpoint
CREATE UNIQUE INDEX "job_runs_job_day_uq" ON "job_runs" USING btree ("job","run_date");--> statement-breakpoint
CREATE INDEX "items_product_key_idx" ON "items" USING btree ("product_key");--> statement-breakpoint
UPDATE "packs" SET "paused_by" = CASE WHEN "paused_reason" LIKE 'ev_guard:%' THEN 'ev_guard' ELSE 'admin' END WHERE "status" = 'paused';
