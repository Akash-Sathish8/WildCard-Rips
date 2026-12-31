CREATE TABLE "deposit_costs" (
	"deposit_id" uuid PRIMARY KEY NOT NULL,
	"payment_id" text NOT NULL,
	"charged_cents" bigint NOT NULL,
	"after_fees_cents" bigint NOT NULL,
	"tax_cents" bigint,
	"method" text,
	"read_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deposit_costs" ADD CONSTRAINT "deposit_costs_deposit_id_deposits_id_fk" FOREIGN KEY ("deposit_id") REFERENCES "public"."deposits"("id") ON DELETE no action ON UPDATE no action;