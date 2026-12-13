-- Migration: auto-populated staples (purchase history + template fields).
--
-- Apply on deploy (human step — do NOT run automatically against production).
-- Run it BEFORE deploying the server that reads these columns:
--   psql "$DATABASE_URL" -f server/migrations/2026-12-06-auto-staples.sql
--
-- Additive only; existing templates become Live (auto_update = TRUE) with no
-- dismissals, and existing template items are "manual".
-- Idempotent: IF NOT EXISTS throughout.

ALTER TABLE shopping_templates
    ADD COLUMN IF NOT EXISTS auto_update BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE shopping_templates
    ADD COLUMN IF NOT EXISTS dismissed_keys JSON NOT NULL DEFAULT '[]';

ALTER TABLE template_items
    ADD COLUMN IF NOT EXISTS origin TEXT NOT NULL DEFAULT 'manual';

CREATE TABLE IF NOT EXISTS purchase_events (
    id UUID PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES allowed_users(id),
    name_key TEXT NOT NULL,
    display_name TEXT NOT NULL,
    purchased_at TIMESTAMP WITH TIME ZONE NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_events_user_created
    ON purchase_events(user_id, created_at);
