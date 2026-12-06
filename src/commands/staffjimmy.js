// 4.0: the staff AI assistant (4.11: renamed /staffjimmy → /staffjimmy, so it isn't confused with pinging Lil Jimmy). Staff only (hidden from everyone without Manage Server; server owners can add a
// staff role under Server Settings → Integrations), and only in the channel picked in 🤖 AI & Lil Jimmy → ⚙️ Settings.
const { SlashCommandBuilder, PermissionFlagsBits, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { pool } = require('../db/pool');
const { requireAdmin, EPHEMERAL } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');

const data = new SlashCommandBuilder()
    .setName('staffjimmy')
    .setDescription('[Staff] Ask the AI about the league, or have it do things for you (you confirm first)')
    .setDMPermission(false)
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .addStringOption((o) => o.setName('ask').setDescription('Anything: questions, booking, teams, titles, posts, cleanup... You confirm every change. / reset').setRequired(true).setMaxLength(1500));

const clip = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** A ✅ Do it / ✖ row for each proposed action (at most 5). */
function actionRows(actions) {
    return actions.slice(0, 5).map((a) => new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`ui:la:y:${a.id}`).setLabel(clip(`✅ ${a.summary}`, 80)).setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`ui:la:n:${a.id}`).setLabel('✖').setStyle(ButtonStyle.Secondary)));
}

/** The answer, with a ✅ Do it / ✖ row for each proposed action. */
function answerPayload(question, text, actions, userId) {
    const steps = actions.filter((a) => a.detail).map((a) => `**${a.summary}**\n${a.detail}`).join('\n\n');
    const embed = new EmbedBuilder().setColor(0x5865F2).setAuthor({ name: '🤖 Lil Jimmy · staff assistant' })
        .setDescription(clip(steps ? `${text}\n\n📋 ${steps}` : text, 4000)).setFooter({ text: `Asked: ${clip(question, 150)}` });
    const components = actionRows(actions);
    return { content: actions.length ? `<@${userId}>, nothing happens until you press ✅.` : null, embeds: [embed], components, allowedMentions: { parse: [] } };
}

module.exports = {
    data,
    answerPayload,
    actionRows,
    async execute(interaction) {
        requireAdmin(interaction, 'use /staffjimmy');
        const { rows } = await pool.query(`SELECT ai_assistant_channel_id FROM guilds WHERE guild_id = $1`, [interaction.guildId]);
        const chId = rows[0]?.ai_assistant_channel_id;
        if (!chId) throw new UserError('Pick /staffjimmy\'s channel first: 🛠 Staff → 🤖 AI & Lil Jimmy → ⚙️ Settings & channels → 📺 Set a channel for… → 🤖 /staffjimmy.');
        if (chId !== interaction.channelId) return interaction.reply({ content: `🤖 /staffjimmy works in <#${chId}>.`, flags: EPHEMERAL });
        await require('../utils/ai').requireReady(interaction.guildId);
        const question = interaction.options.getString('ask');
        await interaction.deferReply();
        const res = await require('../utils/aiAssistant').ask(interaction.guildId, interaction.channelId, interaction.user.id, question);
        return interaction.editReply(answerPayload(question, res.text, res.actions, interaction.user.id));
    }
};
