ALTER TABLE "businesses" ADD COLUMN "software" jsonb;--> statement-breakpoint
ALTER TABLE "websites" ADD COLUMN "demo" boolean DEFAULT false NOT NULL;