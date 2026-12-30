CREATE TYPE "public"."charge_status" AS ENUM('in_flight', 'declined', 'unknown', 'paid');--> statement-breakpoint
CREATE TABLE "deposit_charges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"deposit_id" uuid NOT NULL,
	"status" charge_status DEFAULT 'in_flight' NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deposit_charges" ADD CONSTRAINT "deposit_charges_deposit_id_deposits_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."deposits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deposit_charges_deposit_idx" ON "deposit_charges" USING btree ("deposit_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "deposit_charges_open_uq" ON "deposit_charges" USING btree ("deposit_id") WHERE "deposit_charges"."status" IN ('in_flight', 'unknown');