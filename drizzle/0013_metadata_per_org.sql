-- Workspace metadata becomes per organization instead of per user (review.md M2).
ALTER TABLE "metadata" ADD COLUMN "organization_id" text;--> statement-breakpoint
UPDATE "metadata" m
SET "organization_id" = u."organization_id"
FROM "users" u
WHERE u."id" = m."user_id";--> statement-breakpoint
-- If several members of one organization onboarded, keep the oldest profile.
DELETE FROM "metadata" a
USING "metadata" b
WHERE a."organization_id" = b."organization_id"
  AND (a."created_at" > b."created_at"
       OR (a."created_at" = b."created_at" AND a."id" > b."id"));--> statement-breakpoint
ALTER TABLE "metadata" ALTER COLUMN "organization_id" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "metadata_org_idx" ON "metadata" USING btree ("organization_id");
