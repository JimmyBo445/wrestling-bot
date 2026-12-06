const { pool, withTransaction } = require('../db/pool');
const { MATCH_CONFIG, isTeamMatch, matchLabel, MAX_CARD_MATCHES, CARD_BRANDS, DIVISION_THEME, divisionsForBrand } = require('./constants');
const { UserError } = require('./errors');
const { injuryWarnings } = require('./injuryUtils');
const { requireCharacter, getCharacterById } = require('./characterUtils');
const { requireTitle, getCurrentReign } = require('./titleLogic');
const { findTeamForCharacters, getTeamMembers } = require('./teamUtils');
const { getDisplayNames } = require('./discordHelpers');

const DIVISION_ORDER = Object.keys(DIVISION_THEME); // Men's, Women's, Custom, Custom Women's
const divIndex = (d) => { const i = DIVISION_ORDER.indexOf(d); return i < 0 ? 99 : i; };

const brandLabel = (b) => CARD_BRANDS[b]?.name || b;
const divisionLabel = (d) => DIVISION_THEME[d]?.label || d;
const cardLabel = (draft) => `${brandLabel(draft.brand)} ${divisionLabel(draft.division)}`;
const ids = (arr) => arr.map(String);

// ------------------------------------------------------------------ drafts

async function getDraft(guildId, brand, division, client = pool, lock = false) {
    const { rows } = await client.query(
        `SELECT * FROM card_drafts WHERE guild_id = $1 AND brand = $2 AND division = $3 ${lock ? 'FOR UPDATE' : ''}`,
        [guildId, brand, division]
    );
    return rows[0] || null;
}

async function requireDraft(guildId, brand, division, client = pool, lock = false) {
    const d = await getDraft(guildId, brand, division, client, lock);
    if (!d) throw new UserError(`There are no ${divisionLabel(division)} matches on the ${brandLabel(brand)} card yet. Add one with \`/card add\`, or start with \`/card view\` → 🧰 More tools → ⚡ Auto-build.`);
    return d;
}

// ---- the show (one per brand) ----

async function getShow(guildId, brand, client = pool) {
    const { rows } = await client.query(`SELECT * FROM card_shows WHERE guild_id = $1 AND brand = $2`, [guildId, brand]);
    return rows[0] || null;
}

/** The brand's draft rows (one per division that has a card), in Men's, Women's, Custom, Custom Women's order. */
async function brandDrafts(guildId, brand, client = pool) {
    const { rows } = await client.query(
        `SELECT cd.*, (SELECT COUNT(*)::int FROM card_draft_matches WHERE draft_id = cd.id) AS n
         FROM card_drafts cd WHERE cd.guild_id = $1 AND cd.brand = $2`, [guildId, brand]);
    return rows.sort((a, b) => divIndex(a.division) - divIndex(b.division));
}

/** Drafts that actually have matches. */
async function filledDrafts(guildId, brand, division = null, client = pool) {
    return (await brandDrafts(guildId, brand, client)).filter((d) => d.n > 0 && (!division || d.division === division));
}

/** 3.15: LuchaDerpy matches only go on the LuchaDerpy show, and nothing else does. */
function checkBrandDivision(brand, division) {
    if (!divisionsForBrand(brand).includes(division)) {
        throw new UserError(division === 'luchaderpy'
            ? `🟣 LuchaDerpy matches go on the **LuchaDerpy** card (${CARD_BRANDS.luchaderpy.showName}), not ${brandLabel(brand)}.`
            : `The **LuchaDerpy** card is only for 🟣 LuchaDerpy matches. ${divisionLabel(division)} matches go on RAW or SmackDown.`);
    }
}
const defaultShowName = (brand) => CARD_BRANDS[brand]?.showName || null;

/** Starts a fresh, empty show card for the brand. Replaces whatever was there (all divisions). */
async function startShow(guildId, brand, createdBy, name = null, client = pool) {
    name = name || defaultShowName(brand);
    await client.query(`DELETE FROM card_drafts WHERE guild_id = $1 AND brand = $2`, [guildId, brand]);
    require('./signupBooked').onCardChange(guildId);
    const { rows } = await client.query(
        `INSERT INTO card_shows (guild_id, brand, name, created_by) VALUES ($1, $2, $3, $4)
         ON CONFLICT (guild_id, brand) DO UPDATE SET name = EXCLUDED.name, created_by = EXCLUDED.created_by, show_date = NULL, reminded_on = NULL, updated_at = now()
         RETURNING *`, [guildId, brand, name, createdBy]);
    return rows[0];
}

/** Gets (or quietly creates) the draft for one division of the show. */
async function ensureDraft(guildId, brand, division, createdBy, client = pool) {
    const show = await getShow(guildId, brand, client);
    checkBrandDivision(brand, division);
    if (!show) await client.query(`INSERT INTO card_shows (guild_id, brand, name, created_by) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [guildId, brand, defaultShowName(brand), createdBy]);
    const { rows } = await client.query(
        `INSERT INTO card_drafts (guild_id, brand, division, name, created_by) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (guild_id, brand, division) DO UPDATE SET updated_at = now()
         RETURNING *`, [guildId, brand, division, show?.name || defaultShowName(brand), createdBy]);
    return rows[0];
}

/** Sets the show name everywhere it is shown (the show row and every division draft). */
async function setShowName(guildId, brand, name, client = pool) {
    await client.query(`UPDATE card_shows SET name = $3, updated_at = now() WHERE guild_id = $1 AND brand = $2`, [guildId, brand, name]);
    await client.query(`UPDATE card_drafts SET name = $3 WHERE guild_id = $1 AND brand = $2`, [guildId, brand, name]);
}

/** Starts an empty draft (kept for tests and older callers): clears that division's matches. */
async function startDraft(guildId, brand, division, createdBy, name = null, client = pool) {
    const d = await ensureDraft(guildId, brand, division, createdBy, client);
    await client.query(`DELETE FROM card_draft_matches WHERE draft_id = $1`, [d.id]);
    require('./signupBooked').onCardChange(guildId);
    await client.query(`UPDATE card_drafts SET name = COALESCE($2, name), recap_posted = false WHERE id = $1`, [d.id, name]);
    if (name) await setShowName(guildId, brand, name, client);
    return { ...d, name: name || d.name };
}

async function getDraftMatches(draftId, client = pool) {
    const { rows } = await client.query(`SELECT * FROM card_draft_matches WHERE draft_id = $1 ORDER BY position`, [draftId]);
    return rows.map((r) => ({ ...r, character_ids: ids(r.character_ids) }));
}

/** Rewrites the whole running order (used by add, remove, move and auto). */
async function saveMatches(client, draftId, list) {
    await client.query(`DELETE FROM card_draft_matches WHERE draft_id = $1`, [draftId]);
    for (let i = 0; i < list.length; i++) {
        const m = list[i];
        await client.query(
            `INSERT INTO card_draft_matches (draft_id, position, match_type, character_ids, title_id, stipulation, match_id, contender_title_id, extras)
             VALUES ($1, $2, $3, $4::bigint[], $5, $6, $7, $8, $9)`,
            [draftId, i + 1, m.match_type, m.character_ids, m.title_id || null, m.stipulation || null, m.match_id || null, m.contender_title_id || null,
                // 4.4: main event / open challenge / eliminator / guest role; an eliminator needs a #1 contender title
                (() => { const x = require('./cardExtras').clean(m.extras); if (x && !m.contender_title_id) delete x.elim; return x && Object.keys(x).length ? JSON.stringify(x) : null; })()]
        );
    }
    await client.query(`UPDATE card_drafts SET updated_at = now() WHERE id = $1`, [draftId]);
    await require('./signupBooked').onDraftChange(draftId, client); // mark signed-up wrestlers as booked
}

// ------------------------------------------------------------------ linking logged matches to card slots

/**
 * When a match is logged, finds the card slot that planned it (same match type and the same wrestlers,
 * with the same sides for tag matches) and marks that slot as done. Returns { brand, division, name, position } or null.
 * Never throws: a card is a nice-to-have, logging the match matters more.
 */
/** 3.20: the unlogged card match with exactly these wrestlers (same sides for tag matches), or null. */
async function findCardSlot(guildId, matchType, characterIds) {
    const config = MATCH_CONFIG[matchType];
    if (!config) return null;
    const idList = ids(characterIds);
    const { rows } = await pool.query(
        `SELECT cdm.id, cdm.character_ids, cdm.position, cdm.stipulation, cdm.contender_title_id, cdm.title_id, cd.brand, cd.division, cd.name
         FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id
         WHERE cd.guild_id = $1 AND cdm.match_type = $2 AND cdm.match_id IS NULL
           AND cdm.character_ids <@ $3::bigint[] AND cdm.character_ids @> $3::bigint[]
         ORDER BY cd.updated_at DESC, cdm.id`, [guildId, matchType, idList]);
    const half = idList.length / 2;
    const eq = (set, arr) => arr.length === set.size && arr.every((v) => set.has(v));
    return rows.find((r) => {
        if (config.winnerMode !== 'team') return true;
        const a = new Set(idList.slice(0, half)), b = new Set(idList.slice(half));
        const x = ids(r.character_ids).slice(0, half), y = ids(r.character_ids).slice(half);
        return (eq(a, x) && eq(b, y)) || (eq(a, y) && eq(b, x));
    }) || null;
}

async function linkMatchToCard(guildId, matchId, matchType, characterIds) {
    try {
        const config = MATCH_CONFIG[matchType];
        const idList = ids(characterIds);
        const { rows } = await pool.query(
            `SELECT cdm.id, cdm.character_ids, cdm.position, cdm.stipulation, cd.brand, cd.division, cd.name
             FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id
             WHERE cd.guild_id = $1 AND cdm.match_type = $2 AND cdm.match_id IS NULL
               AND cdm.character_ids <@ $3::bigint[] AND cdm.character_ids @> $3::bigint[]
             ORDER BY cd.updated_at DESC, cdm.id`,
            [guildId, matchType, idList]
        );
        const sameSides = (slotIds) => {
            if (config.winnerMode !== 'team') return true;
            const half = idList.length / 2;
            const a = new Set(idList.slice(0, half)), b = new Set(idList.slice(half));
            const x = ids(slotIds).slice(0, half), y = ids(slotIds).slice(half);
            const eq = (set, arr) => arr.length === set.size && arr.every((v) => set.has(v));
            return (eq(a, x) && eq(b, y)) || (eq(a, y) && eq(b, x));
        };
        const hit = rows.find((r) => sameSides(r.character_ids));
        if (!hit) return null;
        await pool.query(`UPDATE card_draft_matches SET match_id = $1 WHERE id = $2`, [matchId, hit.id]);
        // the stipulation planned on the card carries over to the logged match (unless one was typed in)
        if (hit.stipulation) await pool.query(`UPDATE matches SET stipulation = COALESCE(stipulation, $2) WHERE id = $1`, [matchId, hit.stipulation]);
        return { brand: hit.brand, division: hit.division, name: hit.name, position: hit.position };
    } catch (err) {
        console.error('Could not link match to a card:', err.message);
        return null;
    }
}

// ------------------------------------------------------------------ manual booking

/** Shared checks for a match's wrestlers and title. Returns { chars, title, warnings, division }. */
async function checkMatch(guildId, matchType, characterIds, titleId) {
    const config = MATCH_CONFIG[matchType];
    if (!config) throw new UserError('Unknown match type.');
    const need = config.slots.length;
    if (characterIds.length !== need) {
        const hint = isTeamMatch(matchType)
            ? ` List Team 1 first (wrestler 1-${need / 2}), then Team 2 (wrestler ${need / 2 + 1}-${need}).`
            : '';
        throw new UserError(`A **${config.label}** needs exactly **${need}** wrestlers, but you picked ${characterIds.length}.${hint}`);
    }
    if (new Set(ids(characterIds)).size !== need) throw new UserError('The same wrestler can\'t be in a match twice.');

    const chars = [];
    for (const v of characterIds) chars.push(await requireCharacter(guildId, v, { statuses: ['approved'], claimed: true }));
    const division = chars[0].division;
    const wrong = chars.filter((c) => c.division !== division);
    if (wrong.length) {
        throw new UserError(`A match can't mix divisions: **${chars[0].name}** is ${divisionLabel(division)}, but ${wrong.map((c) => `**${c.name}** (${divisionLabel(c.division)})`).join(', ')} ${wrong.length > 1 ? 'are' : 'is'} not. Pick wrestlers from the same division.`);
    }

    const warnings = [...await injuryWarnings(chars)];
    let title = null;
    if (titleId) {
        title = await requireTitle(guildId, titleId);
        if (title.division !== division) throw new UserError(`The **${title.name}** is a ${divisionLabel(title.division)} title, so it can't go in a ${divisionLabel(division)} match.`);
        if (title.is_tag_title && !isTeamMatch(matchType)) throw new UserError(`The **${title.name}** is a tag title. Use a tag match type (2v2, 3v3, 6-man or 8-man).`);
        if (!title.is_tag_title && isTeamMatch(matchType)) throw new UserError(`The **${title.name}** is a singles title, so it needs a singles, triple threat, fatal 4-way or 5-way match.`);
        const reign = await getCurrentReign(title.id);
        if (reign) {
            if (title.is_tag_title) {
                const half = need / 2;
                const t1 = await findTeamForCharacters(guildId, chars.slice(0, half).map((c) => c.id));
                const t2 = await findTeamForCharacters(guildId, chars.slice(half).map((c) => c.id));
                if (![t1, t2].some((t) => t && String(t.id) === String(reign.team_id))) {
                    warnings.push(`The champions (**${reign.team_name || 'the current team'}**) aren't in this match, so it can't be logged as a title match until they are.`);
                }
            } else if (!chars.some((c) => String(c.id) === String(reign.character_id))) {
                warnings.push(`The champion (**${reign.character_name || 'current champion'}**) isn't in this match, so it can't be logged as a title match until they are.`);
            }
        }
    }
    return { chars, title, warnings, division };
}

/** 3.20: what a staff member asked for, kept for 15 minutes so the ✅ Book anyway button can redo it. */
const twiceAsks = new Map();
function rememberTwice(sub, values) {
    const now = Date.now();
    for (const [k, v] of twiceAsks) if (now - v.at > 15 * 60 * 1000) twiceAsks.delete(k);
    const token = Math.random().toString(36).slice(2, 10);
    twiceAsks.set(token, { sub, values, at: now });
    return token;
}
function takeTwice(token) {
    const v = twiceAsks.get(token);
    twiceAsks.delete(token);
    return v && Date.now() - v.at <= 15 * 60 * 1000 ? v : null;
}

/** 3.20: someone is already in another match on this card. Staff can book them anyway (a button asks). */
class DoubleBooked extends UserError {
    constructor(names) {
        super(`${names.map((n) => `**${n}**`).join(', ')} ${names.length > 1 ? 'are' : 'is'} already booked on this card.`);
        this.names = names;
    }
}

/** 3.20: checks a #1 contender belt for a match. Returns the title, or null for none. */
async function checkContender(guildId, division, matchType, contenderTitleId, titleId) {
    if (!contenderTitleId) return null;
    if (titleId) throw new UserError('A match can be a title match or a #1 contender match, not both.');
    const t = await requireTitle(guildId, contenderTitleId);
    if (t.division !== division) throw new UserError(`The **${t.name}** is a ${divisionLabel(t.division)} title, so this ${divisionLabel(division)} match can't decide its #1 contender.`);
    if (t.is_tag_title && !isTeamMatch(matchType)) throw new UserError(`The **${t.name}** is a tag title, so its #1 contender match has to be a tag match.`);
    if (!t.is_tag_title && isTeamMatch(matchType)) throw new UserError(`The **${t.name}** is a singles title, so its #1 contender match can't be a tag match.`);
    return t;
}

function checkStip(stipulation) {
    if (stipulation && stipulation.length > 40) throw new UserError('Keep the stipulation under 40 characters (for example "No DQ" or "Steel Cage").');
}

/**
 * Checks and adds one match to the brand's show card. The division comes from the wrestlers.
 * Returns { number, division, warnings:[string] } where number is the match's number within its division.
 * Only plans a match: nothing is logged and no stats change until the match is logged with /match.
 */
async function addMatchToCard(guildId, brand, { matchType, characterIds, titleId = null, stipulation = null, createdBy = 'system', contenderTitleId = null, allowTwice = false }) {
    checkStip(stipulation);
    const { chars, title, warnings, division } = await checkMatch(guildId, matchType, characterIds, titleId);
    checkBrandDivision(brand, division);
    const cont = await checkContender(guildId, division, matchType, contenderTitleId, titleId);
    return withTransaction(async (client) => {
        const draft = await ensureDraft(guildId, brand, division, createdBy, client);
        await client.query(`SELECT id FROM card_drafts WHERE id = $1 FOR UPDATE`, [draft.id]);
        const matches = await getDraftMatches(draft.id, client);
        if (matches.length >= MAX_CARD_MATCHES) {
            throw new UserError(`The ${divisionLabel(division)} part of the ${brandLabel(brand)} card already has ${MAX_CARD_MATCHES} matches, which is the max. Remove one with the buttons in \`/card view\` first.`);
        }
        const onCard = new Set();
        for (const m of matches) for (const id of m.character_ids) onCard.add(id);
        const dupes = chars.filter((c) => onCard.has(String(c.id)));
        if (dupes.length && !allowTwice) throw new DoubleBooked(dupes.map((c) => c.name));
        if (dupes.length) warnings.push(`${dupes.map((c) => `**${c.name}**`).join(', ')} ${dupes.length > 1 ? 'are' : 'is'} now booked twice on this card.`);
        matches.push({ match_type: matchType, character_ids: ids(chars.map((c) => c.id)), title_id: title?.id || null, stipulation: stipulation?.trim() || null, contender_title_id: cont?.id || null });
        await saveMatches(client, draft.id, matches);
        await client.query(`UPDATE card_drafts SET recap_posted = false WHERE guild_id = $1 AND brand = $2`, [guildId, brand]);
        return { number: matches.length, division, warnings };
    });
}

/**
 * Changes one match in place. Pass only what changes:
 *  swapOut + swapIn   replace one wrestler (by character id) with another
 *  titleId            a title id to set, or null to clear it
 *  stipulation        text to set, or null to clear it
 * Returns { number, division, warnings }.
 */
async function editMatchOnCard(guildId, brand, division, number, { swapOut, swapIn, titleId, stipulation, contenderTitleId, allowTwice = false } = {}) {
    if (stipulation !== undefined) checkStip(stipulation);
    return withTransaction(async (client) => {
        const draft = await requireDraft(guildId, brand, division, client, true);
        const matches = await getDraftMatches(draft.id, client);
        if (number < 1 || number > matches.length) throw new UserError(matches.length ? `Pick a ${divisionLabel(division)} match number from 1 to ${matches.length}.` : `There are no ${divisionLabel(division)} matches on that card yet.`);
        const m = matches[number - 1];
        if (m.match_id) throw new UserError('That match is already logged, so it can\'t be changed on the card.');
        let characterIds = [...m.character_ids];
        if (swapIn !== undefined && swapIn !== null) {
            const inChar = await getCharacterById(swapIn);
            if (!inChar || inChar.guild_id !== guildId) throw new UserError('I could not find that wrestler. Pick one from the dropdown list that appears as you type.');
            if (swapOut === undefined || swapOut === null) throw new UserError('Say which wrestler to replace with `swap_out`.');
            const at = characterIds.indexOf(String(swapOut));
            if (at < 0) throw new UserError('The wrestler to replace isn\'t in that match.');
            characterIds[at] = String(inChar.id);
            const twice = matches.some((x, i) => i !== number - 1 && x.character_ids.includes(String(inChar.id)));
            if (twice && !allowTwice) throw new DoubleBooked([inChar.name]);
        }
        // 3.20: a belt or a #1 contender spot, not both: setting one clears the other
        let newTitleId = titleId === undefined ? m.title_id : titleId;
        let newCont = contenderTitleId === undefined ? m.contender_title_id : contenderTitleId;
        if (titleId) newCont = null;
        if (contenderTitleId) newTitleId = null;
        const { title, warnings } = await checkMatch(guildId, m.match_type, characterIds, newTitleId);
        if (division !== (await getCharacterById(characterIds[0])).division) throw new UserError('That wrestler is in a different division.');
        const cont = await checkContender(guildId, division, m.match_type, newCont, null);
        matches[number - 1] = { ...m, character_ids: ids(characterIds), title_id: title?.id || null, contender_title_id: cont?.id || null, stipulation: stipulation === undefined ? m.stipulation : (stipulation ? stipulation.trim() : null) };
        await saveMatches(client, draft.id, matches);
        return { number, division, warnings };
    });
}

async function removeMatchFromCard(guildId, brand, division, number) {
    return withTransaction(async (client) => {
        const draft = await requireDraft(guildId, brand, division, client, true);
        const matches = await getDraftMatches(draft.id, client);
        if (number < 1 || number > matches.length) throw new UserError(matches.length ? `Pick a ${divisionLabel(division)} match number from 1 to ${matches.length}.` : 'That card has no matches yet.');
        matches.splice(number - 1, 1);
        await saveMatches(client, draft.id, matches);
        return matches.length;
    });
}

async function moveMatchOnCard(guildId, brand, division, from, to) {
    return withTransaction(async (client) => {
        const draft = await requireDraft(guildId, brand, division, client, true);
        const matches = await getDraftMatches(draft.id, client);
        if (!matches.length) throw new UserError('That card has no matches yet.');
        if (from < 1 || from > matches.length || to < 1 || to > matches.length) throw new UserError(`${divisionLabel(division)} match numbers go from 1 to ${matches.length}.`);
        const [m] = matches.splice(from - 1, 1);
        matches.splice(to - 1, 0, m);
        await saveMatches(client, draft.id, matches);
        return matches.length;
    });
}

/** Deletes one division's part of the card, or the whole show card when no division is given. */
async function clearCard(guildId, brand, division = null) {
    require('./signupBooked').onCardChange(guildId);
    if (division) {
        const { rowCount } = await pool.query(`DELETE FROM card_drafts WHERE guild_id = $1 AND brand = $2 AND division = $3`, [guildId, brand, division]);
        if (!rowCount) throw new UserError(`There are no ${divisionLabel(division)} matches on the ${brandLabel(brand)} card.`);
        return;
    }
    const { rowCount } = await pool.query(`DELETE FROM card_drafts WHERE guild_id = $1 AND brand = $2`, [guildId, brand]);
    const shows = await pool.query(`DELETE FROM card_shows WHERE guild_id = $1 AND brand = $2`, [guildId, brand]);
    if (!rowCount && !shows.rowCount) throw new UserError(`There's no ${brandLabel(brand)} card to clear.`);
}

// ------------------------------------------------------------------ rendering data

/** Loads a card and everything needed to draw it. */
async function buildShowData(guild, draft) {
    const matches = await getDraftMatches(draft.id);
    const allIds = [...new Set(matches.flatMap((m) => m.character_ids))];
    const { rows: chars } = allIds.length
        ? await pool.query(`SELECT c.id, c.name, c.division, c.image_url, u.discord_id FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ANY($1::bigint[])`, [allIds])
        : { rows: [] };
    const owners = await getDisplayNames(guild, chars.map((c) => c.discord_id), 2500);
    const byId = new Map(chars.map((c) => [String(c.id), c]));
    const titleIds = [...new Set(matches.flatMap((m) => [m.title_id, m.contender_title_id]).filter(Boolean))];
    const { rows: titles } = titleIds.length ? await pool.query(`SELECT id, name FROM titles WHERE id = ANY($1::bigint[])`, [titleIds]) : { rows: [] };
    const titleName = new Map(titles.map((t) => [String(t.id), t.name]));
    // 4.7.1: the belt pictures uploaded for titles (🛠 Manage this belt → 🖼 Belt picture / /title-extras belt-image)
    const beltIds = [...new Set(matches.map((m) => m.title_id).filter(Boolean))];
    const { rows: beltRows } = beltIds.length ? await pool.query(`SELECT title_id, data FROM title_images WHERE title_id = ANY($1::bigint[])`, [beltIds]).catch(() => ({ rows: [] })) : { rows: [] };
    const beltPic = new Map(beltRows.map((r) => [String(r.title_id), r.data]));

    const member = (id) => {
        const c = byId.get(String(id));
        return c ? { id: String(c.id), name: c.name, division: c.division, imageUrl: c.image_url, owner: owners.get(c.discord_id) || null } : { name: 'TBD', division: draft.division, imageUrl: null };
    };

    const out = [];
    for (const m of matches) {
        const config = MATCH_CONFIG[m.match_type];
        const base = {
            number: m.position, matchId: m.match_id || null, label: config?.label || m.match_type,
            // 3.20: a #1 contender match says so where the stipulation goes
            // 4.4: plus main event, eliminator, open challenge and special guest roles (same place, so the card looks the same)
            stipulation: require('./cardExtras').line(m, titleName.get(String(m.contender_title_id)), { short: true }),
            title: m.title_id ? titleName.get(String(m.title_id)) || null : null,
            titleImage: m.title_id ? beltPic.get(String(m.title_id)) || null : null
        };
        if (!config) continue;
        if (config.winnerMode === 'team') {
            const half = m.character_ids.length / 2;
            const sides = [];
            for (const part of [m.character_ids.slice(0, half), m.character_ids.slice(half)]) {
                const team = part.every((id) => byId.has(String(id))) ? await findTeamForCharacters(draft.guild_id, part) : null;
                sides.push({ teamName: team?.name || null, members: part.map(member) });
            }
            out.push({ ...base, mode: 'sides', sides });
        } else if (m.character_ids.length === 2) {
            out.push({ ...base, mode: 'sides', sides: m.character_ids.map((id) => ({ teamName: null, members: [member(id)] })) });
        } else {
            out.push({ ...base, mode: 'ffa', entrants: m.character_ids.map(member) });
        }
    }
    return { serverName: guild?.name || null, brand: draft.brand, division: draft.division, name: draft.name, matches: out };
}

/** Like buildShowData, but each match that has been logged also carries its result (for the recap graphic). */
async function buildRecapData(guild, draft) {
    const data = await buildShowData(guild, draft);
    const mids = data.matches.map((m) => m.matchId).filter(Boolean);
    const { rows } = mids.length ? await pool.query(
        `SELECT m.id, m.result_type, m.title_effect, t.is_tag_title, mp.character_id, mp.is_winner
         FROM matches m JOIN match_participants mp ON mp.match_id = m.id LEFT JOIN titles t ON t.id = m.title_id
         WHERE m.id = ANY($1::bigint[])`, [mids]) : { rows: [] };
    const byMatch = new Map();
    for (const r of rows) {
        const e = byMatch.get(String(r.id)) || { type: r.result_type, effect: r.title_effect, tag: r.is_tag_title, winners: new Set() };
        if (r.is_winner) e.winners.add(String(r.character_id));
        byMatch.set(String(r.id), e);
    }
    for (const m of data.matches) {
        const r = m.matchId ? byMatch.get(String(m.matchId)) : null;
        if (!r) { m.result = { status: 'pending', outcome: null }; continue; }
        const mark = (mem) => { mem.winner = r.type === 'decisive' && r.winners.has(String(mem.id)); };
        if (m.mode === 'ffa') m.entrants.forEach(mark);
        else { m.sides.forEach((s) => { s.members.forEach(mark); s.winner = s.members.some((x) => x.winner); }); }
        let outcome = null;
        if (r.type !== 'decisive') outcome = null;
        else if (r.effect?.kind === 'title') {
            if (r.effect.type === 'defense') outcome = 'RETAINS';
            else if (['new_reign', 'title_change'].includes(r.effect.type)) outcome = r.tag ? 'NEW CHAMPIONS' : 'NEW CHAMPION';
        } else if (r.effect?.kind === 'contender') outcome = 'NEW #1 CONTENDER';
        m.result = { status: r.type, outcome };
    }
    data.recap = true;
    return data;
}

/**
 * Who a tale of the tape can compare for one card slot: two wrestlers (singles) or two registered teams (tag).
 * Returns { left, right, label, title, division } or null when the match can't be shown as a head-to-head.
 */
async function tapeTargetsForSlot(guildId, slot) {
    const config = MATCH_CONFIG[slot.match_type];
    if (!config) return null;
    let left, right;
    if (config.winnerMode === 'team') {
        const half = slot.character_ids.length / 2;
        const a = await findTeamForCharacters(guildId, slot.character_ids.slice(0, half));
        const b = await findTeamForCharacters(guildId, slot.character_ids.slice(half));
        if (!a || !b) return null;
        left = { type: 'team', team: a }; right = { type: 'team', team: b };
    } else if (slot.character_ids.length === 2) {
        const [a, b] = [await getCharacterById(slot.character_ids[0]), await getCharacterById(slot.character_ids[1])];
        if (!a || !b) return null;
        left = { type: 'character', character: a }; right = { type: 'character', character: b };
    } else return null;
    let title = null;
    if (slot.title_id) {
        const { rows } = await pool.query(`SELECT name FROM titles WHERE id = $1`, [slot.title_id]);
        title = rows[0]?.name || null;
    }
    return { left, right, label: config.label, title, division: (left.character || left.team).division };
}

/** Plain-text running order for replies. */
async function describeCard(draft) {
    const matches = await getDraftMatches(draft.id);
    if (!matches.length) return '_No matches yet._';
    const allIds = [...new Set(matches.flatMap((m) => m.character_ids))];
    const { rows: chars } = await pool.query(`SELECT id, name FROM characters WHERE id = ANY($1::bigint[])`, [allIds]);
    const nm = new Map(chars.map((c) => [String(c.id), c.name]));
    const titleIds = [...new Set(matches.flatMap((m) => [m.title_id, m.contender_title_id]).filter(Boolean))];
    const { rows: titles } = titleIds.length ? await pool.query(`SELECT id, name FROM titles WHERE id = ANY($1::bigint[])`, [titleIds]) : { rows: [] };
    const tn = new Map(titles.map((t) => [String(t.id), t.name]));
    const n = (id) => nm.get(String(id)) || 'TBD';
    return matches.map((m) => {
        const config = MATCH_CONFIG[m.match_type];
        let who;
        if (config?.winnerMode === 'team') {
            const half = m.character_ids.length / 2;
            who = `${m.character_ids.slice(0, half).map(n).join(' & ')} vs ${m.character_ids.slice(half).map(n).join(' & ')}`;
        } else if (m.character_ids.length === 2) who = `${n(m.character_ids[0])} vs ${n(m.character_ids[1])}`;
        else who = m.character_ids.map(n).join(', ');
        return `**${m.position}.**${m.match_id ? ' ✅' : ''} ${matchLabel(m.match_type)}: ${who}${m.title_id ? ` 🏆 ${tn.get(String(m.title_id)) || 'title'}` : ''}${m.contender_title_id ? ` 🎯 ${require('./cardExtras').read(m.extras).elim ? `${tn.get(String(m.contender_title_id)) || 'Championship'} Eliminator` : `#1 Contender: ${tn.get(String(m.contender_title_id)) || 'title'}`}` : ''}${m.stipulation ? ` _(${m.stipulation})_` : ''}${require('./cardExtras').tags(m)}`;
    }).join('\n');
}

// ------------------------------------------------------------------ auto generator

const RECENT_DAYS = 30;
const RIVALRY_DAYS = 90;
const NO_REMATCH_DAYS = 21; // 3.19: with rematches off, nobody faces someone they met in the last 21 days
/** 3.19: the saved Auto-build switches. */
async function autoSettings(guildId) {
    const { rows } = await pool.query(`SELECT autobuild_rematches, autobuild_match_types, autobuild_records FROM guilds WHERE guild_id = $1`, [guildId]);
    const g = rows[0] || {};
    return { rematches: g.autobuild_rematches ?? true, matchTypes: g.autobuild_match_types ?? false, records: g.autobuild_records ?? true };
}

/**
 * Plans a card from what has happened lately:
 *  1. title matches for current champions vs their #1 contender; a belt with no #1 contender gets a
 *     #1 contender match between the best free wrestlers or teams instead (3.20)
 *  2. rematches of recent decisive matches (a repeat that has happened 2+ times is tagged "Rivalry")
 *  3. fresh matchups for wrestlers who are not booked yet (least-faced opponents, different players first)
 * Returns matches in running order: fresh first, then rematches, then title matches last.
 */
async function planCard(guildId, division, count, { signupIds = null, priority = null, rematches: allowRematches = true, matchTypes = false, records = false } = {}) {
    let { rows: pool_ } = await pool.query(
        `SELECT c.id, c.name, c.owner_id, uo.discord_id FROM characters c JOIN users uo ON uo.id = c.owner_id WHERE c.guild_id = $1 AND c.division = $2 AND c.status = 'approved' AND NOT uo.is_placeholder
           AND NOT EXISTS (SELECT 1 FROM injuries i WHERE i.character_id = c.id AND i.cleared_at IS NULL AND i.returns_at >= CURRENT_DATE)`,
        [guildId, division]
    );
    if (pool_.length < 2) throw new UserError(`There aren't enough approved ${divisionLabel(division)} wrestlers to build a card (need at least 2).`);
    // a signup is guiding booking: only wrestlers who signed up (and are healthy) can be booked
    let signupMode = null;
    if (signupIds) {
        const signed = pool_.filter((c) => signupIds.has(String(c.id)));
        if (signed.length < 2) {
            throw new UserError(`Only ${signed.length} healthy ${divisionLabel(division)} wrestler${signed.length === 1 ? '' : 's'} signed up for the current signup, so I can't book a match. Sign more up with \`/booking signups\` → ➕ / ➖ buttons, or answer **no** to "Book from the current signup?" in ⚡ Auto-build to book from everyone.`);
        }
        pool_ = signed; signupMode = 'used';
    }
    const chars = new Map(pool_.map((c) => [String(c.id), c]));
    const used = new Set();
    const free = (id) => chars.has(String(id)) && !used.has(String(id));
    const take = (list) => list.forEach((i) => used.add(String(i)));

    // recent form: wins in the last RECENT_DAYS, and last time each wrestler appeared
    const { rows: act } = await pool.query(
        `SELECT mp.character_id, COUNT(*) FILTER (WHERE mp.is_winner AND m.result_type = 'decisive' AND m.created_at > now() - ($3 || ' days')::interval)::int AS recent_wins,
                MAX(m.created_at) AS last_seen
         FROM match_participants mp JOIN matches m ON m.id = mp.match_id
         JOIN characters c ON c.id = mp.character_id
         WHERE c.guild_id = $1 AND c.division = $2 GROUP BY mp.character_id`,
        [guildId, division, String(RECENT_DAYS)]
    );
    const wins = new Map(act.map((r) => [String(r.character_id), r.recent_wins]));
    const lastSeen = new Map(act.map((r) => [String(r.character_id), new Date(r.last_seen).getTime()]));

    // how often each pair has met (all time)
    const { rows: meet } = await pool.query(
        `SELECT a.character_id AS a, b.character_id AS b, COUNT(DISTINCT a.match_id)::int AS n
         FROM match_participants a JOIN match_participants b ON b.match_id = a.match_id AND a.character_id < b.character_id
         JOIN characters ca ON ca.id = a.character_id
         WHERE ca.guild_id = $1 AND ca.division = $2 GROUP BY a.character_id, b.character_id`,
        [guildId, division]
    );
    const pairKey = (x, y) => (String(x) < String(y) ? `${x}:${y}` : `${y}:${x}`);
    const meetings = new Map(meet.map((r) => [pairKey(r.a, r.b), r.n]));
    const meets = (x, y) => meetings.get(pairKey(x, y)) || 0;

    // 3.19: pairs that met in this division in the last 21 days (any match type) → kept apart when rematches are off
    const { rows: rmeet } = allowRematches ? { rows: [] } : await pool.query(
        `SELECT DISTINCT a.character_id AS a, b.character_id AS b
         FROM match_participants a JOIN match_participants b ON b.match_id = a.match_id AND a.character_id < b.character_id
         JOIN matches m ON m.id = a.match_id JOIN characters ca ON ca.id = a.character_id
         WHERE ca.guild_id = $1 AND ca.division = $2 AND m.created_at > now() - ($3 || ' days')::interval`,
        [guildId, division, String(NO_REMATCH_DAYS)]);
    const metLately = new Set(rmeet.map((r) => pairKey(r.a, r.b)));
    const clash = (x, y) => !allowRematches && metLately.has(pairKey(x, y));

    // 3.19: record score 0..1 = win % with the current player, blended half-and-half with the last 30 days
    const { rows: recs } = await pool.query(
        `SELECT mp.character_id,
                COUNT(*) FILTER (WHERE mp.is_winner)::int AS w, COUNT(*) FILTER (WHERE NOT mp.is_winner)::int AS l,
                COUNT(*) FILTER (WHERE mp.is_winner AND m.created_at > now() - ($3 || ' days')::interval)::int AS rw,
                COUNT(*) FILTER (WHERE NOT mp.is_winner AND m.created_at > now() - ($3 || ' days')::interval)::int AS rl
         FROM match_participants mp JOIN matches m ON m.id = mp.match_id JOIN characters c ON c.id = mp.character_id
         WHERE c.guild_id = $1 AND c.division = $2 AND m.result_type = 'decisive' AND mp.owner_id = c.owner_id GROUP BY mp.character_id`,
        [guildId, division, String(RECENT_DAYS)]);
    const recordScore = new Map(recs.map((r) => {
        const all = r.w + r.l ? r.w / (r.w + r.l) : 0.5;
        const now = r.rw + r.rl ? r.rw / (r.rw + r.rl) : all;
        return [String(r.character_id), (all + now) / 2];
    }));
    const scoreOf = (id) => recordScore.get(String(id)) ?? 0.5;
    const gap = (x, y) => (records ? Math.round(Math.abs(scoreOf(x) - scoreOf(y)) * 10) : 0); // in 10% steps

    const titleMatches = [];
    const rematches = [];
    const multi = []; // 3.19: triple threats, fatal 4-ways, tag teams
    const fresh = [];

    // ---- 1. title matches
    const { rows: titles } = await pool.query(`SELECT * FROM titles WHERE guild_id = $1 AND division = $2 ORDER BY id`, [guildId, division]);
    const { rows: conts } = await pool.query(
        `SELECT title_id, character_id, team_id FROM contenders WHERE guild_id = $1 AND status = 'active'`, [guildId]);
    const contenderOf = new Map(conts.map((c) => [String(c.title_id), c]));
    const titleCap = Math.max(1, Math.floor(count / 2));
    const withContender = [...titles].sort((a, b) => (contenderOf.has(String(b.id)) ? 1 : 0) - (contenderOf.has(String(a.id)) ? 1 : 0));
    const bestFree = (excludeIds, preferNotOwner) => {
        const cands = [...chars.values()].filter((c) => free(c.id) && !excludeIds.includes(String(c.id)));
        cands.sort((x, y) =>
            ((preferNotOwner && String(x.owner_id) === String(preferNotOwner)) ? 1 : 0) - ((preferNotOwner && String(y.owner_id) === String(preferNotOwner)) ? 1 : 0) ||
            (wins.get(String(y.id)) || 0) - (wins.get(String(x.id)) || 0));
        return cands[0] || null;
    };

    for (const title of withContender) {
        if (titleMatches.length >= titleCap || titleMatches.length + 1 > count) break;
        const reign = await getCurrentReign(title.id);
        const cont = contenderOf.get(String(title.id));
        if (title.is_tag_title) {
            if (!reign?.team_id) continue;
            const champs = await getTeamMembers(reign.team_id);
            const size = champs.length;
            if (![2, 3].includes(size) || !champs.every((c) => free(c.id))) continue;
            let challengerIds = null;
            if (cont?.team_id) {
                const mem = await getTeamMembers(cont.team_id);
                if (mem.length === size && mem.every((c) => free(c.id)) && String(cont.team_id) !== String(reign.team_id)) challengerIds = mem.map((c) => String(c.id));
            }
            if (!challengerIds && cont) continue; // there is a #1 contender team, it just isn't free this time
            if (!challengerIds) {
                // 3.20: no #1 contender yet: the two best free teams fight to become #1 contender
                const { rows: teams } = await pool.query(`SELECT id FROM teams WHERE guild_id = $1 AND division = $2 AND status = 'active' AND id <> $3`, [guildId, division, reign.team_id]);
                const ranked = [];
                for (const t of teams) {
                    const mem = await getTeamMembers(t.id);
                    if (mem.length !== size || !mem.every((c) => free(c.id))) continue;
                    ranked.push({ score: mem.reduce((s, c) => s + (wins.get(String(c.id)) || 0), 0), ids: mem.map((c) => String(c.id)) });
                }
                ranked.sort((x, y) => y.score - x.score);
                const [t1, t2] = ranked.filter((t, i, all) => all.findIndex((u) => u.ids.some((id) => t.ids.includes(id))) === i);
                if (t1 && t2) {
                    take(t1.ids); take(t2.ids);
                    titleMatches.push({ match_type: size === 2 ? 'tag2v2' : 'tag3v3', character_ids: [...t1.ids, ...t2.ids], title_id: null, contender_title_id: title.id, stipulation: null });
                }
                continue;
            }
            const mine = champs.map((c) => String(c.id));
            take(mine); take(challengerIds);
            titleMatches.push({ match_type: size === 2 ? 'tag2v2' : 'tag3v3', character_ids: [...mine, ...challengerIds], title_id: title.id, stipulation: null });
        } else if (reign?.character_id && !reign.team_id) {
            const champ = chars.get(String(reign.character_id));
            if (!champ || !free(champ.id)) continue;
            const opp = cont?.character_id && free(cont.character_id) && String(cont.character_id) !== String(champ.id) ? chars.get(String(cont.character_id)) : null;
            if (opp) {
                take([champ.id, opp.id]);
                titleMatches.push({ match_type: 'singles', character_ids: [String(champ.id), String(opp.id)], title_id: title.id, stipulation: null });
                continue;
            }
            if (cont) continue; // there is a #1 contender, they just aren't free this time
            // 3.20: no #1 contender yet: the two best free wrestlers (not the champion, different players) fight to become #1 contender
            const a = bestFree([String(champ.id)], champ.owner_id);
            if (!a || String(a.owner_id) === String(champ.owner_id)) continue;
            const b = [...chars.values()].filter((c) => free(c.id) && ![String(champ.id), String(a.id)].includes(String(c.id)) && String(c.owner_id) !== String(a.owner_id) && String(c.owner_id) !== String(champ.owner_id))
                .sort((x, y) => (wins.get(String(y.id)) || 0) - (wins.get(String(x.id)) || 0))[0];
            if (!b) continue;
            take([a.id, b.id]);
            titleMatches.push({ match_type: 'singles', character_ids: [String(a.id), String(b.id)], title_id: null, contender_title_id: title.id, stipulation: null });
        }
        // vacant titles are skipped on purpose: an admin leaves them vacant deliberately
    }

    // ---- 2. rematches of recent matches
    const remaining = () => count - titleMatches.length - rematches.length - fresh.length - multi.length;
    const rematchCap = allowRematches ? Math.max(1, Math.ceil((count - titleMatches.length) * 0.4)) : 0;
    const { rows: recent } = await pool.query(
        `SELECT m.id, m.match_type, m.created_at,
                json_agg(json_build_object('c', mp.character_id, 't', mp.team_number, 'w', mp.is_winner) ORDER BY mp.team_number NULLS FIRST, mp.id) AS parts
         FROM matches m JOIN match_participants mp ON mp.match_id = m.id
         WHERE m.guild_id = $1 AND m.result_type = 'decisive' AND m.title_id IS NULL AND m.contender_title_id IS NULL
           AND m.created_at > now() - ($3 || ' days')::interval
           AND NOT EXISTS (SELECT 1 FROM match_participants x JOIN characters cx ON cx.id = x.character_id WHERE x.match_id = m.id AND cx.division <> $2)
         GROUP BY m.id ORDER BY m.created_at DESC LIMIT 60`,
        [guildId, division, String(RECENT_DAYS)]
    );
    const rivalryCount = new Map();
    if (recent.length) {
        const { rows: rv } = await pool.query(
            `SELECT a.character_id AS a, b.character_id AS b, COUNT(DISTINCT a.match_id)::int AS n
             FROM match_participants a JOIN match_participants b ON b.match_id = a.match_id AND a.character_id < b.character_id
             JOIN matches m ON m.id = a.match_id JOIN characters ca ON ca.id = a.character_id
             WHERE ca.guild_id = $1 AND ca.division = $2 AND m.created_at > now() - ($3 || ' days')::interval AND m.match_type = 'singles'
             GROUP BY a.character_id, b.character_id`,
            [guildId, division, String(RIVALRY_DAYS)]);
        for (const r of rv) rivalryCount.set(pairKey(r.a, r.b), r.n);
    }
    for (const m of recent) {
        if (rematches.length >= rematchCap || remaining() <= 0) break;
        const parts = m.parts.map((p) => ({ c: String(p.c), t: p.t, w: p.w }));
        if (!parts.every((p) => free(p.c))) continue;
        let order = parts.map((p) => p.c);
        if (m.match_type === 'singles') {
            const loser = parts.find((p) => !p.w), winner = parts.find((p) => p.w);
            if (!loser || !winner) continue;
            order = [loser.c, winner.c];
        }
        const config = MATCH_CONFIG[m.match_type];
        if (!config || order.length !== config.slots.length) continue;
        take(order);
        const times = m.match_type === 'singles' ? rivalryCount.get(pairKey(order[0], order[1])) || 1 : 1;
        rematches.push({ match_type: m.match_type, character_ids: order, title_id: null, stipulation: times >= 2 ? 'Rivalry' : 'Rematch' });
    }

    const order = [...chars.values()].filter((c) => free(c.id))
        .sort((x, y) => ((priority?.get(String(y.id)) || 0) - (priority?.get(String(x.id)) || 0)) || (lastSeen.get(String(x.id)) || 0) - (lastSeen.get(String(y.id)) || 0) || Math.random() - 0.5);
    const sameOwner = (x, y) => String(x.owner_id) === String(y.owner_id);

    // ---- 2b. (3.19) other match types: up to a third of the card, rotating tag teams, triple threats, fatal 4-ways
    if (matchTypes) {
        const cap = Math.floor(count / 3);
        const { rows: tms } = await pool.query(
            `SELECT t.id, t.name, array_agg(tm.character_id::text ORDER BY tm.character_id) AS members
             FROM teams t JOIN team_members tm ON tm.team_id = t.id AND tm.left_at IS NULL
             WHERE t.guild_id = $1 AND t.division = $2 AND t.status = 'active' GROUP BY t.id`, [guildId, division]);
        const teamScore = (t) => t.members.reduce((x, id) => x + scoreOf(id), 0) / t.members.length;
        const tryTag = () => {
            const ready = tms.filter((t) => [2, 3].includes(t.members.length) && t.members.every((id) => free(id)));
            let best = null;
            for (let i = 0; i < ready.length; i++) for (let j = i + 1; j < ready.length; j++) {
                const [x, y] = [ready[i], ready[j]];
                if (x.members.length !== y.members.length || x.members.some((id) => y.members.includes(id))) continue;
                if (x.members.some((a) => y.members.some((b) => clash(a, b)))) continue;
                const d = records ? Math.abs(teamScore(x) - teamScore(y)) : Math.random();
                if (!best || d < best.d) best = { d, x, y };
            }
            if (!best) return null;
            return { match_type: best.x.members.length === 2 ? 'tag2v2' : 'tag3v3', character_ids: [...best.x.members, ...best.y.members], title_id: null, stipulation: null };
        };
        const tryGroup = (size, type) => {
            for (const seed of order.filter((c) => free(c.id))) {
                const group = [seed];
                const cands = order.filter((c) => free(c.id) && String(c.id) !== String(seed.id))
                    .sort((x, y) => gap(seed.id, x.id) - gap(seed.id, y.id) || meets(seed.id, x.id) - meets(seed.id, y.id));
                for (const c of cands) {
                    if (group.length === size) break;
                    if (group.some((g) => sameOwner(g, c) || clash(g.id, c.id))) continue;
                    group.push(c);
                }
                if (group.length === size) return { match_type: type, character_ids: group.map((g) => String(g.id)), title_id: null, stipulation: null };
            }
            return null;
        };
        const kinds = ['tag', 'triple_threat', 'fatal4way'];
        let k = Math.floor(Math.random() * kinds.length), misses = 0;
        while (multi.length < cap && remaining() > 0 && misses < kinds.length) {
            const kind = kinds[k++ % kinds.length];
            const m = kind === 'tag' ? tryTag() : tryGroup(kind === 'triple_threat' ? 3 : 4, kind);
            if (!m) { misses++; continue; }
            misses = 0;
            take(m.character_ids);
            multi.push(m);
        }
    }

    // ---- 3. fresh matchups for everyone still free
    const skipped = new Set();
    while (remaining() > 0) {
        const a = order.find((c) => free(c.id) && !skipped.has(String(c.id)));
        if (!a) break;
        const opps = order.filter((c) => free(c.id) && String(c.id) !== String(a.id) && !clash(a.id, c.id));
        if (!opps.length) { skipped.add(String(a.id)); continue; } // 3.19: everyone left already faced them lately
        opps.sort((x, y) =>
            (sameOwner(x, a) ? 1 : 0) - (sameOwner(y, a) ? 1 : 0) ||
            gap(a.id, x.id) - gap(a.id, y.id) ||
            meets(a.id, x.id) - meets(a.id, y.id) ||
            (lastSeen.get(String(x.id)) || 0) - (lastSeen.get(String(y.id)) || 0));
        const b = opps[0];
        take([a.id, b.id]);
        fresh.push({ match_type: 'singles', character_ids: [String(a.id), String(b.id)], title_id: null, stipulation: null });
    }

    // ---- 4. top up with more rematches if there were not enough fresh faces (not when rematches are off)
    for (const m of allowRematches ? recent : []) {
        if (remaining() <= 0) break;
        const parts = m.parts.map((p) => ({ c: String(p.c), w: p.w }));
        if (!parts.every((p) => free(p.c))) continue;
        let o = parts.map((p) => p.c);
        if (m.match_type === 'singles') { const l = parts.find((p) => !p.w), w = parts.find((p) => p.w); if (!l || !w) continue; o = [l.c, w.c]; }
        const config = MATCH_CONFIG[m.match_type];
        if (!config || o.length !== config.slots.length) continue;
        take(o);
        rematches.push({ match_type: m.match_type, character_ids: o, title_id: null, stipulation: 'Rematch' });
    }

    // main event last: title matches in reverse catalogue order (top title closes the show)
    const result = [...fresh, ...multi, ...rematches, ...titleMatches.reverse()].slice(0, count);
    // 3.19.2: who could have been booked but wasn't, and why
    const booked = new Set(result.flatMap((m) => m.character_ids.map(String)));
    result.leftOff = [...chars.values()].filter((c) => !booked.has(String(c.id)))
        .map((c) => ({ id: String(c.id), name: c.name, discordId: c.discord_id, reason: skipped.has(String(c.id)) ? 'faced' : 'room' }));
    if (signupIds) {
        const { rows: hurt } = await pool.query(
            `SELECT c.id, c.name, u.discord_id FROM characters c JOIN users u ON u.id = c.owner_id
             WHERE c.guild_id = $1 AND c.division = $2 AND c.id = ANY($3::bigint[])
               AND EXISTS (SELECT 1 FROM injuries i WHERE i.character_id = c.id AND i.cleared_at IS NULL AND i.returns_at >= CURRENT_DATE)`,
            [guildId, division, [...signupIds]]);
        for (const h of hurt) result.leftOff.push({ id: String(h.id), name: h.name, discordId: h.discord_id, reason: 'injured' });
    }
    result.signupMode = signupMode;
    result.signedCount = signupMode === 'used' ? chars.size : 0;
    return result;
}

/**
 * Books every division at once for the brand's show card, replacing what was there.
 * Divisions that can't be booked (fewer than 2 wrestlers, or too few signed up) are skipped and reported.
 * Returns { drafts, results:[{division, planned, wanted}], skipped:[{division, reason}], signupMode, signedCount }.
 */
async function autoShow(guildId, brand, createdBy, perDivision, name = null, { signupIds = null, priority = null, rematches = true, matchTypes = false, records = false } = {}) {
    const { rows: counts } = await pool.query(
        `SELECT c.division, COUNT(*)::int AS n FROM characters c JOIN users u ON u.id = c.owner_id
         WHERE c.guild_id = $1 AND c.status = 'approved' AND NOT u.is_placeholder GROUP BY c.division`, [guildId]);
    const have = new Map(counts.map((r) => [r.division, r.n]));
    const plans = [], skipped = [];
    let signedCount = 0, signupMode = null;
    for (const division of DIVISION_ORDER.filter((d) => divisionsForBrand(brand).includes(d))) { // 3.15
        if ((have.get(division) || 0) < 2) continue; // nothing to book here, and nothing worth reporting
        try {
            const plan = await planCard(guildId, division, perDivision, { signupIds, priority, rematches, matchTypes, records });
            if (plan.length) plans.push({ division, plan });
            if (plan.signupMode) { signupMode = 'used'; signedCount += plan.signedCount; }
        } catch (err) {
            if (!(err instanceof UserError)) throw err;
            skipped.push({ division, reason: err.message });
        }
    }
    if (!plans.length) {
        throw new UserError(skipped.length ? skipped.map((s) => `**${divisionLabel(s.division)}:** ${s.reason}`).join('\n') : 'I couldn\'t find enough free wrestlers to book any matches.');
    }
    return withTransaction(async (client) => {
        await startShow(guildId, brand, createdBy, name, client);
        const drafts = [];
        for (const { division, plan } of plans) {
            const d = await ensureDraft(guildId, brand, division, createdBy, client);
            await saveMatches(client, d.id, plan);
            drafts.push(d);
        }
        return { drafts, results: plans.map((p) => ({ division: p.division, planned: p.plan.length, wanted: perDivision, leftOff: p.plan.leftOff || [] })), skipped, signupMode, signedCount };
    });
}

/** Plain-text running order of the whole show, grouped by division. */
async function describeShow(guildId, brand) {
    const drafts = await filledDrafts(guildId, brand);
    if (!drafts.length) return '_No matches yet._';
    const parts = [];
    for (const d of drafts) parts.push(`**${divisionLabel(d.division)}**\n${await describeCard(d)}`);
    return parts.join('\n\n');
}

/**
 * The "who is in which match" message that goes under a division's picture.
 * Returns { text, userIds } (text may be several messages long: split with chunkLines).
 */
async function pingLines(draft) {
    const slots = await getDraftMatches(draft.id);
    const allIds = [...new Set(slots.flatMap((m) => m.character_ids))];
    const { rows: chars } = allIds.length
        ? await pool.query(`SELECT c.id, c.name, u.discord_id, u.is_placeholder FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = ANY($1::bigint[])`, [allIds])
        : { rows: [] };
    const byId = new Map(chars.map((c) => [String(c.id), c]));
    const titleIds = [...new Set(slots.flatMap((m) => [m.title_id, m.contender_title_id]).filter(Boolean))];
    const { rows: titles } = titleIds.length ? await pool.query(`SELECT id, name FROM titles WHERE id = ANY($1::bigint[])`, [titleIds]) : { rows: [] };
    const tn = new Map(titles.map((t) => [String(t.id), t.name]));
    const userIds = new Set();
    const who = (id) => {
        const c = byId.get(String(id));
        if (!c) return 'TBD';
        if (c.is_placeholder) return c.name;
        userIds.add(c.discord_id);
        return `<@${c.discord_id}> (${c.name})`;
    };
    const lines = slots.map((m) => {
        const config = MATCH_CONFIG[m.match_type];
        let text;
        if (config?.winnerMode === 'team') {
            const half = m.character_ids.length / 2;
            text = `${m.character_ids.slice(0, half).map(who).join(' & ')} vs ${m.character_ids.slice(half).map(who).join(' & ')}`;
        } else if (m.character_ids.length === 2) text = `${who(m.character_ids[0])} vs ${who(m.character_ids[1])}`;
        else text = m.character_ids.map(who).join(', ');
        return `**${m.position}.** ${text}${m.title_id ? `, 🏆 ${tn.get(String(m.title_id)) || 'Title match'}` : ''}${m.contender_title_id ? `, 🎯 ${require('./cardExtras').read(m.extras).elim ? `${tn.get(String(m.contender_title_id)) || 'Championship'} Eliminator` : `#1 Contender: ${tn.get(String(m.contender_title_id)) || 'title'}`}` : ''}${m.stipulation ? ` _(${m.stipulation})_` : ''}${require('./cardExtras').tags(m)}`;
    });
    return { lines, userIds: [...userIds] };
}

/** Packs lines into messages of at most `max` characters. */
function chunkLines(header, lines, max = 1900) {
    const out = [];
    let cur = header;
    for (const line of lines) {
        if (cur.length + line.length + 1 > max) { out.push(cur); cur = ''; }
        cur += (cur ? '\n' : '') + line;
    }
    if (cur) out.push(cur);
    return out;
}

/**
 * 4.6: the picture for one division of a show, in the server's card style (TV by default, Classic if staff switched).
 * The TV card falls back to Classic if anything goes wrong drawing it.
 */
async function renderCardPicture(guild, draft) {
    const data = await buildShowData(guild, draft);
    const { rows } = await pool.query(`SELECT card_style FROM guilds WHERE guild_id = $1`, [draft.guild_id]).catch(() => ({ rows: [] }));
    if ((rows[0]?.card_style || 'tv') !== 'classic') {
        try { return await require('../cards/tvCard').renderTvCard(data); } catch (err) { console.error('TV card failed, using classic:', err.message); }
    }
    return require('../cards/showCard').renderShowCard(data);
}

module.exports = {
    renderCardPicture,
    brandLabel, divisionLabel, cardLabel, DIVISION_ORDER, checkBrandDivision, autoSettings, NO_REMATCH_DAYS, DoubleBooked, findCardSlot, rememberTwice, takeTwice, getDraft, requireDraft, startDraft, getDraftMatches,
    getShow, brandDrafts, filledDrafts, startShow, ensureDraft, setShowName, editMatchOnCard, autoShow, describeShow, pingLines, chunkLines,
    tapeTargetsForSlot, linkMatchToCard, addMatchToCard, removeMatchFromCard, moveMatchOnCard, clearCard, buildShowData, buildRecapData, describeCard, planCard
};
