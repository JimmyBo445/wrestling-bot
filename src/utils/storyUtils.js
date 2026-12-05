// 4.4: shared pieces for the story tools: angles, turns, fines & suspensions, bounties, news posts, entrance themes.
const { EmbedBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { UserError } = require('./errors');
const { NO_MENTIONS } = require('./discordHelpers');

// ------------------------------------------------------------------ entrance themes

const THEME_LINK = /^https?:\/\/([a-z0-9-]+\.)*(youtube\.com|youtu\.be|spotify\.com)\//i;
/** A song name is fine; a link has to be YouTube or Spotify. */
function themeCheck(text) {
    if (!text) return text;
    const t = String(text).trim();
    if (/https?:\/\/|www\./i.test(t) && !THEME_LINK.test(t)) throw new UserError('Entrance theme links have to be YouTube or Spotify links (or just type the song name).');
    return t;
}
function themeText(t) {
    if (!t) return null;
    return THEME_LINK.test(t) ? `[🎵 Listen](${t})` : `🎵 ${t}`;
}

// ------------------------------------------------------------------ angles, turns, fines

const ANGLES = {
    runin: { label: 'Run-in / attack', emoji: '💥', hostile: true, heat: 6, say: (a, b) => `**${a}** ran in and attacked **${b}**!` },
    betrayal: { label: 'Betrayal', emoji: '🗡', hostile: true, heat: 10, say: (a, b) => `**${a}** turned on **${b}**! A shocking betrayal!` },
    beatdown: { label: 'Beatdown', emoji: '🩸', hostile: true, heat: 8, say: (a, b) => `**${a}** left **${b}** laying after a vicious beatdown!` },
    respect: { label: 'Show of respect', emoji: '🤝', heat: -4, say: (a, b) => `**${a}** and **${b}** showed each other respect.` },
    love: { label: 'Love story', emoji: '💘', heat: 0, say: (a, b) => `Sparks are flying between **${a}** and **${b}**! 💘` },
    breakup: { label: 'Break-up', emoji: '💔', hostile: true, heat: 6, say: (a, b) => `It's over between **${a}** and **${b}**. 💔` }
};

const REWARDS = {
    title: { label: 'Title shot / #1 contender', emoji: '🏆' },
    ple: { label: 'A spot at the next PLE', emoji: '🎟' },
    momentum: { label: 'Momentum boost', emoji: '📈' },
    contract: { label: 'Contract bonus', emoji: '💵' },
    funny: { label: 'Something funny', emoji: '🤡' },
    bragging: { label: 'Bragging rights', emoji: '😤' }
};

const ALIGN = { heel: { emoji: '😈', word: 'HEEL' }, face: { emoji: '😇', word: 'FACE' }, neutral: { emoji: '⚖️', word: 'NEUTRAL' } };

async function logEvent({ guildId, kind, subtype = null, characterIds = [], body, details = null, matchId = null, feudId = null, createdBy }, client = pool) {
    const { rows } = await client.query(
        `INSERT INTO story_events (guild_id, kind, subtype, character_ids, body, details, match_id, feud_id, created_by)
         VALUES ($1,$2,$3,$4::bigint[],$5,$6,$7,$8,$9) RETURNING *`,
        [guildId, kind, subtype, characterIds.map(String), body, details || null, matchId || null, feudId || null, createdBy]);
    return rows[0];
}

/** Story events, newest first. charId = only theirs. days = only that recent. */
async function recentEvents(guildId, { charId = null, days = null, limit = 5 } = {}) {
    const { rows } = await pool.query(
        `SELECT * FROM story_events WHERE guild_id = $1 AND ($2::bigint IS NULL OR $2::bigint = ANY(character_ids))
           AND ($3::int IS NULL OR created_at > now() - make_interval(days => $3::int))
         ORDER BY created_at DESC, id DESC LIMIT $4`, [guildId, charId, days, limit]);
    return rows;
}

const ICON = { angle: '🎬', turn: '🔄', fine: '💸', suspension: '🚫' };
function eventLine(e, { date = true } = {}) {
    const icon = e.kind === 'angle' ? (ANGLES[e.subtype]?.emoji || '🎬') : e.kind === 'turn' ? (ALIGN[e.subtype]?.emoji || '🔄') : (ICON[e.kind] || '•');
    const when = date ? ` _(${new Date(e.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})_` : '';
    return `${icon} ${String(e.body || '').replace(/\n.*/s, '')}${when}`;
}

/** Makes a feud between two wrestlers hotter (or cooler), starting one for hostile angles. Returns the feud id or null. */
async function heatUp(guildId, a, b, { heat = 0, hostile = false, moment = null, by }, client = pool) {
    const { rows } = await client.query(
        `SELECT * FROM feuds WHERE guild_id = $1 AND status = 'active' AND ((char_a = $2 AND char_b = $3) OR (char_a = $3 AND char_b = $2)) ORDER BY id DESC LIMIT 1`, [guildId, a.id, b.id]);
    let feud = rows[0];
    if (!feud && !hostile) return null;
    if (!feud) {
        const { rows: made } = await client.query(
            `INSERT INTO feuds (guild_id, name, char_a, char_b, boost, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
            [guildId, `${a.name} vs ${b.name}`.slice(0, 60), a.id, b.id, Math.max(-40, Math.min(40, heat)), by]);
        feud = made[0];
    } else if (heat) {
        await client.query(`UPDATE feuds SET boost = GREATEST(-40, LEAST(40, boost + $2)) WHERE id = $1`, [feud.id, heat]);
    }
    if (moment) await client.query(`INSERT INTO feud_entries (feud_id, body, created_by) VALUES ($1,$2,$3)`, [feud.id, String(moment).slice(0, 500), by]);
    return feud.id;
}

// ------------------------------------------------------------------ posting

async function guildRow(guildId) {
    const { rows } = await pool.query(`SELECT * FROM guilds WHERE guild_id = $1`, [guildId]);
    return rows[0] || {};
}
/** The news / announcements channel: Breaking News, falling back to Lil Jimmy's channel. */
const newsChannelOf = (g) => g.ai_news_channel_id || g.ai_gm_channel_id || null;

/** Posts in the news channel. Returns the channel id, or null when there's no news channel (or it can't be reached). */
async function postNews(client, guildId, payload) {
    const g = await guildRow(guildId);
    const chId = newsChannelOf(g);
    if (!chId || !client?.channels) return null;
    const ch = await client.channels.fetch(chId).catch(() => null);
    if (!ch?.send) return null;
    try { await ch.send({ allowedMentions: NO_MENTIONS, ...payload }); } catch (e) { console.error('News post failed:', e.message); return null; }
    return chId;
}

const COLORS = { news: 0xE74C3C, gm: 0x9B59B6, gold: 0xF1C40F, love: 0xE91E63 };
function newsEmbed(title, description, color = COLORS.news, footer = null) {
    const e = new EmbedBuilder().setColor(color).setTitle(title).setDescription(String(description).slice(0, 4000)).setTimestamp(new Date());
    if (footer) e.setFooter({ text: footer });
    return e;
}
/** "Posted in #news." or a hint to set the channel. */
const postedNote = (chId) => (chId ? `📰 Posted in <#${chId}>.` : '📰 Not posted: no news channel is set. Pick one in 🛠 Staff → 📺 Channels → News & announcements.');

module.exports = {
    themeCheck, themeText, ANGLES, REWARDS, ALIGN, logEvent, recentEvents, eventLine, heatUp,
    guildRow, newsChannelOf, postNews, newsEmbed, postedNote, COLORS
};
