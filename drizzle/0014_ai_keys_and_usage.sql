CREATE TABLE "ai_usage" (
	"organization_id" text NOT NULL,
	"period" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_ai_settings" (
	"id" text PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" text NOT NULL,
	"api_key_encrypted" text NOT NULL,
	"api_key_last4" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_usage_org_period_idx" ON "ai_usage" USING btree ("organization_id","period");--> statement-breakpoint
CREATE UNIQUE INDEX "org_ai_settings_org_idx" ON "organization_ai_settings" USING btree ("organization_id");