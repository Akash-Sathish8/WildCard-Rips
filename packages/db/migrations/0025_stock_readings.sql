CREATE SEQUENCE "public"."stock_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "stock_readings" (
	"product_key" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"in_stock" boolean NOT NULL,
	"seq" bigint NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
