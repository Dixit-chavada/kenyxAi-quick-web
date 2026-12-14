ALTER TABLE "businesses" ADD COLUMN "stage" text DEFAULT 'existing' NOT NULL;--> statement-breakpoint
ALTER TABLE "businesses" ADD COLUMN "name_suggestions" jsonb DEFAULT '[]'::jsonb NOT NULL;