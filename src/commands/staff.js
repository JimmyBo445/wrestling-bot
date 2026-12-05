// 4.3: /staff opens the 🛠 Staff hub privately: what's waiting, cards, titles, teams, and a menu with every other staff tool.
const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');
const { respond, EPHEMERAL, requireAdmin } = require('../utils/discordHelpers');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('staff')
        .setDescription('[Staff] The staff hub: approvals, cards, titles, teams and every staff tool')
        .setDMPermission(false)
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

    async execute(interaction) {
        requireAdmin(interaction, 'open the staff hub');
        return respond(interaction, { ...await require('../modules/menus').staffPayload(interaction), flags: EPHEMERAL });
    }
};
