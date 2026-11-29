-- One-off: replace bot IDs that embed the organization ID (review.md C2).
-- WARNING: every customer must update data-bot-id in their embed snippet
-- after this runs. Run manually, e.g.: psql "$DATABASE_URL" -f scripts/rotate-bot-ids.sql
UPDATE chat_widget_settings
SET bot_id = 'bot_' || replace(gen_random_uuid()::text, '-', ''),
    updated_at = now()
WHERE bot_id IS NULL OR bot_id ~ '^bot_.+_[0-9a-f]{8}$';
