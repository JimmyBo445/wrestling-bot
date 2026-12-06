-- 4.6: where the face is in each wrestler picture, found once and remembered, so every card can size renders by face.
CREATE TABLE IF NOT EXISTS render_faces (
    url        TEXT PRIMARY KEY,
    face       JSONB,          -- {x,y,w,h} as fractions of the trimmed picture, or null if none was found
    checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4.6: show card picture style. 'tv' = the new TV-style stacked match panels, 'classic' = the old card.
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS card_style TEXT NOT NULL DEFAULT 'tv';
