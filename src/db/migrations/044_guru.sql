-- 4.9: @FNLW Guru upgrades.
-- When a member was last around (any bot button/command or ping), for "what did I miss".
CREATE TABLE IF NOT EXISTS member_activity (
    guild_id  TEXT NOT NULL,
    user_id   TEXT NOT NULL,
    last_seen TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (guild_id, user_id)
);

-- Requests members make by pinging @FNLW that staff approve (for now: finishers / signatures).
CREATE TABLE IF NOT EXISTS guru_requests (
    id            BIGSERIAL PRIMARY KEY,
    guild_id      TEXT NOT NULL REFERENCES guilds(guild_id) ON DELETE CASCADE,
    kind          TEXT NOT NULL,                 -- 'moves'
    requested_by  TEXT NOT NULL,                 -- discord id
    character_id  BIGINT REFERENCES characters(id) ON DELETE CASCADE,
    payload       JSONB NOT NULL DEFAULT '{}',
    status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','denied')),
    channel_id    TEXT,
    message_id    TEXT,
    decided_by    TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at    TIMESTAMPTZ
);
