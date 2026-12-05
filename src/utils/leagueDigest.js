// 3.22: plain-text facts about the league for the AI to write from. The AI is told to use only these.

const { pool } = require('../db/pool');
const { MATCH_CONFIG, FINISH_LABEL } = require('./constants');
const { DIVISION_LABELS } = require('./discordHelpers');

const DAY = 864e5;
const div = (d) => DIVISION_LABELS[d] || d;

/** One line per match: "Dec 3 · Men's · Singles · US Title: Roman Reigns def. Cody Rhodes by Pinfall (No DQ)". */
async function matchLines(guildId, { start = null, end = null, ids = null, limit = 60 } = {}) {
    const where = ['m.guild_id = $1'];
    const args = [guildId];
    if (ids) { args.push(ids.map(String)); where.push(`m.id = ANY($${args.length}::bigint[])`); }
    if (start) { args.push(start); where.push(`m.created_at >= $${args.length}`); }
    if (end) { args.push(end); where.push(`m.created_at < $${args.length}`); }
    const { rows } = await pool.query(
        `SELECT m.id, m.match_type, m.result_type, m.finish, m.stipulation, m.created_at, m.title_effect->>'type' AS effect,
                t.name AS title_name, ct.name AS contender_for,
                (SELECT c.division FROM match_participants mp JOIN characters c ON c.id = mp.character_id WHERE mp.match_id = m.id LIMIT 1) AS division,
                (SELECT string_agg(c.name, ' & ' ORDER BY mp.id) FROM match_participants mp JOIN characters c ON c.id = mp.character_id WHERE mp.match_id = m.id AND mp.is_winner) AS winners,
                (SELECT string_agg(c.name, ', ' ORDER BY mp.id) FROM match_participants mp JOIN characters c ON c.id = mp.character_id WHERE mp.match_id = m.id AND mp.is_winner IS NOT TRUE) AS others,
                (SELECT string_agg(c.name, ' vs ' ORDER BY mp.id) FROM match_participants mp JOIN characters c ON c.id = mp.character_id WHERE mp.match_id = m.id) AS everyone
         FROM matches m LEFT JOIN titles t ON t.id = m.title_id LEFT JOIN titles ct ON ct.id = m.contender_title_id
         WHERE ${where.join(' AND ')} ORDER BY m.created_at DESC LIMIT ${Number(limit)}`, args);
    return rows.reverse().map((m) => {
        const when = new Date(m.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
        const label = MATCH_CONFIG[m.match_type]?.label || m.match_type;
        const belt = m.title_name ? ` for the ${m.title_name}` : m.contender_for ? ` (#1 contender match for the ${m.contender_for})` : '';
        let result;
        if (m.result_type === 'draw') result = `${m.everyone} ended in a draw`;
        else if (m.result_type === 'no_contest') result = `${m.everyone} ended in a no contest`;
        else result = `${m.winners} def. ${m.others}${m.finish ? ` by ${FINISH_LABEL[m.finish] || m.finish}` : ''}`;
        const change = m.effect === 'title_change' ? ' (NEW CHAMPION)' : m.effect === 'new_reign' ? ' (won the vacant title)' : m.effect === 'defense' ? ' (successful defense)' : '';
        return `${when} · ${div(m.division)} · ${label}${belt}: ${result}${change}${m.stipulation ? ` [${m.stipulation}]` : ''}`;
    });
}

/** Current champions, one line each. */
async function championLines(guildId) {
    const { rows } = await pool.query(
        `SELECT t.name, COALESCE(tm.name, c.name, tr.reign_char_name) AS holder, tr.won_date, tr.defenses
         FROM titles t JOIN title_reigns tr ON tr.title_id = t.id AND tr.lost_date IS NULL
         LEFT JOIN characters c ON c.id = tr.character_id LEFT JOIN teams tm ON tm.id = tr.team_id
         WHERE t.guild_id = $1 ORDER BY t.division, t.name`, [guildId]);
    return rows.map((r) => `${r.name}: ${r.holder} (${Math.max(0, Math.floor((Date.now() - new Date(r.won_date)) / DAY))} days, ${r.defenses} defenses)`);
}

/** Win/loss for each wrestler in a window, best first. */
async function bestInWindow(guildId, start, end, limit = 5) {
    const { rows } = await pool.query(
        `SELECT c.name, c.division,
                COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND mp.is_winner)::int AS w,
                COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND mp.is_winner = false)::int AS l,
                COUNT(*) FILTER (WHERE m.is_title_match AND mp.is_winner)::int AS tw
         FROM match_participants mp JOIN matches m ON m.id = mp.match_id JOIN characters c ON c.id = mp.character_id
         WHERE m.guild_id = $1 AND m.created_at >= $2 AND m.created_at < $3
         GROUP BY c.id, c.name, c.division HAVING COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND mp.is_winner) > 0
         ORDER BY w DESC, l ASC, tw DESC, c.name LIMIT ${Number(limit)}`, [guildId, start, end]);
    return rows;
}

/** Active feuds. */
async function feudLines(guildId) {
    const { rows } = await pool.query(
        `SELECT f.name, a.name AS a_name, b.name AS b_name FROM feuds f JOIN characters a ON a.id = f.char_a JOIN characters b ON b.id = f.char_b
         WHERE f.guild_id = $1 AND f.status = 'active' ORDER BY f.id DESC LIMIT 6`, [guildId]).catch(() => ({ rows: [] }));
    return rows.map((f) => `${f.name ? `${f.name}: ` : ''}${f.a_name} vs ${f.b_name}`);
}

/** Wrestlers on a 3+ match win or losing streak right now (decisive matches only). */
async function streakLines(guildId) {
    const { rows } = await pool.query(
        `WITH r AS (
            SELECT c.id, c.name, mp.is_winner, m.created_at,
                   ROW_NUMBER() OVER (PARTITION BY c.id ORDER BY m.created_at DESC, m.id DESC) AS n
            FROM match_participants mp JOIN matches m ON m.id = mp.match_id JOIN characters c ON c.id = mp.character_id
            WHERE m.guild_id = $1 AND m.result_type = 'decisive' AND mp.is_winner IS NOT NULL AND c.status = 'approved')
         SELECT id, name, (array_agg(is_winner ORDER BY n))[1] AS last, array_agg(is_winner ORDER BY n) AS seq FROM r WHERE n <= 15 GROUP BY id, name`, [guildId]);
    const out = [];
    for (const r of rows) {
        let k = 0;
        for (const x of r.seq) { if (x === r.last) k++; else break; }
        if (k >= 3) out.push({ name: r.name, k, win: r.last });
    }
    return out.sort((a, b) => b.k - a.k).slice(0, 8).map((s) => `${s.name}: ${s.k}-match ${s.win ? 'WIN' : 'LOSING'} streak`);
}

/** Everything for "Catch me up" over the last `days` days. */
async function catchUpFacts(guildId, days) {
    const end = new Date();
    const start = new Date(end.getTime() - days * DAY);
    const matches = await matchLines(guildId, { start, end, limit: 60 });
    const best = await bestInWindow(guildId, start, end, 5);
    const parts = [`Time period: the last ${days} day${days === 1 ? '' : 's'}. Matches in this period: ${matches.length}${matches.length >= 60 ? ' (showing the latest 60)' : ''}.`];
    parts.push(`Results (oldest first):\n${matches.length ? matches.join('\n') : 'None.'}`);
    if (best.length) parts.push(`Best records in this period:\n${best.map((b) => `${b.name} (${div(b.division)}): ${b.w}-${b.l}`).join('\n')}`);
    const st = await streakLines(guildId);
    if (st.length) parts.push(`Current streaks:\n${st.join('\n')}`);
    const champs = await championLines(guildId);
    if (champs.length) parts.push(`Current champions:\n${champs.join('\n')}`);
    const feuds = await feudLines(guildId);
    if (feuds.length) parts.push(`Active feuds:\n${feuds.join('\n')}`);
    // 4.0: the talk, not just the results
    const drama = await dramaLines(guildId, start, end, 25);
    if (drama.length) parts.push(`Social media, callouts and interviews:\n${drama.join('\n')}`);
    return { text: parts.join('\n\n'), matches: matches.length, drama: drama.length };
}

module.exports = { matchLines, championLines, bestInWindow, feudLines, streakLines, catchUpFacts, DAY };

/**
 * 4.0: the talk around the matches: social posts, callouts, comebacks, interviews and no-comments.
 * One line each, oldest first.
 */
async function dramaLines(guildId, start, end, limit = 30) {
    const day = (d) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const clip = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
    const { rows: posts } = await pool.query(
        `SELECT p.created_at, p.body, p.reply_to, c.name AS who, t.name AS target, g.name AS team, f.name AS faction
         FROM ai_social_posts p JOIN characters c ON c.id = p.character_id LEFT JOIN characters t ON t.id = p.target_character_id
         LEFT JOIN teams g ON p.group_type = 'team' AND g.id = p.group_id LEFT JOIN factions f ON p.group_type = 'faction' AND f.id = p.group_id
         WHERE p.guild_id = $1 AND p.status = 'posted' AND p.created_at >= $2 AND p.created_at < $3 ORDER BY p.created_at DESC LIMIT ${Number(limit)}`,
        [guildId, start, end]).catch(() => ({ rows: [] }));
    const { rows: ivs } = await pool.query(
        `SELECT iv.created_at, iv.kind, iv.answers, iv.character_ids, iv.topic,
                (SELECT string_agg(c.name, ' & ') FROM characters c WHERE c.id = ANY(iv.character_ids)) AS who
         FROM ai_interviews iv WHERE iv.guild_id = $1 AND iv.status = 'posted' AND iv.created_at >= $2 AND iv.created_at < $3
         ORDER BY iv.created_at DESC LIMIT ${Number(limit)}`, [guildId, start, end]).catch(() => ({ rows: [] }));
    const out = [];
    for (const p of posts) {
        const group = p.team || p.faction;
        const what = group ? `📢 ${group} (statement)` : p.target ? (p.reply_to ? `📱 ${p.who} fired back at ${p.target}` : `📱 ${p.who} called out ${p.target}`) : `📱 ${p.who} posted`;
        out.push({ at: p.created_at, line: `${day(p.created_at)} · ${what}: "${clip(p.body, 170)}"` });
    }
    for (const iv of ivs) {
        const said = Object.values(iv.answers || {}).flat().filter(Boolean);
        const kind = iv.kind === 'contract' ? '🎟 Contract signing' : iv.kind === 'response' ? '🎤 Response interview' : '🎤 Interview';
        out.push({ at: iv.created_at, line: `${day(iv.created_at)} · ${kind} with ${iv.who}: ${said.length ? `"${clip(said[0], 150)}"` : 'DECLINED TO COMMENT'}` });
    }
    return out.sort((a, b) => new Date(a.at) - new Date(b.at)).map((x) => x.line);
}

/**
 * 4.0 🔥 Storyline tracker: the hottest pairs from the last `days` days.
 * Callouts / comebacks (3 each), contract signings (3), matches against each other (2), an active feud (+5).
 */
async function hotPairs(guildId, days = 30, limit = 10) {
    const since = new Date(Date.now() - days * DAY);
    const key = (a, b) => [String(a), String(b)].sort((x, y) => Number(x) - Number(y)).join(':');
    const pairs = new Map();
    const bump = (a, b, what, pts) => {
        if (!a || !b || String(a) === String(b)) return;
        const k = key(a, b);
        const p = pairs.get(k) || { a: k.split(':')[0], b: k.split(':')[1], score: 0, callouts: 0, matches: 0, signings: 0, feud: false };
        p.score += pts;
        if (what) p[what] += 1;
        pairs.set(k, p);
    };
    const { rows: posts } = await pool.query(
        `SELECT character_id, target_character_id FROM ai_social_posts WHERE guild_id = $1 AND status = 'posted' AND target_character_id IS NOT NULL AND created_at >= $2`, [guildId, since]).catch(() => ({ rows: [] }));
    for (const p of posts) bump(p.character_id, p.target_character_id, 'callouts', 3);
    const { rows: cts } = await pool.query(
        `SELECT character_ids FROM ai_interviews WHERE guild_id = $1 AND kind = 'contract' AND created_at >= $2`, [guildId, since]).catch(() => ({ rows: [] }));
    for (const c of cts) bump(c.character_ids[0], c.character_ids[1], 'signings', 3);
    const { rows: ms } = await pool.query(
        `SELECT a.character_id AS a, b.character_id AS b FROM match_participants a
         JOIN match_participants b ON b.match_id = a.match_id AND a.character_id < b.character_id AND (a.team_number IS NULL OR b.team_number IS DISTINCT FROM a.team_number)
         JOIN matches m ON m.id = a.match_id WHERE m.guild_id = $1 AND m.created_at >= $2`, [guildId, since]);
    for (const m of ms) bump(m.a, m.b, 'matches', 2);
    const { rows: fs } = await pool.query(`SELECT char_a, char_b FROM feuds WHERE guild_id = $1 AND status = 'active'`, [guildId]).catch(() => ({ rows: [] }));
    for (const f of fs) {
        bump(f.char_a, f.char_b, null, 5);
        const p = pairs.get(key(f.char_a, f.char_b));
        if (p) p.feud = true;
    }
    const top = [...pairs.values()].filter((p) => p.callouts || p.signings || p.feud || p.matches >= 2).sort((x, y) => y.score - x.score).slice(0, limit);
    if (!top.length) return [];
    const ids = [...new Set(top.flatMap((p) => [p.a, p.b]))];
    const { rows: names } = await pool.query(`SELECT id, name, division FROM characters WHERE id = ANY($1::bigint[]) AND status = 'approved'`, [ids]);
    const nm = new Map(names.map((r) => [String(r.id), r]));
    return top.filter((p) => nm.has(p.a) && nm.has(p.b)).map((p) => ({ ...p, aName: nm.get(p.a).name, bName: nm.get(p.b).name, division: nm.get(p.a).division }));
}

module.exports.dramaLines = dramaLines;
module.exports.hotPairs = hotPairs;
