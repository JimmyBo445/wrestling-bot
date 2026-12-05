-- 037 (3.23): Jimmy Jefferson interviews & contract signings, wrestler social posts, The Dirtsheets, Lil Jimmy's mailbag.
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_promo_channel_id TEXT;     -- interviews & contract signings
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_social_channel_id TEXT;    -- wrestler social posts
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_dirt_channel_id TEXT;      -- The Dirtsheets
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_dirt BOOLEAN NOT NULL DEFAULT true;       -- daily Dirtsheets draft (7pm)
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_interviews BOOLEAN NOT NULL DEFAULT true; -- suggest interviews after big moments
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_dirt_last TEXT;

ALTER TABLE ai_drafts ADD COLUMN IF NOT EXISTS official BOOLEAN NOT NULL DEFAULT false;  -- mailbag: Lil Jimmy's answer is official
ALTER TABLE ai_drafts ADD COLUMN IF NOT EXISTS extra JSONB;                              -- e.g. the mailbag question

CREATE TABLE IF NOT EXISTS ai_interviews (
    id BIGSERIAL PRIMARY KEY,
    guild_id TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'interview',      -- interview | contract | response
    character_ids BIGINT[] NOT NULL,
    topic TEXT,                                   -- what it's about (facts for Jimmy)
    questions JSONB NOT NULL DEFAULT '[]',        -- Jimmy's questions
    answers JSONB NOT NULL DEFAULT '{}',          -- { characterId: [answer, ...] }
    clean JSONB NOT NULL DEFAULT '{}',            -- { characterId: true/false }  ✨ Clean it up / Post as-is
    status TEXT NOT NULL DEFAULT 'waiting',       -- waiting | posted | cancelled
    deadline TIMESTAMPTZ NOT NULL,
    match_id BIGINT,
    parent_id BIGINT,
    ping_channel_id TEXT, ping_message_id TEXT,
    posted_channel_id TEXT, posted_message_id TEXT,
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_interviews_wait ON ai_interviews (status, deadline);

CREATE TABLE IF NOT EXISTS ai_social_posts (
    id BIGSERIAL PRIMARY KEY,
    guild_id TEXT NOT NULL,
    character_id BIGINT NOT NULL,
    user_discord_id TEXT NOT NULL,
    idea TEXT NOT NULL,
    body TEXT,
    target_character_id BIGINT,                   -- a callout
    reply_to BIGINT,                              -- answering another post
    status TEXT NOT NULL DEFAULT 'draft',         -- draft | posted | cancelled | removed
    channel_id TEXT, message_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_social_user ON ai_social_posts (guild_id, user_discord_id, created_at);

CREATE TABLE IF NOT EXISTS ai_dirt_tips (
    id BIGSERIAL PRIMARY KEY,
    guild_id TEXT NOT NULL,
    body TEXT NOT NULL,
    named BOOLEAN NOT NULL DEFAULT false,         -- false = only hint at who it's about
    used_draft_id BIGINT,
    created_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS ai_mailbag (
    id BIGSERIAL PRIMARY KEY,
    guild_id TEXT NOT NULL,
    user_discord_id TEXT NOT NULL,
    question TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',           -- new | drafted | answered | skipped
    draft_id BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
