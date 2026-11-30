-- Remove duplicate widget settings rows created by the old check-then-insert
-- race (review.md H5). Keeps the most recently updated row per organization.
DELETE FROM "chat_widget_settings" a
USING "chat_widget_settings" b
WHERE a."project_id" = b."project_id"
  AND (a."updated_at" < b."updated_at"
       OR (a."updated_at" = b."updated_at" AND a."id" < b."id"));--> statement-breakpoint
DROP INDEX "widget_project_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "widget_project_idx" ON "chat_widget_settings" USING btree ("project_id");
