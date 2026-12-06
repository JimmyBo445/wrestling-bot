// 4.10: 👋 welcome message for new members, posted by Lil Jimmy in the welcome channel (🛠 Staff → 📺 Channels).
// It names the people to ping with questions (guilds.welcome_contacts) without pinging them on every join.
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { pool } = require('../db/pool');

const DEFAULT_CONTACTS = ['1298849753689489423', '688219828384694336'];
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);

function contactsOf(g) {
    const raw = g?.welcome_contacts ?? DEFAULT_CONTACTS.join(',');
    return String(raw).split(/[,\s]+/).map((x) => x.replace(/\D/g, '')).filter((x) => x.length >= 15);
}

/** The welcome post for one member. */
function welcomeMessage(member, g, botId = null) {
    const contacts = contactsOf(g);
    const name = member.displayName || member.user?.username || 'new superstar';
    const e = new EmbedBuilder().setColor(0x9B59B6)
        .setAuthor({ name: '👔 Lil Jimmy, FNLW General Manager' })
        .setTitle(`👋 Welcome to FNLW, ${name}!`)
        .setDescription([
            'I\'m Lil Jimmy, the GM around here. Here\'s how you get in the ring:',
            '',
            '**1. Get a wrestler.** Press 🙋 below to request a Men\'s or Women\'s superstar, or 🆕 to make your own custom wrestler.',
            '**2. Sign up for shows** when the sign-up post opens. Staff book the card from the sign-ups.',
            '**3. Play your match** in WWE 2K and report the result with 📝 (a screenshot works).',
            '',
            `🤖 **Got a quick question?** Ask me: ${botId ? `<@${botId}>` : '@FNLW'} \`how do I report a match\`, \`who are the champions\`, anything.`,
            contacts.length ? `🙋 **Need a human?** Ping ${contacts.map((id) => `<@${id}>`).join(' or ')}.` : null
        ].filter((x) => x !== null).join('\n'));
    if (member.user?.displayAvatarURL) e.setThumbnail(member.user.displayAvatarURL());
    return {
        content: `<@${member.id}>`,
        embeds: [e],
        components: [new ActionRowBuilder().addComponents(
            btn('ui:rq:h:mw', '🙋 Get a wrestler', ButtonStyle.Success), btn('ui:mk:h', '🆕 Make a custom wrestler'), btn('ui:h:help', '❓ How it works'))],
        allowedMentions: { users: [member.id], roles: [], parse: [] } // only the new member gets the ping
    };
}

/** guildMemberAdd hook. Never throws. */
async function onJoin(client, member) {
    try {
        if (member.user?.bot) return;
        const { rows: [g] } = await pool.query(`SELECT welcome_channel_id, welcome_contacts FROM guilds WHERE guild_id = $1`, [member.guild.id]);
        if (!g?.welcome_channel_id) return;
        const ch = await client.channels.fetch(g.welcome_channel_id).catch(() => null);
        if (!ch?.send) return;
        await ch.send(welcomeMessage(member, g, client.user?.id));
    } catch (e) { console.error('Welcome failed:', e.message); }
}

module.exports = { onJoin, welcomeMessage, contactsOf, DEFAULT_CONTACTS };
