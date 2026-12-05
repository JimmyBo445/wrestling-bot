-- 041 (4.4): story & presentation.
-- Card extras (main event, open challenge, eliminator, special guest referee/enforcer/manager) live on the card slot.
ALTER TABLE card_draft_matches ADD COLUMN IF NOT EXISTS extras JSONB;

-- Wrestler extras: injury storylines are opt-in (staff switch it on once the player says okay),
-- and when they last turned.
ALTER TABLE characters ADD COLUMN IF NOT EXISTS injury_storylines BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE characters ADD COLUMN IF NOT EXISTS turned_at DATE;

-- Where the commentary booth posts its show recaps; which titles make a Grand Slam; draft on/off for commentary.
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS commentary_channel_id TEXT;
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS grand_slam_title_ids BIGINT[];
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_auto_commentary BOOLEAN NOT NULL DEFAULT true;

-- "Live from…": the venue of each brand's next show.
ALTER TABLE card_shows ADD COLUMN IF NOT EXISTS venue TEXT;

-- Everything that happens in the story: angles, turns, fines, suspensions, injury angles.
CREATE TABLE IF NOT EXISTS story_events (
    id            BIGSERIAL PRIMARY KEY,
    guild_id      TEXT NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    kind          TEXT NOT NULL,              -- angle | turn | fine | suspension
    subtype       TEXT,                       -- e.g. runin, betrayal, heel, face
    character_ids BIGINT[] NOT NULL DEFAULT '{}',
    body          TEXT,                       -- the one-line summary shown everywhere
    details       TEXT,                       -- staff's own words (optional)
    match_id      BIGINT REFERENCES matches(id) ON DELETE SET NULL,
    feud_id       BIGINT REFERENCES feuds(id) ON DELETE SET NULL,
    created_by    TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_story_events_guild ON story_events(guild_id, created_at DESC);

-- Bounties: staff put a price on someone's head.
CREATE TABLE IF NOT EXISTS bounties (
    id            BIGSERIAL PRIMARY KEY,
    guild_id      TEXT NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    target_id     BIGINT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    reward_kind   TEXT NOT NULL,
    reward_text   TEXT,
    status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','claimed','cancelled')),
    claimed_by    BIGINT REFERENCES characters(id) ON DELETE SET NULL,
    created_by    TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    closed_at     TIMESTAMPTZ
);

-- Open challenges: anyone issues one, someone accepts, staff approve and it's booked.
CREATE TABLE IF NOT EXISTS open_challenges (
    id            BIGSERIAL PRIMARY KEY,
    guild_id      TEXT NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    challenger_id BIGINT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    note          TEXT,
    status        TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','accepted','booked','withdrawn','denied')),
    accepter_id   BIGINT REFERENCES characters(id) ON DELETE SET NULL,
    approval_channel_id TEXT,
    approval_message_id TEXT,
    decided_by    TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at    TIMESTAMPTZ
);
