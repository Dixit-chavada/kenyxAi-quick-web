ALTER TABLE "transcript_segments" ADD COLUMN "text_latin" text;--> statement-breakpoint
ALTER TABLE "transcripts" ADD COLUMN "latin_text" text DEFAULT '' NOT NULL;