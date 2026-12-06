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
    .addBooleanOption((o) => o.setName('include_retired').setDescription('Also show retired wrestlers (default: no)').setRequired(false));

/** Wrestlers in a division, A to Z (case-insensitive). */
async function rosterRows(guildId, division, includeRetired) {
    const { rows } = await pool.query(
        `SELECT c.id, c.name FROM characters c WHERE c.guild_id = $1 AND c.division = $2 AND c.status = ANY($3::text[])
         ORDER BY regexp_replace(lower(c.name), '^the +', ''), c.id`,
        [guildId, division, includeRetired ? ['approved', 'retired'] : ['approved']]);
    return rows.map((r) => ({ id: String(r.id), name: r.name }));
}
async function rosterIds(guildId, division, includeRetired) {
    return (await rosterRows(guildId, division, includeRetired)).map((r) => r.id);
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

const customId = (division, index, retired, userId, side = '') => `roster:${division}:${index}:${retired ? 1 : 0}:${userId}${side ? `:${side}` : ''}`;

/** One page: wrestler #index's trading card (4.8.2: replaces the old profile card) plus Prev / counter / Next / Flip. */
async function buildRosterPage(guild, { division, index, includeRetired, userId, side = 'f' }) {
    const list = await rosterRows(guild.id, division, includeRetired);
    const ids = list.map((r) => r.id);
    if (!ids.length) throw new UserError(`There are no ${includeRetired ? '' : 'active '}wrestlers in the ${DIVISION_LABELS[division]} division yet.`);
    const i = ((index % ids.length) + ids.length) % ids.length; // wraps around: after Z comes A
    const { rows } = await pool.query(
        `SELECT c.*, u.discord_id AS owner_discord_id FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = $1`, [ids[i]]);
    const back = side === 'b';
    const card = await require('../utils/tradingCards').cardSide(guild, rows[0], back ? 'back' : 'front');
    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(customId(division, i - 1, includeRetired, userId)).setLabel('◀ Prev').setStyle(ButtonStyle.Secondary).setDisabled(ids.length < 2),
        new ButtonBuilder().setCustomId(`roster_count_${i}`).setLabel(`${i + 1} / ${ids.length}`).setStyle(ButtonStyle.Primary).setDisabled(true),
        new ButtonBuilder().setCustomId(customId(division, i + 1, includeRetired, userId)).setLabel('Next ▶').setStyle(ButtonStyle.Secondary).setDisabled(ids.length < 2),
        new ButtonBuilder().setCustomId(customId(division, i, includeRetired, userId, back ? 'f' : 'b')).setLabel(back ? '🔄 Front' : '🔄 Back').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId(`ui:tc:${ids[i]}:pub`).setLabel('📣 Post it').setStyle(ButtonStyle.Secondary)
    );
    // 4.8.1: jump straight to a letter, or find a wrestler by name, instead of pressing Next 100 times
    const jumps = letterJumps(list);
    const comps = [row];
    if (ids.length > 1) {
        comps.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(`rosterj:${division}:${includeRetired ? 1 : 0}:${userId}`).setPlaceholder('🔤 Jump to a letter…')
            .addOptions(jumps.map((j) => ({ label: j.label, value: String(j.start), description: `Starts at ${j.first}`.slice(0, 100) })))));
        comps.push(new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`rosterf:${division}:${includeRetired ? 1 : 0}:${userId}`).setLabel('🔍 Find a wrestler').setStyle(ButtonStyle.Secondary),
            ...(rows[0].image_url || rows[0].base_character_id ? [require('../modules/pictures').downloadButton(ids[i])] : [])));
    } else if (rows[0].image_url || rows[0].base_character_id) comps.push(new ActionRowBuilder().addComponents(require('../modules/pictures').downloadButton(ids[i])));
    return {
        content: `**${DIVISION_LABELS[division]} roster** · A to Z · ${i + 1} of ${ids.length}`,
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
            includeRetired: interaction.options.getBoolean('include_retired') || false, userId: interaction.user.id
        });
        return respond(interaction, page);
    }
};
