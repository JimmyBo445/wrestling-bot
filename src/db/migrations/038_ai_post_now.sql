-- 038 (3.24): ⚡ staff tools can post right away (the AI writes it and it goes straight out; 🗑 Take it down undoes it)
ALTER TABLE guilds ADD COLUMN IF NOT EXISTS ai_post_now BOOLEAN NOT NULL DEFAULT false;
