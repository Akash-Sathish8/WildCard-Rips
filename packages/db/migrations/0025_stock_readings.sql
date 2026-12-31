CREATE TABLE "stock_readings" (
	"product_key" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"in_stock" boolean NOT NULL,
	"read_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
