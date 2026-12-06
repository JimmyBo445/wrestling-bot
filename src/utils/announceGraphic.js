// 4.6: the #ANDNEW / #ANDSTILL / #1 CONTENDER graphic that goes with the news post.
// Theme follows the show the match was on (RAW red, SmackDown blue, LuchaDerpy purple); on a PLE day it's white & gold.
// Uses the wrestlers' renders and, if staff uploaded one, the real belt picture (🛠 Manage this belt → 🖼 Belt picture, same picture as /title-extras belt-image).
// Never throws: if anything is missing or fails, the post simply goes out without a picture.
const { AttachmentBuilder } = require('discord.js');
const { pool } = require('../db/pool');

/** Which show / event a logged match belongs to → { theme, event }. */
async function showOf(guildId, matchId, titleDivision) {
    let brand = null, showName = null;
    if (matchId) {
        const { rows } = await pool.query(
            `SELECT cd.brand, cs.name FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id
             LEFT JOIN card_shows cs ON cs.guild_id = cd.guild_id AND cs.brand = cd.brand
             WHERE cdm.match_id = $1 AND cd.guild_id = $2 LIMIT 1`, [matchId, guildId]).catch(() => ({ rows: [] }));
        if (rows[0]) { brand = rows[0].brand; showName = rows[0].name; }
    }
    if (!brand && titleDivision === 'luchaderpy') brand = 'luchaderpy';
    // a PLE that's on today (for this brand, or for every brand) → white & gold
    const { rows: ple } = await pool.query(
        `SELECT name FROM ples WHERE guild_id = $1 AND status <> 'cancelled' AND show_date = CURRENT_DATE
           AND (cardinality(brands) = 0 OR $2::text IS NULL OR $2 = ANY(brands)) ORDER BY id DESC LIMIT 1`, [guildId, brand]).catch(() => ({ rows: [] }));
    if (ple[0]) return { theme: 'ple', event: ple[0].name };
    const label = { raw: 'RAW', smackdown: 'SmackDown', luchaderpy: 'LuchaDerpy' };
    return { theme: brand && label[brand] ? brand : 'raw', event: showName || (brand ? label[brand] : null) };
}

/**
 * kind: 'new' | 'still' | 'contender'. characterIds: the winners, in order. names: what to print (team name or "A & B").
 * Returns { file, image } (image = 'attachment://…' for the embed) or null.
 */
async function announceGraphic({ guildId, kind, titleId, titleName, characterIds, names, matchId }) {
    try {
        const ids = (characterIds || []).map(String).slice(0, 3);
        const { rows: cs } = ids.length
            ? await pool.query(`SELECT id, name, image_url FROM characters WHERE id = ANY($1::bigint[])`, [ids]) : { rows: [] };
        const byId = new Map(cs.map((c) => [String(c.id), c]));
        const { rows: [t] } = titleId
            ? await pool.query(`SELECT t.name, t.division, ti.data AS belt FROM titles t LEFT JOIN title_images ti ON ti.title_id = t.id WHERE t.id = $1`, [titleId]).catch(() => ({ rows: [] }))
            : { rows: [] };
        const { theme, event } = await showOf(guildId, matchId, t?.division);
        const { renderAnnounceCard } = require('../cards/announceCard');
        const buf = await renderAnnounceCard({
            kind, theme, event,
            titleName: titleName || t?.name || 'Championship',
            names: names && names.length ? names : ids.map((id) => byId.get(id)?.name || 'TBD'),
            imageUrls: ids.map((id) => byId.get(id)?.image_url || null),
            beltImage: t?.belt || null
        });
        const name = `${kind === 'new' ? 'andnew' : kind === 'still' ? 'andstill' : 'contender'}.png`;
        return { file: new AttachmentBuilder(buf, { name }), image: `attachment://${name}` };
    } catch (err) {
        console.error('Announcement graphic failed:', err.message);
        return null;
    }
}

module.exports = { announceGraphic, showOf };
