const { SlashCommandBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, StringSelectMenuBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { respond, DIVISION_LABELS } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');

const DIVISION_CHOICES = Object.entries(DIVISION_LABELS).map(([value, name]) => ({ name, value }));

const data = new SlashCommandBuilder()
    .setName('roster')
    .setDescription('Flip through every wrestler in a division, A to Z, with their trading cards')
    .setDMPermission(false)
    .addStringOption((o) => o.setName('division').setDescription('Division').setRequired(true).addChoices(...DIVISION_CHOICES))
    .addBooleanOption((o) => o.setName('include_retired').setDescription('Also show retired wrestlers (default: no)').setRequired(false))
    .addStringOption((o) => o.setName('show').setDescription('Full roster or only wrestlers someone plays (default: full)').setRequired(false)
        .addChoices({ name: 'Full roster (every wrestler)', value: 'full' }, { name: 'Current roster (only wrestlers someone plays)', value: 'current' }));

/**
 * Wrestlers in a division, A to Z (case-insensitive).
 * mode (4.10.2): false/'0' = full roster, true/'1' = full + retired, 'c' = current roster (only wrestlers someone plays).
 */
async function rosterRows(guildId, division, mode) {
    const includeRetired = mode === true || mode === '1';
    const current = mode === 'c';
    const { rows } = await pool.query(
        `SELECT c.id, c.name FROM characters c JOIN users u ON u.id = c.owner_id
         WHERE c.guild_id = $1 AND c.division = $2 AND c.status = ANY($3::text[])
           ${current ? `AND (NOT u.is_placeholder OR EXISTS (SELECT 1 FROM characters l JOIN users lu ON lu.id = l.owner_id WHERE l.base_character_id = c.id AND l.status = 'approved' AND NOT lu.is_placeholder))` : ''}
         ORDER BY regexp_replace(lower(c.name), '^the +', ''), c.id`,
        [guildId, division, includeRetired ? ['approved', 'retired'] : ['approved']]);
    return rows.map((r) => ({ id: String(r.id), name: r.name }));
}
async function rosterIds(guildId, division, mode) {
    return (await rosterRows(guildId, division, mode)).map((r) => r.id);
}

/** 4.8.1: jump points for the "Jump to a letter" menu: first wrestler of each letter (max 25 options). */
function letterJumps(rows) {
    const key = (n) => { const ch = String(n).toLowerCase().replace(/^the +/, '').charAt(0).toUpperCase(); return /[A-Z]/.test(ch) ? ch : '#'; };
    let groups = [];
    rows.forEach((r, i) => { const k = key(r.name); const last = groups[groups.length - 1]; if (last && last.keys.includes(k)) last.n++; else groups.push({ keys: [k], start: i, n: 1, first: r.name }); });
    while (groups.length > 25) { // merge the smallest neighbouring pair
        let best = 0; for (let i = 1; i < groups.length - 1; i++) if (groups[i].n + groups[i + 1].n < groups[best].n + groups[best + 1].n) best = i;
        const a = groups[best], b = groups[best + 1];
        groups.splice(best, 2, { keys: [...a.keys, ...b.keys], start: a.start, n: a.n + b.n, first: a.first });
    }
    return groups.map((g) => ({ label: `${g.keys.length > 1 ? `${g.keys[0]}–${g.keys[g.keys.length - 1]}` : g.keys[0]} (${g.n})`, start: g.start, first: g.first }));
}

// the "retired" slot doubles as the roster mode: 0 full · 1 full + retired · c current (4.10.2)
const modeOf = (includeRetired, current) => (current ? 'c' : includeRetired ? '1' : '0');
const customId = (division, index, mode, userId, side = '') => `roster:${division}:${index}:${mode}:${userId}${side ? `:${side}` : ''}`;

/** One page: wrestler #index's trading card (4.8.2: replaces the old profile card) plus Prev / counter / Next / Flip. */
async function buildRosterPage(guild, { division, index, includeRetired, userId, side = 'f', current = false }) {
    const mode = modeOf(includeRetired, current);
    const list = await rosterRows(guild.id, division, mode);
    const ids = list.map((r) => r.id);
    if (!ids.length) {
        if (current) { // nobody plays one yet: offer the full roster instead of an error
            return { content: `👥 **${DIVISION_LABELS[division]}: current roster**\nNobody is playing a ${DIVISION_LABELS[division]} wrestler yet.`, files: [], attachments: [],
                components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(customId(division, 0, '0', userId)).setLabel('📚 Full roster').setStyle(ButtonStyle.Primary))] };
        }
        throw new UserError(`There are no ${includeRetired ? '' : 'active '}wrestlers in the ${DIVISION_LABELS[division]} division yet.`);
    }
    const i = ((index % ids.length) + ids.length) % ids.length; // wraps around: after Z comes A
    const { rows } = await pool.query(
        `SELECT c.*, u.discord_id AS owner_discord_id FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = $1`, [ids[i]]);
    const back = side === 'b';
    const card = await require('../utils/tradingCards').cardSide(guild, rows[0], back ? 'back' : 'front');
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(customId(division, i - 1, mode, userId)).setLabel('◀ Prev').setStyle(ButtonStyle.Secondary).setDisabled(ids.length < 2),
        new ButtonBuilder().setCustomId(`roster_count_${i}`).setLabel(`${i + 1} / ${ids.length}`).setStyle(ButtonStyle.Primary).setDisabled(true),
        new ButtonBuilder().setCustomId(customId(division, i + 1, mode, userId)).setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(ids.length < 2),
        new ButtonBuilder().setCustomId(customId(division, i, mode, userId, back ? 'f' : 'b')).setLabel(back ? '🔄 Front' : '🔄 Back').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`ui:tc:${ids[i]}:pub`).setLabel('📣 Post it').setStyle(ButtonStyle.Secondary)
    );
    // 4.8.1: jump straight to a letter, or find a wrestler by name, instead of pressing Next 100 times
    const jumps = letterJumps(list);
    const comps = [row];
    const toggle = new ButtonBuilder().setCustomId(customId(division, 0, current ? '0' : 'c', userId))
        .setLabel(current ? '📚 Full roster' : '🟢 Current roster').setStyle(current ? ButtonStyle.Primary : ButtonStyle.Secondary);
    if (ids.length > 1) {
        comps.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(`rosterj:${division}:${mode}:${userId}`).setPlaceholder('🔤 Jump to a letter…')
            .addOptions(jumps.map((j) => ({ label: j.label, value: String(j.start), description: `Starts at ${j.first}`.slice(0, 100) })))));
        comps.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`rosterf:${division}:${mode}:${userId}`).setLabel('🔍 Find a wrestler').setStyle(ButtonStyle.Secondary),
            toggle,
            ...(rows[0].image_url || rows[0].base_character_id ? [require('../modules/pictures').downloadButton(ids[i])] : [])));
    } else comps.push(new ActionRowBuilder().addComponents(toggle, ...(rows[0].image_url || rows[0].base_character_id ? [require('../modules/pictures').downloadButton(ids[i])] : [])));
    return {
        content: `**${DIVISION_LABELS[division]} ${current ? 'current roster** 🟢 (only wrestlers someone plays)' : 'roster**'} · A to Z · ${i + 1} of ${ids.length}`,
        files: [card],
        attachments: [],
        components: comps
    };
}

module.exports = {
    data,
    buildRosterPage,
    rosterRows,
    letterJumps,

    async execute(interaction) {
        await interaction.deferReply();
        const page = await buildRosterPage(interaction.guild, {
            division: interaction.options.getString('division'), index: 0,
            includeRetired: interaction.options.getBoolean('include_retired') || false, userId: interaction.user.id,
            current: interaction.options.getString('show') === 'current'
        });
        return respond(interaction, page);
    }
};
