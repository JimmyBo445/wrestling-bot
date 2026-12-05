-- 036 (3.22): AI features (Claude). Lil Jimmy the GM, Breaking News, Catch me up.
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_cap_usd NUMERIC(8,2) NOT NULL DEFAULT 15;   -- monthly spending cap
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_paused BOOLEAN NOT NULL DEFAULT false;      -- staff can switch all AI off
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_gm_channel_id TEXT;                        -- where Lil Jimmy posts
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_news_channel_id TEXT;                      -- where Breaking News posts (falls back to the GM channel)
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_lore TEXT;                                 -- the league's history, for every AI character
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_card BOOLEAN NOT NULL DEFAULT true;    -- draft: Lil Jimmy announces a posted card
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_titles BOOLEAN NOT NULL DEFAULT true;  -- draft: title changes and upsets
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_question BOOLEAN NOT NULL DEFAULT true;-- draft: a discussion question after a show
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_wotw BOOLEAN NOT NULL DEFAULT true;    -- draft: Wrestler of the Week (Mondays)
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_wotw_last TEXT;

CREATE TABLE IF NOT EXISTS ai_usage (
    id BIGSERIAL PRIMARY KEY,
    guild_id TEXT NOT NULL,
    feature TEXT NOT NULL,
    user_discord_id TEXT,
    model TEXT,
    input_tokens INT NOT NULL DEFAULT 0,
    output_tokens INT NOT NULL DEFAULT 0,
    cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_guild_time ON ai_usage (guild_id, created_at);

-- Everything the AI writes is a draft first: staff post it, try again, edit it or skip it.
CREATE TABLE IF NOT EXISTS ai_drafts (
    id BIGSERIAL PRIMARY KEY,
    guild_id TEXT NOT NULL,
    kind TEXT NOT NULL,              -- announce | news | card | title | upset | question | wotw
    voice TEXT NOT NULL,             -- gm | news
    facts TEXT NOT NULL,             -- what the AI was told (used again for 🔄 Try again)
    ref TEXT,                        -- what it's about (to avoid two drafts for the same thing)
    body TEXT,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | posted | skipped
    staff_channel_id TEXT, staff_message_id TEXT,
    posted_channel_id TEXT, posted_message_id TEXT,
    created_by TEXT,
    decided_by TEXT, decided_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_drafts_guild ON ai_drafts (guild_id, status);
