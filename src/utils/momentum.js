// 4.5: momentum. Wrestlers earn it from promos, social posts, interviews and wins (title wins count more).
// It slowly fades: every point loses half its value after `half_life_days`. Staff can add or take it away,
// pick a Promo of the Week (bonus), and a 💰 bounty can pay out in momentum.
// Anti-abuse (staff can change all of it): promos need a minimum length, there's a cooldown between promos,
// a daily cap on what a wrestler can earn from talking (promos, social, interviews), and no copy-paste.
const crypto = require('crypto');
const { pool } = require('../db/pool');
const { UserError } = require('./errors');

const DEFAULTS = {
    promo: 5, social: 2, interview: 4, win: 3, title: 8, bounty: 15, pow: 10,
    promo_min: 200, promo_cooldown_h: 6, daily_cap: 15, half_life_days: 14
};
const LABELS = {
    promo: 'Points per promo', social: 'Points per social post', interview: 'Points per interview', win: 'Points per win', title: 'Points per title match win',
    bounty: 'Points for a momentum bounty', pow: 'Promo of the Week bonus', promo_min: 'Shortest promo (characters)', promo_cooldown_h: 'Hours between promos',
    daily_cap: 'Daily cap from talking', half_life_days: 'Fade: half gone after (days)'
};
const TALK = ['promo', 'social', 'interview'];

async function settings(guildId) {
    const { rows } = await pool.query(`SELECT momentum_settings FROM guilds WHERE guild_id = $1`, [guildId]);
    return { ...DEFAULTS, ...(rows[0]?.momentum_settings || {}) };
}
async function saveSettings(guildId, patch) {
    const cur = await settings(guildId);
    const next = { ...cur };
    for (const [k, v] of Object.entries(patch)) {
        if (!(k in DEFAULTS)) continue;
        const n = Number(v);
        const max = k === 'promo_min' ? 1500 : k === 'half_life_days' ? 365 : k === 'promo_cooldown_h' ? 168 : 100;
        const min = k === 'half_life_days' ? 1 : 0;
        if (!Number.isInteger(n) || n < min || n > max) throw new UserError(`${LABELS[k]} must be a whole number from ${min} to ${max}. Nothing was changed.`);
        next[k] = n;
    }
    await pool.query(`UPDATE guilds SET momentum_settings = $2 WHERE guild_id = $1`, [guildId, JSON.stringify(next)]);
    return next;
}

/** SQL for a faded score; $HALF is replaced by the half-life in days. */
const FADED = (half) => `SUM(me.points * power(0.5, GREATEST(0, EXTRACT(EPOCH FROM (now() - me.created_at))) / 86400.0 / ${Number(half) || 14}))`;

/**
 * Gives (or takes) momentum. Talking (promos, social, interviews) is capped per day; staff changes and wins are not.
 * Returns { points, why } where why says why fewer (or no) points were given.
 */
async function award(guildId, characterId, points, source, { reason = null, ref = null, by = 'bot', client = pool } = {}) {
    if (!points) return { points: 0, why: null };
    let give = points, why = null;
    if (TALK.includes(source) && points > 0) {
        const s = await settings(guildId);
        const { rows: [d] } = await client.query(
            `SELECT COALESCE(SUM(points), 0)::int AS n FROM momentum_events WHERE character_id = $1 AND source = ANY($2::text[]) AND created_at > now() - interval '24 hours'`, [characterId, TALK]);
        const left = Math.max(0, s.daily_cap - d.n);
        if (left <= 0) return { points: 0, why: `the daily cap (${s.daily_cap}) is reached` };
        if (give > left) { give = left; why = `the daily cap (${s.daily_cap}) is reached`; }
    }
    if (ref) {
        const { rows } = await client.query(`SELECT 1 FROM momentum_events WHERE character_id = $1 AND ref = $2 AND source = $3`, [characterId, ref, source]);
        if (rows.length) return { points: 0, why: 'already counted' };
    }
    await client.query(`INSERT INTO momentum_events (guild_id, character_id, points, source, reason, ref, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [guildId, characterId, give, source, reason, ref, by]);
    return { points: give, why };
}

/** Current momentum for some wrestlers: Map id → whole number. */
async function scores(guildId, ids = null) {
    const s = await settings(guildId);
    const { rows } = await pool.query(
        `SELECT me.character_id, ${FADED(s.half_life_days)} AS m FROM momentum_events me
         WHERE me.guild_id = $1 AND ($2::bigint[] IS NULL OR me.character_id = ANY($2::bigint[])) GROUP BY me.character_id`, [guildId, ids ? ids.map(String) : null]);
    return new Map(rows.map((r) => [String(r.character_id), Math.round(Number(r.m))]));
}

/** The hot list: approved wrestlers by momentum, best first. */
async function hotList(guildId, { division = null, limit = 10 } = {}) {
    const s = await settings(guildId);
    const { rows } = await pool.query(
        `SELECT c.id, c.name, c.division, c.popularity, ROUND(${FADED(s.half_life_days)})::int AS m
         FROM momentum_events me JOIN characters c ON c.id = me.character_id
         WHERE me.guild_id = $1 AND c.status = 'approved' AND ($2::text IS NULL OR c.division = $2)
         GROUP BY c.id HAVING ROUND(${FADED(s.half_life_days)}) > 0 ORDER BY m DESC, lower(c.name) LIMIT $3`, [guildId, division, limit]);
    return rows;
}

/** One wrestler's momentum and place in their division. */
async function standing(guildId, c) {
    const list = await hotList(guildId, { division: c.division, limit: 500 });
    const i = list.findIndex((r) => String(r.id) === String(c.id));
    return { m: i >= 0 ? list[i].m : 0, rank: i >= 0 ? i + 1 : null, of: list.length };
}

/** After a match is logged: winners get momentum (title match wins more). Never throws. */
async function onMatch(guildId, out) {
    try {
        if (out.resultType !== 'decisive' || !out.winnerIdx?.length) return;
        const s = await settings(guildId);
        const pts = out.title ? s.title : s.win;
        const winners = out.characters.filter((_, i) => out.winnerIdx.includes(i));
        for (const w of winners) await award(guildId, w.id, pts, out.title ? 'title' : 'win', { reason: out.title ? `Won a ${out.title.name} match` : 'Won a match', ref: `match:${out.matchId}` });
    } catch (e) { console.error('Momentum for a match failed:', e.message); }
}
async function onUndo(matchId) {
    await pool.query(`DELETE FROM momentum_events WHERE ref = $1`, [`match:${matchId}`]).catch(() => {});
}

// ------------------------------------------------------------------ promos

const fingerprint = (text) => crypto.createHash('sha1').update(String(text).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).digest('hex');

/**
 * Saves a promo and gives momentum (if allowed). Throws when it can't be posted at all (too short, copied).
 * Returns { promo, points, why }.
 */
async function savePromo(guildId, c, userId, text, { channelId = null, messageId = null } = {}) {
    const s = await settings(guildId);
    const body = String(text || '').trim();
    if (body.length < s.promo_min) throw new UserError(`Promos need at least ${s.promo_min} characters (yours is ${body.length}). Say a bit more!`);
    const fp = fingerprint(body);
    const { rows: dup } = await pool.query(`SELECT 1 FROM promos WHERE guild_id = $1 AND fingerprint = $2`, [guildId, fp]);
    if (dup.length) throw new UserError('That promo was already cut before. Copy-pasted promos don\'t count; write a fresh one.');
    let why = null, points = 0;
    const { rows: last } = await pool.query(`SELECT created_at FROM promos WHERE character_id = $1 AND points > 0 ORDER BY created_at DESC LIMIT 1`, [c.id]);
    const since = last[0] ? (Date.now() - new Date(last[0].created_at).getTime()) / 3600000 : Infinity;
    const { rows: [p] } = await pool.query(
        `INSERT INTO promos (guild_id, character_id, user_discord_id, body, fingerprint, channel_id, message_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [guildId, c.id, userId, body, fp, channelId, messageId]);
    if (since < s.promo_cooldown_h) why = `${c.name} cut a promo less than ${s.promo_cooldown_h} hour${s.promo_cooldown_h === 1 ? '' : 's'} ago`;
    else ({ points, why } = await award(guildId, c.id, s.promo, 'promo', { reason: 'Cut a promo', ref: `promo:${p.id}`, by: userId }));
    await pool.query(`UPDATE promos SET points = $2, no_points_why = $3 WHERE id = $1`, [p.id, points, points ? null : why]);
    return { promo: { ...p, points }, points, why };
}

/** Popularity as words, for AI writing and staff hints. */
function starLabel(pop) {
    if (!pop) return null;
    if (pop >= 80) return 'main-eventer, a huge star';
    if (pop >= 60) return 'upper midcard, popular';
    if (pop >= 40) return 'midcard';
    return 'lower card, still building';
}

module.exports = { DEFAULTS, LABELS, settings, saveSettings, award, scores, hotList, standing, onMatch, onUndo, savePromo, fingerprint, starLabel };
