const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { pool } = require('../db/pool');
const { DIVISION_LABELS } = require('../utils/discordHelpers');
const { MATCH_CONFIG } = require('../utils/constants');

const TITLES = {
    character_submission: 'New Character Submission',
    contender_challenge: 'Title Contender Challenge',
    match_request: 'Match Request',
    streak_contender: 'Win Streak: Title Shot?',
    character_claim: 'Claim a Wrestler',
    character_switch: 'Switch Characters'
};

/** Loads everything needed to describe a request in words. */
async function describeRequest(r) {
    const [ch, chal, team, title] = await Promise.all([
        r.character_id ? pool.query(`SELECT name, division FROM characters WHERE id = $1`, [r.character_id]) : null,
        r.challenger_character_id ? pool.query(`SELECT name, division FROM characters WHERE id = $1`, [r.challenger_character_id]) : null,
        r.team_id ? pool.query(`SELECT name, division FROM teams WHERE id = $1`, [r.team_id]) : null,
        r.title_id ? pool.query(`SELECT name FROM titles WHERE id = $1`, [r.title_id]) : null
    ]);
    const c = ch?.rows[0], challenger = chal?.rows[0], t = team?.rows[0], ti = title?.rows[0];

    const fromSignup = r.payload?.signup_title ? `\n_From the signup **${r.payload.signup_title}**: approving also signs them up._` : '';
    if (r.request_type === 'character_submission') {
        return `**${c?.name || 'Unknown'}** (${DIVISION_LABELS[c?.division] || '?'}) submitted by <@${r.requested_by}>${fromSignup}`;
    }
    // 3.15: same superstar in both colors → staff see the details
    const dual = ['character_claim', 'character_switch'].includes(r.request_type) && r.character_id
        ? await require('../utils/lucha').dualDetails(r.guild_id, r.requested_by, await require('../utils/characterUtils').getCharacterById(r.character_id)) : '';
    const dualText = dual ? `\n\n${dual}` : '';
    if (r.request_type === 'character_claim') {
        // 3.17: say clearly whether this adds a character or is their first one (a switch is a different request)
        const have = c && c.division !== 'luchaderpy' && r.status === 'pending' ? await require('../modules/community').mineIn(r.guild_id, r.requested_by, c.division) : [];
        if (have.length) {
            return `➕ **ADD ANOTHER CHARACTER** (not a switch)\n<@${r.requested_by}> wants to **add another character**: **${c.name}** (${DIVISION_LABELS[c.division]}).\nThey already have: **${have.map((h) => h.name).join('**, **')}**.\nApproving **adds ${c.name} to their characters**. They **keep** ${have.length > 1 ? 'the others' : `**${have[0].name}**`}.${dualText}${fromSignup}`;
        }
        if (c?.division === 'luchaderpy') return `<@${r.requested_by}> wants **${c.name}** for their 🟣 **LuchaDerpy** slot. Approving gives them the LuchaDerpy version (separate record from Men's).${dualText}${fromSignup}`;
        return `<@${r.requested_by}> wants to take over **${c?.name || 'Unknown'}** (${DIVISION_LABELS[c?.division] || '?'}), a wrestler with no player right now. Approving moves it to them.${dualText}${fromSignup}`;
    }
    if (r.request_type === 'character_switch') {
        // character_id = the open character they want, challenger_character_id = the one they give up
        let extra = '';
        try {
            const old = await require('../utils/characterUtils').getCharacterById(r.challenger_character_id);
            const U = require('../utils/unclaim');
            const lines = old ? U.describePlan(old, await U.unclaimPlan(r.guild_id, old)).filter((l) => !l.startsWith('🏆')) : [];
            if (lines.length) extra = `\n\n**What happens to ${old.name}:**\n${lines.join('\n')}`;
        } catch (_) { extra = ''; }
        return `🔄 **SWITCH** (they do not keep the old one)\n<@${r.requested_by}> wants to switch from **${challenger?.name || 'Unknown'}** to **${c?.name || 'Unknown'}** (${c?.division === 'luchaderpy' ? '🟣 LuchaDerpy' : DIVISION_LABELS[c?.division] || '?'}).\nApproving gives them **${c?.name || 'the new character'}** and **takes ${challenger?.name || 'the old one'} away from them** (it becomes ⚪ open). Card matches that haven't happened yet switch to the new character.${dualText}${extra}`;
    }
    if (r.request_type === 'contender_challenge') {
        const who = t?.name || challenger?.name || 'Unknown';
        return `<@${r.requested_by}> wants **${who}** to be #1 contender for the **${ti?.name || 'title'}**`;
    }
    if (r.request_type === 'match_request') {
        const p = r.payload || {};
        const label = MATCH_CONFIG[p.match_type]?.label || 'Match';
        return `<@${r.requested_by}> requests a **${label}**: **${p.names?.[0] || '?'}** vs **${p.names?.[1] || '?'}**${p.note ? `\n_“${p.note}”_` : ''}`;
    }
    if (r.request_type === 'streak_contender') {
        const who = t?.name || c?.name || 'Unknown';
        return `**${who}** has won **${r.payload?.streak ?? '?'}** in a row. Pick a title to make them #1 contender for.`;
    }
    return 'Request';
}

function buildButtons(r) {
    if (r.request_type === 'streak_contender') {
        // the title picker lives on the original prompt message; from /admin pending you can just dismiss it
        return [new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId(`streak_dismiss_${r.id}`).setLabel('Dismiss').setStyle(ButtonStyle.Secondary)
        )];
    }
    return [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`pending_approve_${r.id}`).setLabel('✅ Approve').setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`pending_deny_${r.id}`).setLabel('❌ Reject').setStyle(ButtonStyle.Danger)
    )];
}

async function buildPendingMessage(r) {
    const embed = new EmbedBuilder()
        .setTitle(TITLES[r.request_type] || 'Request')
        .setDescription(await describeRequest(r))
        .setColor(0xF1C40F)
        .setFooter({ text: `Request #${r.id}` });
    return { embeds: [embed], components: buildButtons(r), allowedMentions: { parse: [] } };
}

/**
 * Saves a request and, if a pending channel is set, posts an approval card there.
 * If no channel is set, it still queues, and admins see it via /admin pending.
 */
async function postPendingCard(guild, { type, characterId = null, titleId = null, challengerCharacterId = null, teamId = null, payload = null, requestedBy, staffRoom = false }) {
    const { rows } = await pool.query(
        `INSERT INTO pending_requests (guild_id, request_type, requested_by, character_id, title_id, challenger_character_id, team_id, payload)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
        [guild.id, type, requestedBy, characterId, titleId, challengerCharacterId, teamId, payload ? JSON.stringify(payload) : null]
    );
    const request = rows[0];

    const { rows: g } = await pool.query(`SELECT pending_channel_id, admin_channel_id FROM guilds WHERE guild_id = $1`, [guild.id]);
    // 4.3: ONE approval channel for everything players ask for (falls back to the staff room)
    void staffRoom;
    const channelId = g[0]?.pending_channel_id || g[0]?.admin_channel_id;
    if (!channelId) return request.id;

    try {
        const channel = await guild.channels.fetch(channelId);
        if (!channel) return request.id;
        const message = await channel.send(await buildPendingMessage(request));
        await pool.query(`UPDATE pending_requests SET message_id = $1, channel_id = $2 WHERE id = $3`, [message.id, channel.id, request.id]);
    } catch (err) {
        console.error('Could not post pending card:', err.message);
    }
    return request.id;
}

module.exports = { postPendingCard, buildPendingMessage, describeRequest };
