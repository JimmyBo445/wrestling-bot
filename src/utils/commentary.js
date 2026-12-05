// 4.4: the commentary booth recaps a finished show (RAW, SmackDown, LuchaDerpy each have their own team).
// It's an AI draft like everything else: staff check it, then ✅ Post sends it to the commentary channel.
const { pool } = require('../db/pool');
const { UserError } = require('./errors');

const BOOTHS = {
    raw: { voice: 'booth_raw', names: 'Ethan King & Magic Man' },
    smackdown: { voice: 'booth_smackdown', names: 'Demetrius Bartholomew & Paige Kylie' },
    luchaderpy: { voice: 'booth_luchaderpy', names: 'Colby Ladner, Tre Tre Trizzy & Dre Dre Drizzy' }
};

/** The facts the booth works from: show, venue, results in card order, main events, stats, and story since last week. */
async function showFacts(guildId, brand) {
    const svc = require('./cardService');
    const D = require('./leagueDigest');
    const X = require('./cardExtras');
    const { rows: slots } = await pool.query(
        `SELECT cdm.match_id, cdm.position, cdm.extras, cd.division FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id
         WHERE cd.guild_id = $1 AND cd.brand = $2 AND cdm.match_id IS NOT NULL ORDER BY cd.division, cdm.position`, [guildId, brand]);
    if (!slots.length) return null;
    const ids = slots.map((s) => s.match_id);
    const lines = await D.matchLines(guildId, { ids, limit: 60 });
    const show = await svc.getShow(guildId, brand).catch(() => null);
    const main = slots.filter((s) => X.read(s.extras).main).map((s) => s.match_id);
    const mainLines = main.length ? await D.matchLines(guildId, { ids: main, limit: 10 }) : [];

    // a few stats to work in: winners' records and current win streaks, title defenses
    const { rows: people } = await pool.query(
        `SELECT DISTINCT c.id, c.name, c.alignment, c.popularity FROM match_participants mp JOIN characters c ON c.id = mp.character_id WHERE mp.match_id = ANY($1::bigint[])`, [ids]);
    const { getStreaks } = require('./streaks');
    const stats = [];
    for (const p of people.slice(0, 16)) {
        const { rows: [r] } = await pool.query(
            `SELECT COUNT(*) FILTER (WHERE mp.is_winner)::int AS w, COUNT(*) FILTER (WHERE mp.is_winner = false)::int AS l
             FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = $1 AND m.result_type = 'decisive'`, [p.id]);
        const s = await getStreaks(p.id).catch(() => null);
        const streak = s && s.current >= 3 ? `, on a ${s.current}-match ${s.direction === 'W' ? 'winning' : 'losing'} streak` : '';
        const star = require('./momentum').starLabel(p.popularity); // 4.5: popular wrestlers are treated as bigger stars
        stats.push(`${p.name}${p.alignment ? ` (${p.alignment}${star ? `, ${star}` : ''})` : star ? ` (${star})` : ''}: ${r.w}-${r.l}${streak}`);
    }
    const { rows: defenses } = await pool.query(
        `SELECT t.name, tr.defenses FROM matches m JOIN titles t ON t.id = m.title_id JOIN title_reigns tr ON tr.id = (m.title_effect->>'reign_id')::bigint
         WHERE m.id = ANY($1::bigint[]) AND m.title_effect->>'type' = 'defense'`, [ids]).catch(() => ({ rows: [] }));

    const story = await require('./storyUtils').recentEvents(guildId, { days: 8, limit: 10 });
    const facts = [
        `Show: ${svc.brandLabel(brand)}${show?.name ? ` "${show.name}"` : ''}${show?.venue ? `, live from ${show.venue}` : ''}`,
        mainLines.length ? `Main event${mainLines.length > 1 ? 's' : ''}:\n${mainLines.join('\n')}` : null,
        `Results:\n${lines.join('\n')}`,
        stats.length ? `Records after tonight (work in one or two):\n${stats.join('\n')}` : null,
        defenses.length ? `Title defenses: ${defenses.map((d) => `${d.name} (defense #${d.defenses})`).join(', ')}` : null,
        story.length ? `Storylines this week (react to these, especially turns):\n${story.map((e) => `- ${String(e.body).replace(/\*\*/g, '')}${e.details ? ` (${e.details})` : ''}`).join('\n')}` : null
    ].filter(Boolean).join('\n\n');
    return { facts, venue: show?.venue || null, ref: `booth:${brand}:${ids.map(String).sort().join(',')}` };
}

/** Makes the commentary draft and returns it (for 🎙 Recap now). */
async function makeDraft(guildId, brand, { createdBy = 'auto' } = {}) {
    const booth = BOOTHS[brand];
    if (!booth) throw new UserError('That brand has no commentary team.');
    const f = await showFacts(guildId, brand);
    if (!f) return null;
    return require('./aiDrafts').createDraft(guildId, { kind: 'commentary', voice: booth.voice, facts: f.facts, ref: f.ref, createdBy, extra: { venue: f.venue, brand } });
}

/** When a show finishes: send the booth's recap to staff to check (once per set of results). */
async function autoDraft(guildId, brand) {
    const booth = BOOTHS[brand];
    if (!booth) return null;
    const f = await showFacts(guildId, brand);
    if (!f) return null;
    return require('./aiDrafts').sendToStaff(guildId, { kind: 'commentary', voice: booth.voice, facts: f.facts, ref: f.ref, extra: { venue: f.venue, brand } });
}

module.exports = { BOOTHS, showFacts, makeDraft, autoDraft };
