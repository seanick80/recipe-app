-- Migration: scope grocery lists + shopping templates to their owner (issue #40).
--
-- Before this, grocery tables had no owner column and every grocery route was
-- unscoped (and the GET routes unauthenticated), so any caller saw all data.
-- Items (grocery_items, template_items) are scoped through their parent row.
--
-- Apply on deploy (human step — do NOT run automatically against production).
-- Run it BEFORE deploying the server that filters on user_id: the old server
-- ignores the new column, but the new server errors without it.
--   psql "$DATABASE_URL" -f server/migrations/2026-12-04-grocery-user-scope.sql
--
-- Backfill: existing rows are assigned to the earliest-created admin (the
-- account that owns all current data — single-user deployment). Rows created
-- afterwards get user_id from the request's signed-in user.
--
-- Idempotent: IF NOT EXISTS + backfill only touches rows still NULL.

ALTER TABLE grocery_lists
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES allowed_users(id);

ALTER TABLE shopping_templates
    ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES allowed_users(id);

CREATE INDEX IF NOT EXISTS idx_grocery_lists_user ON grocery_lists(user_id);
CREATE INDEX IF NOT EXISTS idx_shopping_templates_user ON shopping_templates(user_id);

WITH owner AS (
    SELECT id FROM allowed_users
    WHERE role = 'admin'
    ORDER BY created_at ASC
    LIMIT 1
)
UPDATE grocery_lists SET user_id = (SELECT id FROM owner) WHERE user_id IS NULL;

WITH owner AS (
    SELECT id FROM allowed_users
    WHERE role = 'admin'
    ORDER BY created_at ASC
    LIMIT 1
)
UPDATE shopping_templates SET user_id = (SELECT id FROM owner) WHERE user_id IS NULL;

-- Sanity check: both should be 0 after the backfill.
SELECT
    (SELECT COUNT(*) FROM grocery_lists WHERE user_id IS NULL) AS unowned_lists,
    (SELECT COUNT(*) FROM shopping_templates WHERE user_id IS NULL) AS unowned_templates;
