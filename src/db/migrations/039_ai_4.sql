-- 039 (4.0): /liljimmy staff assistant, connected storylines, player tips, backstage segments, FNLW Weekly, group statements.
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_assistant_channel_id TEXT;   -- where /liljimmy works
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_weekly_channel_id TEXT;      -- 📺 FNLW Weekly (falls back to Lil Jimmy's channel)
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_weekly BOOLEAN NOT NULL DEFAULT true;  -- Sunday 5pm draft
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_weekly_last TEXT;
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_drama BOOLEAN NOT NULL DEFAULT true;   -- 🔥 two wrestlers going back and forth → staff suggestion

-- things /liljimmy offers to do; nothing happens until staff press ✅ Do it
CREATE TABLE IF NOT EXISTS ai_actions (
    id BIGSERIAL PRIMARY KEY,
    guild_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    args JSONB NOT NULL,
    summary TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | done | cancelled | failed
    result TEXT,
    created_by TEXT,
    decided_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 🗣 player tips for The Dirtsheets: staff approve them first
ALTER TABLE ai_dirt_tips ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'staff';   -- staff | player
ALTER TABLE ai_dirt_tips ADD COLUMN IF NOT EXISTS approved BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE ai_dirt_tips ADD COLUMN IF NOT EXISTS credit TEXT;                            -- "a source close to X"

-- 📢 statements for a whole tag team or stable
ALTER TABLE ai_social_posts ADD COLUMN IF NOT EXISTS group_type TEXT;    -- team | faction
ALTER TABLE ai_social_posts ADD COLUMN IF NOT EXISTS group_id BIGINT;
