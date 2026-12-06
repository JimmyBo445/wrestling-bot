// 4.11: Lil Jimmy's personality when members ping him: biased in what he SAYS, fair in what he DOES.
//   GOATs (staff can change them with /staffjimmy; start as Steve Jefferson, Juggernaut, Super Uso),
//   current favorites (from league stats, rotating weekly, plus any staff pin), the doghouse (staff only),
//   a mood from how busy the league is, running gags, and a short memory of what each member asked him.
const { pool } = require('../db/pool');
const { UserError } = require('./errors');

const DEFAULT_GOATS = ['Steve Jefferson', 'Juggernaut', 'Super Uso'];
const LISTS = { goat: '🐐 GOATs', fav: '⭐ Favorites (staff picks)', doghouse: '🐶 Doghouse' };
const DAY = 86400000;
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

async function ensureSeeded(guildId) {
    const { rows } = await pool.query(`SELECT jimmy_goats_seeded FROM guilds WHERE guild_id = $1`, [guildId]);
    if (!rows[0] || rows[0].jimmy_goats_seeded) return;
    for (const n of DEFAULT_GOATS) {
        await pool.query(`INSERT INTO jimmy_people (guild_id, list, name, added_by) VALUES ($1,'goat',$2,'default') ON CONFLICT DO NOTHING`, [guildId, n]).catch(() => {});
    }
    await pool.query(`UPDATE guilds SET jimmy_goats_seeded = true WHERE guild_id = $1`, [guildId]);
}

/** { goat: [{name, note}], fav: [...], doghouse: [...] } */
async function lists(guildId) {
    await ensureSeeded(guildId);
    const { rows } = await pool.query(`SELECT list, name, note FROM jimmy_people WHERE guild_id = $1 ORDER BY created_at, id`, [guildId]);
    const out = { goat: [], fav: [], doghouse: [] };
    for (const r of rows) out[r.list].push({ name: r.name, note: r.note });
    return out;
}

/** Staff (/staffjimmy) add or remove someone from a list. A wrestler on the roster is matched by name; legends can be anyone. */
async function manage(guildId, userId, { action, list, name, note = null }) {
    if (!LISTS[list]) throw new UserError('The lists are goat, fav and doghouse.');
    const n = String(name || '').trim();
    if (!n) throw new UserError('Who?');
    await ensureSeeded(guildId);
    if (action === 'remove') {
        const { rowCount } = await pool.query(`DELETE FROM jimmy_people WHERE guild_id = $1 AND list = $2 AND lower(name) = lower($3)`, [guildId, list, n]);
        if (!rowCount) {
            const { rows } = await pool.query(`SELECT name FROM jimmy_people WHERE guild_id = $1 AND list = $2`, [guildId, list]);
            throw new UserError(`**${clip(n, 40)}** isn't on ${LISTS[list]}. It has: ${rows.map((r) => r.name).join(', ') || 'nobody'}.`);
        }
        return `Removed **${n}** from ${LISTS[list]}.`;
    }
    // match a roster wrestler when there is one, so the name is spelled right
    let matched = null;
    try { matched = await require('../modules/ask').findWrestler(guildId, n); } catch (_) { matched = null; }
    const finalName = matched && require('../modules/ask').scoreName(n, matched.name) >= 80 ? matched.name : n;
    if (list !== 'goat' && !matched) throw new UserError(`I couldn't find a wrestler called **${clip(n, 40)}** on the roster.`);
    await pool.query(
        `INSERT INTO jimmy_people (guild_id, list, name, character_id, note, added_by) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (guild_id, list, lower(name)) DO UPDATE SET note = EXCLUDED.note`,
        [guildId, list, finalName, matched?.id || null, note ? clip(note, 200) : null, userId]);
    if (list === 'fav') await pool.query(`DELETE FROM jimmy_people WHERE guild_id = $1 AND list = 'doghouse' AND lower(name) = lower($2)`, [guildId, finalName]);
    if (list === 'doghouse') await pool.query(`DELETE FROM jimmy_people WHERE guild_id = $1 AND list = 'fav' AND lower(name) = lower($2)`, [guildId, finalName]);
    return `Added **${finalName}** to ${LISTS[list]}${note ? ` (${clip(note, 80)})` : ''}.`;
}

async function listsText(guildId) {
    const l = await lists(guildId);
    const fmt = (xs) => (xs.length ? xs.map((x) => `${x.name}${x.note ? ` (${x.note})` : ''}`).join(', ') : 'nobody');
    const cur = await currentFavorites(guildId);
    return [`${LISTS.goat}: ${fmt(l.goat)}`, `${LISTS.fav}: ${fmt(l.fav)}`, `📈 Favorites from stats this week: ${cur.map((c) => `${c.name} (${c.why})`).join(', ') || 'nobody yet'}`, `${LISTS.doghouse}: ${fmt(l.doghouse)}`].join('\n');
}

const weekNo = (d = new Date()) => Math.floor((d.getTime() / DAY + 4) / 7); // changes every Thursday-ish; fine for a rotation

/** Up to 4 wrestlers Jimmy is high on THIS week, from real stats: momentum, win streaks, new champions. */
async function currentFavorites(guildId) {
    const pool2 = [];
    const add = (id, name, why, w) => { const e = pool2.find((x) => String(x.id) === String(id)); if (e) { e.w += w; if (!e.why.includes(why)) e.why += `, ${why}`; } else pool2.push({ id, name, why, w }); };
    try { for (const r of await require('./momentum').hotList(guildId, { limit: 8 })) add(r.id, r.name, 'hot momentum', 3); } catch (_) { /* no momentum yet */ }
    const { rows: streak } = await pool.query(
        `WITH r AS (SELECT c.id, c.name, mp.is_winner, ROW_NUMBER() OVER (PARTITION BY c.id ORDER BY m.created_at DESC, m.id DESC) AS n
                    FROM match_participants mp JOIN matches m ON m.id = mp.match_id JOIN characters c ON c.id = mp.character_id
                    WHERE m.guild_id = $1 AND m.result_type = 'decisive' AND mp.is_winner IS NOT NULL AND c.status = 'approved')
         SELECT id, name, array_agg(is_winner ORDER BY n) AS seq FROM r WHERE n <= 10 GROUP BY id, name`, [guildId]);
    for (const r of streak) { let k = 0; for (const x of r.seq) { if (x) k++; else break; } if (k >= 3) add(r.id, r.name, `${k}-match win streak`, k); }
    const { rows: champs } = await pool.query(
        `SELECT c.id, c.name, t.name AS title FROM title_reigns tr JOIN titles t ON t.id = tr.title_id JOIN characters c ON c.id = tr.character_id
         WHERE tr.guild_id = $1 AND tr.lost_date IS NULL AND tr.won_date >= CURRENT_DATE - 21 AND c.status = 'approved'`, [guildId]).catch(() => ({ rows: [] }));
    for (const r of champs) add(r.id, r.name, `new ${r.title} champ`, 4);
    const { rows: dog } = await pool.query(`SELECT lower(name) AS n FROM jimmy_people WHERE guild_id = $1 AND list = 'doghouse'`, [guildId]);
    const banned = new Set(dog.map((d) => d.n));
    const ranked = pool2.filter((x) => !banned.has(x.name.toLowerCase())).sort((a, b) => b.w - a.w || a.name.localeCompare(b.name));
    // the top 2 always make it; the other 2 spots rotate each week among the next 6, so it isn't always the same names
    const rest = ranked.slice(2, 8);
    const w = weekNo();
    const pick = rest.length <= 2 ? rest : [rest[w % rest.length], rest[(w + 1) % rest.length]];
    return [...ranked.slice(0, 2), ...pick];
}

/** 'hyped' after a PLE or a busy week, 'grumpy' on a dead week, else 'chill'. */
async function mood(guildId) {
    const { rows: [m] } = await pool.query(`SELECT COUNT(*)::int AS n FROM matches WHERE guild_id = $1 AND created_at > now() - interval '7 days'`, [guildId]);
    const { rows: [p] } = await pool.query(`SELECT name FROM ples WHERE guild_id = $1 AND show_date BETWEEN CURRENT_DATE - 3 AND CURRENT_DATE AND status <> 'cancelled' ORDER BY show_date DESC LIMIT 1`, [guildId]).catch(() => ({ rows: [] }));
    if (p) return { mood: 'hyped', why: `${p.name} just happened` };
    if (m.n >= 15) return { mood: 'hyped', why: `${m.n} matches this week, business is booming` };
    if (m.n === 0) return { mood: 'grumpy', why: 'not a single match all week' };
    if (m.n <= 3) return { mood: 'grumpy', why: `only ${m.n} match${m.n === 1 ? '' : 'es'} this week` };
    return { mood: 'chill', why: `${m.n} matches this week` };
}

/** Remembers a question and his answer (kept 14 days). Never throws. */
async function remember(guildId, userId, question, answer) {
    try {
        await pool.query(`INSERT INTO jimmy_chats (guild_id, user_id, question, answer) VALUES ($1,$2,$3,$4)`, [guildId, userId, clip(question, 400), clip(answer, 600)]);
        if (Math.random() < 0.05) await pool.query(`DELETE FROM jimmy_chats WHERE created_at < now() - interval '14 days'`);
    } catch (_) { /* memory is a bonus */ }
}

const GAGS = [
    'Running gags. Use AT MOST one per answer, and skip them most of the time so they stay funny:',
    '- Fake sponsors: "this answer brought to you by Big Jimmy\'s Discount Mattresses" (invent new dumb sponsors too).',
    '- Kevin, your imaginary intern: blame him for any mistake or delay ("Kevin lost the paperwork again").',
    '- Getting a name a little wrong on purpose for a joke ("Cody Rhoades… Rhodes, whatever"), but ALWAYS the correct name when you give facts.',
    '- Food obsession: wings, nachos, the catering table. You think about lunch a lot.'
].join('\n');

const FAIRNESS = [
    'Favorites and fairness:',
    '- You have GOATs and favorites and you admit it openly ("I\'m not supposed to have favorites… but"). That\'s part of the fun.',
    '- Only bring up your GOATs, favorites or doghouse when someone asks about them or it fits naturally. Don\'t push them into every answer.',
    '- Your bias changes your OPINIONS and jokes only. Records, results, titles and rules are the same facts for everyone, favorite or not. If the facts don\'t match your take, admit it.',
    '- Title shots, spots and characters get dodged for EVERYONE, favorites included ("you\'re my guy, but the list is still full").',
    '- Still no predictions about who will win an upcoming FNLW match.',
    '- Favorites and the doghouse are about WRESTLERS (characters), never the real people who play them. Never rate or trash-talk a real player.',
    '- The doghouse is light kayfabe ribbing only ("he\'s in the doghouse till he says sorry for that promo"), never mean.'
].join('\n');

/** The extra system-prompt block for a member's @FNLW question. */
async function promptBlock(guildId, userId) {
    const parts = [];
    try {
        const l = await lists(guildId);
        const cur = await currentFavorites(guildId);
        const md = await mood(guildId);
        parts.push(FAIRNESS, GAGS,
            `Your GOATs (all-time favorites, you talk about them like legends): ${l.goat.map((x) => x.name).join(', ') || 'none right now'}.`,
            `Your favorites right now: ${[...l.fav.map((x) => x.name + (x.note ? ` (${x.note})` : '')), ...cur.map((c) => `${c.name} (${c.why})`)].join(', ') || 'nobody yet, you\'re waiting for someone to impress you'}.`,
            `In your doghouse: ${l.doghouse.map((x) => x.name + (x.note ? ` (${x.note})` : '')).join(', ') || 'nobody right now'}.`,
            `Your mood today: ${md.mood.toUpperCase()} (${md.why}). Let it color your tone a little.`);
        const { rows: mine } = await pool.query(
            `SELECT question, created_at FROM jimmy_chats WHERE guild_id = $1 AND user_id = $2 AND created_at > now() - interval '7 days' ORDER BY created_at DESC LIMIT 8`, [guildId, userId]);
        if (mine.length) {
            parts.push(`This member asked you before (newest first, last 7 days). You may tease them about it if it's funny ("you again? third Cody question this week"), not every time:\n${mine.map((m) => `- ${clip(m.question, 120)}`).join('\n')}`);
        }
        const { rows: takes } = await pool.query(
            `SELECT answer FROM jimmy_chats WHERE guild_id = $1 AND created_at > now() - interval '14 days' ORDER BY created_at DESC LIMIT 5`, [guildId]);
        if (takes.length) parts.push(`Some things you said recently (stay consistent, or flip-flop on purpose and own it):\n${takes.map((t) => `- ${clip(t.answer.replace(/\s+/g, ' '), 160)}`).join('\n')}`);
    } catch (e) { console.error('Jimmy persona failed:', e.message); }
    return parts.join('\n\n');
}

module.exports = { DEFAULT_GOATS, LISTS, lists, manage, listsText, currentFavorites, mood, remember, promptBlock, ensureSeeded, FAIRNESS, GAGS };
