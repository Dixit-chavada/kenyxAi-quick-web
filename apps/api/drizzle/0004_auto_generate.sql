ALTER TABLE "meeting_sessions" ADD COLUMN "auto_submit_blocked" jsonb;--> statement-breakpoint
ALTER TABLE "tenants" ADD COLUMN "review_before_generate" boolean DEFAULT false NOT NULL;