ALTER TABLE "transcript_segments" ADD COLUMN "text_en" text;--> statement-breakpoint
ALTER TABLE "transcripts" ADD COLUMN "english_text" text DEFAULT '' NOT NULL;