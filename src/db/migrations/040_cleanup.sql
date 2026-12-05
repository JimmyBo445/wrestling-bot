-- 040 (4.3): the big cleanup.
-- Teams and factions can have a short storyline: how they got together.
ALTER TABLE teams ADD COLUMN IF NOT EXISTS storyline TEXT;
ALTER TABLE factions ADD COLUMN IF NOT EXISTS storyline TEXT;
-- First result report counts; someone else in the match can add a note for staff.
ALTER TABLE match_reports ADD COLUMN IF NOT EXISTS other_note TEXT;
ALTER TABLE match_reports ADD COLUMN IF NOT EXISTS other_note_by TEXT;
