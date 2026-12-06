-- 4.10: 👋 welcome channel for new members, and the picture check (is a wrestler's picture a clean cut-out?).
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS welcome_channel_id TEXT;
-- who new members can ping with questions (Discord user ids, comma separated)
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS welcome_contacts TEXT DEFAULT '1298849753689489423,688219828384694336';

-- Cached result of the picture check, so the staff list doesn't re-read every picture. Cleared when the picture changes.
CREATE TABLE IF NOT EXISTS picture_checks (
    character_id BIGINT PRIMARY KEY REFERENCES characters(id) ON DELETE CASCADE,
    image_key    TEXT NOT NULL,
    cutout       BOOLEAN NOT NULL,
    checked_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
