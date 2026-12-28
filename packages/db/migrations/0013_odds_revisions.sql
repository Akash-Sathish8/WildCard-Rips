CREATE TABLE "pack_odds_revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"pack_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"content_hash" text NOT NULL,
	"status" "pack_status" NOT NULL,
	"price_cents" bigint NOT NULL,
	"target_ev_bps" integer NOT NULL,
	"ev_band_low_bps" integer NOT NULL,
	"ev_band_high_bps" integer NOT NULL,
	"classic_shape" text NOT NULL,
	"odds_versions" jsonb NOT NULL,
	"entries" jsonb NOT NULL,
	"cause" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pulls" ADD COLUMN "odds_revision_id" uuid;--> statement-breakpoint
ALTER TABLE "pack_odds_revisions" ADD CONSTRAINT "pack_odds_revisions_pack_id_packs_id_fk" FOREIGN KEY ("pack_id") REFERENCES "public"."packs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pack_odds_revisions_pack_revision_uq" ON "pack_odds_revisions" USING btree ("pack_id","revision");--> statement-breakpoint
ALTER TABLE "pulls" ADD CONSTRAINT "pulls_odds_revision_id_pack_odds_revisions_id_fk" FOREIGN KEY ("odds_revision_id") REFERENCES "public"."pack_odds_revisions"("id") ON DELETE no action ON UPDATE no action;