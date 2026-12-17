CREATE TABLE "ai_accounts" (
	"provider" text PRIMARY KEY NOT NULL,
	"status" text DEFAULT 'unknown' NOT NULL,
	"status_from" text,
	"status_at" timestamp with time zone,
	"status_note" text,
	"last_checked_at" timestamp with time zone,
	"credit_added_cents" integer,
	"credit_since" timestamp with time zone,
	"alert_below_cents" integer DEFAULT 500 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "ai_accounts" ("provider") VALUES ('openai'), ('anthropic') ON CONFLICT DO NOTHING;