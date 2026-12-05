-- 042 (4.5): league systems.

-- Round-robin tournaments: blocks (A, B…), points 2/1/0, block winners meet in a final.
ALTER TABLE tournaments DROP CONSTRAINT IF EXISTS tournaments_format_check;
ALTER TABLE tournaments ADD CONSTRAINT tournaments_format_check CHECK (format IN ('singles','triple','round_robin'));
ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS blocks INT NOT NULL DEFAULT 2;
ALTER TABLE tournament_matches ADD COLUMN IF NOT EXISTS block INT;
ALTER TABLE tournament_matches ADD COLUMN IF NOT EXISTS is_draw BOOLEAN NOT NULL DEFAULT false;

-- Character sheet (all optional) and hidden popularity (staff only; used by AI writing and booking hints).
ALTER TABLE characters ADD COLUMN IF NOT EXISTS billed_from TEXT;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS height_weight TEXT;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS popularity INT CHECK (popularity BETWEEN 1 AND 100);

-- Momentum: earned from promos, social posts, interviews and wins; slowly fades (half-life); staff can add or take away.
CREATE TABLE IF NOT EXISTS momentum_events (
    id            BIGSERIAL PRIMARY KEY,
    guild_id      TEXT NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    character_id  BIGINT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    points        INT NOT NULL,
    source        TEXT NOT NULL,          -- promo | social | interview | win | title | bounty | pow | staff
    reason        TEXT,
    ref           TEXT,                   -- e.g. match:12 (undone with the match), promo:5
    created_by    TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_momentum_char ON momentum_events(character_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_momentum_guild ON momentum_events(guild_id, created_at DESC);
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS momentum_settings JSONB;

-- Promos cut with 🎤 Cut a promo (or typed in the promo channel, when the bot can read messages).
CREATE TABLE IF NOT EXISTS promos (
    id            BIGSERIAL PRIMARY KEY,
    guild_id      TEXT NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    character_id  BIGINT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    user_discord_id TEXT NOT NULL,
    body          TEXT NOT NULL,
    fingerprint   TEXT NOT NULL,          -- normalized text hash: no copy-paste
    points        INT NOT NULL DEFAULT 0,
    no_points_why TEXT,
    channel_id    TEXT, message_id TEXT,
    potw          BOOLEAN NOT NULL DEFAULT false,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_promos_guild ON promos(guild_id, created_at DESC);

-- PLE / PPV planning.
CREATE TABLE IF NOT EXISTS ples (
    id            BIGSERIAL PRIMARY KEY,
    guild_id      TEXT NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    show_date     DATE,
    brands        TEXT[] NOT NULL DEFAULT '{}',
    status        TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','done','cancelled')),
    announced     JSONB NOT NULL DEFAULT '[]',   -- card matches already announced as "made official"
    created_by    TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ple_qualifiers (
    id            BIGSERIAL PRIMARY KEY,
    ple_id        BIGINT NOT NULL REFERENCES ples(id) ON DELETE CASCADE,
    label         TEXT NOT NULL,                 -- e.g. "Money in the Bank ladder match"
    character_id  BIGINT REFERENCES characters(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
