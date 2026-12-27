CREATE TABLE "used_identity_tokens" (
	"provider" "auth_provider" NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "used_identity_tokens_provider_token_hash_pk" PRIMARY KEY("provider","token_hash")
);
--> statement-breakpoint
CREATE INDEX "used_identity_tokens_expires_idx" ON "used_identity_tokens" USING btree ("expires_at");