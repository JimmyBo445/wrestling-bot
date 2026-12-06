-- 4.11: Lil Jimmy's personality: his GOATs, staff-pinned favorites and the doghouse (staff set these with /staffjimmy),
-- and a short memory of what members asked him (so he can say "you again?"). Chats older than 14 days are deleted.
CREATE TABLE IF NOT EXISTS jimmy_people (
    id           BIGSERIAL PRIMARY KEY,
    guild_id     TEXT NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    list         TEXT NOT NULL CHECK (list IN ('goat','fav','doghouse')),
    name         TEXT NOT NULL,
    character_id BIGINT REFERENCES characters(id) ON DELETE SET NULL,
    note         TEXT,
    added_by     TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS jimmy_people_one ON jimmy_people (guild_id, list, lower(name));
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS jimmy_goats_seeded BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS jimmy_chats (
    id         BIGSERIAL PRIMARY KEY,
    guild_id   TEXT NOT NULL,
    user_id    TEXT NOT NULL,
    question   TEXT NOT NULL,
    answer     TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jimmy_chats_recent ON jimmy_chats (guild_id, created_at DESC);
