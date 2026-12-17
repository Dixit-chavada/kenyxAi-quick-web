CREATE TABLE "quick_lead_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"seed" text NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "quick_lead_links_tokenHash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "lead_voice_notes" ADD COLUMN "link_id" uuid;--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "via_link" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "quick_lead_links" ADD CONSTRAINT "quick_lead_links_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "quick_lead_links" ADD CONSTRAINT "quick_lead_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "quick_lead_links_tenant_id_created_at_index" ON "quick_lead_links" USING btree ("tenant_id","created_at");--> statement-breakpoint
ALTER TABLE "lead_voice_notes" ADD CONSTRAINT "lead_voice_notes_link_id_quick_lead_links_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."quick_lead_links"("id") ON DELETE set null ON UPDATE no action;