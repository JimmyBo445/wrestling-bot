// 4.8: wrestler trading cards — the data for the back, the set number, and the Discord payloads.
// Front design depends on the division (see src/cards/tradingCard.js); the back is the stats.
const { AttachmentBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { pool } = require('../db/pool');
const { UserError } = require('./errors');
const { EPHEMERAL, NO_MENTIONS } = require('./discordHelpers');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthYear = (d) => (d ? `${MONTHS[new Date(d).getUTCMonth()]} ${new Date(d).getUTCFullYear()}` : null);
const DAY = 86400000;

/** The card's set number: every approved/retired wrestler in the order they joined the league. */
async function setNumber(guildId, characterId) {
    const { rows } = await pool.query(
        `SELECT id FROM characters WHERE guild_id = $1 AND status IN ('approved','retired') ORDER BY created_at, id`, [guildId]);
    const i = rows.findIndex((r) => String(r.id) === String(characterId));
    return { cardNo: i >= 0 ? i + 1 : rows.length + 1, setSize: Math.max(rows.length, 1) };
}

/** Everything the card (front + back) shows for one wrestler. `guild` is the Discord guild (for the player's name). */
async function cardData(guild, c) {
    const guildId = guild.id || c.guild_id;
    const { cardNo, setSize } = await setNumber(guildId, c.id);

    const { rows: [rec] } = await pool.query(
        `SELECT COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND mp.is_winner)::int AS w,
                COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND mp.is_winner = false)::int AS l,
                COUNT(*) FILTER (WHERE m.result_type = 'draw')::int AS d,
                MIN(m.created_at) AS debut,
                COUNT(*) FILTER (WHERE m.ple IS NOT NULL AND m.result_type = 'decisive' AND mp.is_winner)::int AS pw,
                COUNT(*) FILTER (WHERE m.ple IS NOT NULL AND m.result_type = 'decisive' AND mp.is_winner = false)::int AS pl
         FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = $1`, [c.id]);
    const { rows: last } = await pool.query(
        `SELECT m.result_type, mp.is_winner FROM match_participants mp JOIN matches m ON m.id = mp.match_id
         WHERE mp.character_id = $1 ORDER BY m.created_at DESC, m.id DESC LIMIT 5`, [c.id]);
    let streak = null;
    try {
        const s = await require('./streaks').getStreaks(c.id);
        if (s.current > 1) streak = `${s.current} ${s.direction === 'win' ? 'wins' : 'losses'} in a row`;
    } catch (_) { /* no streak */ }

    // titles: every reign (singles and tag, with the team name), grouped per title (+ team)
    const { rows: reigns } = await pool.query(
        `SELECT t.name, tm.name AS team, tr.won_date, tr.lost_date, tr.defenses
         FROM title_reigns tr JOIN titles t ON t.id = tr.title_id LEFT JOIN teams tm ON tm.id = tr.team_id
         WHERE tr.character_id = $1 OR EXISTS (SELECT 1 FROM title_reign_members trm WHERE trm.reign_id = tr.id AND trm.character_id = $1)`, [c.id]);
    const byTitle = new Map();
    for (const r of reigns) {
        const k = `${r.name}|${r.team || ''}`;
        const e = byTitle.get(k) || { name: r.name, team: r.team || null, times: 0, current: false };
        e.times++; if (!r.lost_date) e.current = true;
        byTitle.set(k, e);
    }
    const titles = [...byTitle.values()].sort((a, b) => (b.current - a.current) || (b.times - a.times) || a.name.localeCompare(b.name));

    const { rows: leg } = await pool.query(
        `SELECT kind, award_name, division, year FROM legacy WHERE character_id = $1 ORDER BY year DESC`, [c.id]).catch(() => ({ rows: [] }));
    const legacy = leg.map((r) => `${{ mitb: 'Money in the Bank', rumble: 'Royal Rumble', mvp: 'Face of FNLW MVP' }[r.kind] || r.award_name || 'Award'} ${r.year}`);
    const { rows: hof } = await pool.query(`SELECT inducted_at FROM hall_of_fame WHERE character_id = $1`, [c.id]).catch(() => ({ rows: [] }));
    if (hof.length) legacy.unshift(`Hall of Famer (${new Date(hof[0].inducted_at).getUTCFullYear()})`);

    // rivals: most-faced opponents, with this wrestler's record against them
    const { rows: rivals } = await pool.query(
        `SELECT o.name,
                COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND me.is_winner AND NOT op.is_winner)::int AS w,
                COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND op.is_winner AND NOT me.is_winner)::int AS l,
                COUNT(*)::int AS n
         FROM match_participants me JOIN matches m ON m.id = me.match_id
         JOIN match_participants op ON op.match_id = m.id AND op.character_id <> me.character_id AND (me.team_number IS NULL OR op.team_number IS DISTINCT FROM me.team_number)
         JOIN characters o ON o.id = op.character_id
         WHERE me.character_id = $1 GROUP BY o.id, o.name ORDER BY n DESC, o.name LIMIT 4`, [c.id]).catch(() => ({ rows: [] }));

    // big moments
    const moments = [];
    if (reigns.length) {
        const best = reigns.map((r) => ({ ...r, days: Math.max(0, Math.round(((r.lost_date ? new Date(r.lost_date) : new Date()) - new Date(r.won_date)) / DAY)) })).sort((a, b) => b.days - a.days)[0];
        moments.push(`Longest reign: ${best.days} days (${best.name})`);
        const defs = reigns.reduce((n, r) => n + (r.defenses || 0), 0);
        if (defs) moments.push(`Title defenses: ${defs}`);
    }
    if (rec.pw + rec.pl) moments.push(`PLE record: ${rec.pw}-${rec.pl}`);
    const { rows: big } = await pool.query(
        `SELECT o.name, o.overall FROM match_participants me JOIN matches m ON m.id = me.match_id
         JOIN match_participants op ON op.match_id = m.id AND op.character_id <> me.character_id AND op.is_winner = false AND (me.team_number IS NULL OR op.team_number IS DISTINCT FROM me.team_number)
         JOIN characters o ON o.id = op.character_id
         WHERE me.character_id = $1 AND me.is_winner AND m.result_type = 'decisive' AND o.overall IS NOT NULL
         ORDER BY o.overall DESC, m.created_at DESC LIMIT 1`, [c.id]).catch(() => ({ rows: [] }));
    if (big[0]) moments.push(`Biggest win: beat ${big[0].name} (${big[0].overall} OVR)`);

    let player = null;
    const { rows: [own] } = await pool.query(`SELECT discord_id, is_placeholder FROM users WHERE id = $1`, [c.owner_id]);
    if (own && !own.is_placeholder) {
        try { player = await require('./discordHelpers').getDisplayName(guild, own.discord_id); } catch (_) { player = null; }
    } else player = 'Unclaimed';

    const sigs = String(c.signatures || '').split(',').map((s) => s.trim()).filter(Boolean);
    return {
        name: c.name, division: c.division, imageUrl: c.image_url, cardNo, setSize,
        alignment: c.alignment, overall: c.overall, player,
        record: { w: rec.w, l: rec.l, d: rec.d, streak, form: last.map((r) => (r.result_type === 'draw' ? 'D' : r.is_winner ? 'W' : 'L')) },
        titles, legacy, finisher: c.finisher || null, signatures: sigs,
        billedFrom: c.billed_from || null, heightWeight: c.height_weight || null,
        bio: c.bio || (c.lore ? String(c.lore).slice(0, 220) : null),
        debut: monthYear(rec.debut || c.created_at), rivals, moments
    };
}

const slugOf = (c) => String(c.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'card';

/** One side of the card as an attachment ('front' or 'back'). One picture at a time, so Discord shows it whole. */
async function cardSide(guild, c, side = 'front') {
    const T = require('../cards/tradingCard');
    const data = await cardData(guild, c);
    const buf = side === 'back' ? await T.renderBack(data) : await T.renderFront(data);
    return new AttachmentBuilder(buf, { name: `${slugOf(c)}-${side}.png` });
}

/** Front + back pictures as two attachments. */
async function cardFiles(guild, c) {
    return [await cardSide(guild, c, 'front'), await cardSide(guild, c, 'back')];
}

/**
 * The card message: one side, with 🔄 to flip. `pub` = the public copy in the channel (anyone can flip it);
 * otherwise the private copy, which also has 📣 Post it.
 */
async function cardMessage(guild, c, { side = 'front', pub = false } = {}) {
    const other = side === 'front' ? 'back' : 'front';
    const flipId = `ui:tc:${c.id}:${pub ? 'p' : ''}${other === 'back' ? 'bk' : 'fr'}`;
    const buttons = [new ButtonBuilder().setCustomId(flipId).setLabel(other === 'back' ? '🔄 Flip to the back' : '🔄 Flip to the front').setStyle(ButtonStyle.Secondary)];
    if (!pub) buttons.push(new ButtonBuilder().setCustomId(`ui:tc:${c.id}:pub`).setLabel('📣 Post it in this channel').setStyle(ButtonStyle.Primary));
    if (c.image_url || c.base_character_id) buttons.push(require('../modules/pictures').downloadButton(c.id)); // 4.10: 📥 save the picture
    return {
        content: `🃏 **${c.name}**${side === 'back' ? ' · back' : ''}`,
        files: [await cardSide(guild, c, side)],
        components: [new ActionRowBuilder().addComponents(...buttons)],
        allowedMentions: NO_MENTIONS
    };
}

async function loadChar(guildId, id) {
    const { rows } = await pool.query(`SELECT * FROM characters WHERE id = $1 AND guild_id = $2 AND status IN ('approved','retired')`, [id, guildId]);
    if (!rows[0]) throw new UserError('That wrestler isn\'t on the roster any more.');
    return rows[0];
}

/**
 * Buttons: `ui:tc:<id>` the card privately (front) · `:bk` / `:fr` flip the private one ·
 * `:pub` post it in the channel · `:pbk` / `:pfr` flip the posted one (anyone can).
 */
async function handleButton(interaction, id, mode = '') {
    const c = await loadChar(interaction.guildId, id);
    if (mode === 'pub') {
        await interaction.deferReply();
        return interaction.editReply(await cardMessage(interaction.guild, c, { side: 'front', pub: true }));
    }
    if (['bk', 'fr', 'pbk', 'pfr'].includes(mode)) {
        await interaction.deferUpdate();
        const msg = await cardMessage(interaction.guild, c, { side: mode.endsWith('bk') ? 'back' : 'front', pub: mode.startsWith('p') });
        return interaction.editReply({ ...msg, attachments: [] }); // replace the old picture
    }
    await interaction.deferReply({ flags: EPHEMERAL });
    return interaction.editReply(await cardMessage(interaction.guild, c, { side: 'front' }));
}

const cardButton = (characterId) => new ButtonBuilder().setCustomId(`ui:tc:${characterId}`).setLabel('🃏 Trading card').setStyle(ButtonStyle.Secondary);

module.exports = { cardData, cardFiles, cardSide, cardMessage, setNumber, handleButton, cardButton };
