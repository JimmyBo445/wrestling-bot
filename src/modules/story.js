// 4.4: story & presentation.
//   ui:sy   🎭 Story (staff hub: angles, turns, fines, bounties, injury storylines, hype packages, venues, Grand Slam,
//           commentary) and 🎭 Storylines for members (open challenges, bounty board, latest angles)
//   ui:cx   🎟 Extras for a match on the card (main event, eliminator, guest roles, fun stipulations)
//   ui:oc   📣 Open challenges (anyone issues one, someone accepts, staff approve, it's booked)
// Nothing here changes how the card looks: extras show where the stipulation goes.
const {
    EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle
} = require('discord.js');
const { pool } = require('../db/pool');
const { isAdmin, requireAdmin, respond, EPHEMERAL, DIVISION_LABELS, NO_MENTIONS } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { btn, row, clip, homeRow, show, open, withNotice, onPrivateMessage, ButtonStyle } = require('../utils/panelKit');
const S = require('../utils/storyUtils');
const X = require('../utils/cardExtras');
const { MATCH_CONFIG } = require('../utils/constants');

const KINDS = ['sy', 'cx', 'oc'];
const P = ButtonStyle.Primary, G = ButtonStyle.Success, D = ButtonStyle.Danger;
const select = (id, placeholder, options, { min = 1, max = 1 } = {}) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder)
    .setMinValues(min).setMaxValues(Math.max(min, Math.min(max, options.length))).addOptions(options.slice(0, 25)));
const backHub = () => btn('ui:sy:h', '◀ Story');
const withHome = (rows) => (rows.some((r) => (r.components || []).some((c) => c.data?.custom_id === 'ui:h:home')) ? rows : [...rows, homeRow()]).slice(0, 5);
const field = (interaction, k) => { try { return String(interaction.fields.getTextInputValue(k) ?? '').trim(); } catch (_) { return ''; } };
function modal(id, title, inputs) {
    const m = new ModalBuilder().setCustomId(id).setTitle(clip(title, 45));
    m.addComponents(...inputs.slice(0, 5).map((i) => {
        const t = new TextInputBuilder().setCustomId(i.id).setLabel(clip(i.label, 45))
            .setStyle(i.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(Boolean(i.required)).setMaxLength(i.max || 100);
        if (i.placeholder) t.setPlaceholder(clip(i.placeholder, 100));
        if (i.value) t.setValue(String(i.value).slice(0, i.max || 100));
        return new ActionRowBuilder().addComponents(t);
    }));
    return m;
}
const picker = (interaction, purpose, arg = '0') => open(interaction, () => require('./hub').pickerPayload(interaction, purpose, arg));

async function char(guildId, id) {
    const { rows } = await pool.query(
        `SELECT c.*, u.discord_id AS owner_discord_id FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = $1 AND c.guild_id = $2`, [id, guildId]);
    if (!rows[0]) throw new UserError('That wrestler doesn\'t exist anymore.');
    return rows[0];
}
const short = (d) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// =================================================================== staff hub

async function hub(interaction, notice = null) {
    requireAdmin(interaction, 'use the story tools');
    const g = await S.guildRow(interaction.guildId);
    const recent = await S.recentEvents(interaction.guildId, { limit: 5 });
    const { rows: [counts] } = await pool.query(
        `SELECT (SELECT COUNT(*)::int FROM bounties WHERE guild_id = $1 AND status = 'open') AS bounties,
                (SELECT COUNT(*)::int FROM open_challenges WHERE guild_id = $1 AND status IN ('open','accepted')) AS challenges,
                (SELECT COUNT(*)::int FROM characters WHERE guild_id = $1 AND injury_storylines) AS injury_ok`, [interaction.guildId]);
    const embed = new EmbedBuilder().setColor(0x8E44AD).setTitle('🎭 Story')
        .setDescription([
            '💡 _Make things happen between matches. Everything here is staff-only and posts in the news channel._',
            '',
            '💥 **Angle**: run-ins, betrayals, beatdowns, respect, love stories, break-ups',
            '🔄 **Turn**: heel, face or neutral (commentary reacts)',
            '⚖️ **Fine / suspension**: story only, never blocks booking',
            `💰 **Bounties**: ${counts.bounties} open`,
            `🤕 **Injury storylines**: ${counts.injury_ok} wrestler${counts.injury_ok === 1 ? '' : 's'} opted in`,
            '🎞 **Previously on…**: an AI hype package for a feud',
            '🏟 **Venues** · 🎙 **Commentary** · 🏆 **Grand Slam**',
            `📣 **Open challenges** waiting: ${counts.challenges}`,
            '',
            `**News channel:** ${S.newsChannelOf(g) ? `<#${S.newsChannelOf(g)}>` : '_not set (📺 Channels → News & announcements)_'}`
        ].join('\n'));
    if (recent.length) embed.addFields({ name: '🕒 Latest', value: clip(recent.map((e) => S.eventLine(e)).join('\n'), 1024) });
    return show(interaction, withNotice({
        embeds: [embed], allowedMentions: NO_MENTIONS,
        components: [
            row(btn('ui:sy:a:0', '💥 Angle', P), btn('ui:sy:t', '🔄 Turn'), btn('ui:sy:f', '⚖️ Fine / suspension'), btn('ui:sy:b', '💰 Bounties'), btn('ui:sy:i', '🤕 Injury storylines')),
            row(btn('ui:sy:hp', '🎞 Previously on…'), btn('ui:sy:v', '🏟 Venues'), btn('ui:sy:cm', '🎙 Commentary'), btn('ui:sy:gs', '🏆 Grand Slam'), btn('ui:oc:h', '📣 Open challenges')),
            row(btn('ui:mo:s', '📈 Momentum'), btn('ui:pe:l', '🎪 PLEs'), btn('ui:h:staff', '🛠 Staff'), homeRow().components[0]) // 4.5
        ]
    }, notice));
}

// =================================================================== members: 🎭 Storylines

async function membersScreen(interaction) {
    const guildId = interaction.guildId;
    const [recent, { rows: bounties }, { rows: challenges }] = await Promise.all([
        S.recentEvents(guildId, { limit: 6 }),
        pool.query(`SELECT b.*, c.name FROM bounties b JOIN characters c ON c.id = b.target_id WHERE b.guild_id = $1 AND b.status = 'open' ORDER BY b.id DESC LIMIT 10`, [guildId]),
        pool.query(`SELECT oc.*, c.name, c.division FROM open_challenges oc JOIN characters c ON c.id = oc.challenger_id WHERE oc.guild_id = $1 AND oc.status = 'open' ORDER BY oc.id DESC LIMIT 10`, [guildId])
    ]);
    const embed = new EmbedBuilder().setColor(0x8E44AD).setTitle('🎭 Storylines')
        .setDescription('💡 _What\'s going on between the matches: open challenges, bounties and the latest angles._');
    embed.addFields({ name: '📣 Open challenges', value: clip(challenges.length ? challenges.map((c) => `**${c.name}** (${DIVISION_LABELS[c.division] || c.division})${c.note ? `: _${clip(c.note, 80)}_` : ''}`).join('\n') : '_None right now. Issue one!_', 1024) });
    embed.addFields({ name: '💰 Bounty board', value: clip(bounties.length ? bounties.map(bountyLine).join('\n') : '_No bounties right now._', 1024) });
    if (recent.length) embed.addFields({ name: '🎬 Latest angles & news', value: clip(recent.map((e) => S.eventLine(e)).join('\n'), 1024) });
    // 4.5: who's hot, and the next PLE
    const hot = await require('../utils/momentum').hotList(guildId, { limit: 5 });
    if (hot.length) embed.addFields({ name: '📈 Hot list', value: clip(hot.map((r, i) => `${i === 0 ? '🔥' : `${i + 1}.`} **${r.name}**: ${r.m}`).join('\n'), 1024) });
    const ple = await require('./league').homeLine(guildId);
    if (ple) embed.addFields({ name: '🎪 Next PLE', value: ple });
    return show(interaction, { embeds: [embed], components: [row(btn('ui:oc:h', '📣 Open challenges', P), btn('ui:mo:p', '🎤 Cut a promo', G), btn('ui:mo:hl:all', '📈 Hot list'), btn('ui:pe:l', '🎪 PLEs')), homeRow()], allowedMentions: NO_MENTIONS });
}
const bountyLine = (b) => `💰 **${b.name}**: ${S.REWARDS[b.reward_kind]?.emoji || '🎁'} ${S.REWARDS[b.reward_kind]?.label || b.reward_kind}${b.reward_text ? ` (${clip(b.reward_text, 80)})` : ''}`;

// =================================================================== 💥 angles

async function angleStart(interaction, matchId = '0') {
    requireAdmin(interaction, 'add angles');
    let about = '';
    if (matchId && matchId !== '0') {
        const { rows } = await pool.query(
            `SELECT string_agg(c.name, ' vs ' ORDER BY mp.team_number, c.name) AS names FROM match_participants mp JOIN characters c ON c.id = mp.character_id
             JOIN matches m ON m.id = mp.match_id WHERE mp.match_id = $1 AND m.guild_id = $2`, [matchId, interaction.guildId]);
        if (rows[0]?.names) about = `\nAfter the match: **${rows[0].names}**`;
    }
    return show(interaction, {
        content: `💡 _Pick what happened. Then pick who did it and who it happened to._${about}`,
        embeds: [],
        components: [
            select(`ui:sy:at:${matchId}`, 'What happened?', Object.entries(S.ANGLES).map(([value, a]) => ({ value, label: a.label, emoji: a.emoji }))),
            row(backHub(), homeRow().components[0])
        ],
        allowedMentions: NO_MENTIONS
    });
}

/** After both wrestlers are picked: the form (what happened, injury if they opted in, turn on a betrayal). */
async function angleForm(interaction, type, matchId, aId, bId) {
    requireAdmin(interaction, 'add angles');
    const angle = S.ANGLES[type];
    if (!angle) throw new UserError('That button is from an older version. Run `/staff` again.');
    if (String(aId) === String(bId)) throw new UserError('Pick two different wrestlers.');
    const [a, b] = await Promise.all([char(interaction.guildId, aId), char(interaction.guildId, bId)]);
    const inputs = [{ id: 'details', label: 'What happened? (optional)', long: true, max: 400, placeholder: angle.say(a.name, b.name).replace(/\*\*/g, '') }];
    if (angle.hostile && b.injury_storylines) inputs.push({ id: 'injury', label: `Injure ${b.name}? Days out (empty = no)`, max: 3, placeholder: 'e.g. 14' });
    if (type === 'betrayal') inputs.push({ id: 'turn', label: `Turn ${a.name}? heel / face (empty = no)`, max: 7, placeholder: a.alignment === 'heel' ? 'face' : 'heel' });
    return interaction.showModal(modal(`ui:sy:am:${type}:${matchId}:${a.id}:${b.id}`, `${angle.emoji} ${angle.label}`, inputs));
}

async function angleSave(interaction, type, matchId, aId, bId) {
    requireAdmin(interaction, 'add angles');
    const guildId = interaction.guildId;
    const angle = S.ANGLES[type];
    if (!angle) throw new UserError('That form is from an older version. Run `/staff` again.');
    const [a, b] = await Promise.all([char(guildId, aId), char(guildId, bId)]);
    const details = field(interaction, 'details');
    const daysText = field(interaction, 'injury');
    const turnText = field(interaction, 'turn').toLowerCase();
    const notes = [];
    let days = null;
    if (daysText) {
        days = Number(daysText);
        if (!Number.isInteger(days) || days < 1 || days > 365) throw new UserError('Days out must be a whole number from 1 to 365. Nothing was saved.');
        if (!b.injury_storylines) throw new UserError(`${b.name} hasn't opted in to injury storylines. Nothing was saved.`);
    }
    if (turnText && !['heel', 'face', 'neutral'].includes(turnText)) throw new UserError('Turn must be heel, face or neutral (or empty). Nothing was saved.');

    const body = angle.say(a.name, b.name);
    const mId = matchId && matchId !== '0' ? matchId : null;
    const feudId = await S.heatUp(guildId, a, b, { heat: angle.heat, hostile: angle.hostile, moment: `${angle.emoji} ${body.replace(/\*\*/g, '')}${details ? ` ${details}` : ''}`, by: interaction.user.id });
    await S.logEvent({ guildId, kind: 'angle', subtype: type, characterIds: [a.id, b.id], body, details, matchId: mId, feudId, createdBy: interaction.user.id });
    if (feudId) notes.push(angle.hostile ? '🔥 Their feud got hotter.' : '🌡 Added to their feud.');

    const lines = [body];
    if (details) lines.push('', details);
    if (days) {
        await pool.query(`UPDATE injuries SET cleared_at = now() WHERE character_id = $1 AND cleared_at IS NULL`, [b.id]);
        const { rows } = await pool.query(
            `INSERT INTO injuries (guild_id, character_id, reason, returns_at, created_by) VALUES ($1,$2,$3, CURRENT_DATE + $4::int, $5) RETURNING returns_at`,
            [guildId, b.id, `Storyline: ${angle.label}`.slice(0, 60), days, interaction.user.id]);
        lines.push('', `🤕 **${b.name}** is injured and expected to be out until **${short(rows[0].returns_at)}**.`);
        notes.push(`🤕 ${b.name} is injured for ${days} day${days === 1 ? '' : 's'} (booking them only shows a warning).`);
    }
    if (turnText && turnText !== a.alignment) {
        await doTurn(guildId, a, turnText, null, interaction.user.id, { post: false });
        lines.push('', `${S.ALIGN[turnText].emoji} **${a.name}** has turned **${S.ALIGN[turnText].word}**!`);
        notes.push(`${S.ALIGN[turnText].emoji} ${a.name} is now ${turnText}.`);
    }
    const posted = await S.postNews(interaction.client, guildId, { embeds: [S.newsEmbed(`${angle.emoji} ${angle.label.toUpperCase()}`, lines.join('\n'), type === 'love' ? S.COLORS.love : S.COLORS.news)] });
    await require('../utils/audit').logAudit(guildId, interaction.user.id, 'story_angle', { type, a: a.name, b: b.name });
    return hub(interaction, [`✅ ${angle.emoji} Angle added: ${body}`, ...notes, S.postedNote(posted)].join('\n'));
}

// =================================================================== 🔄 turns

async function doTurn(guildId, c, to, reason, by, { post = true, client = null } = {}) {
    await pool.query(`UPDATE characters SET alignment = $2, turned_at = CURRENT_DATE WHERE id = $1`, [c.id, to]);
    const A = S.ALIGN[to];
    const body = `**${c.name}** turned ${to}${c.alignment ? ` (was ${c.alignment})` : ''}.`;
    await S.logEvent({ guildId, kind: 'turn', subtype: to, characterIds: [c.id], body, details: reason, createdBy: by });
    await require('../utils/audit').logAudit(guildId, by, 'story_turn', { name: c.name, to });
    if (!post) return null;
    return S.postNews(client, guildId, { embeds: [S.newsEmbed(`${A.emoji} ${c.name.toUpperCase()} HAS TURNED ${A.word}!`, [`**${c.name}** is now a **${to}**.`, reason ? `\n${reason}` : null].filter(Boolean).join('\n'))] });
}

async function turnPanel(interaction, id) {
    requireAdmin(interaction, 'turn wrestlers');
    const c = await char(interaction.guildId, id);
    return show(interaction, {
        content: `🔄 **${c.name}** is ${c.alignment ? `a **${c.alignment}**` : '_not set_'}${c.turned_at ? ` (last turned ${short(c.turned_at)})` : ''}. Turn them to:`,
        embeds: [],
        components: [row(...Object.entries(S.ALIGN).map(([k, a]) => btn(`ui:sy:tw:${c.id}:${k}`, `${a.emoji} ${k[0].toUpperCase()}${k.slice(1)}`, k === c.alignment ? ButtonStyle.Secondary : P, k === c.alignment))), row(backHub(), homeRow().components[0])],
        allowedMentions: NO_MENTIONS
    });
}

// =================================================================== ⚖️ fines & suspensions

async function finePanel(interaction, id) {
    requireAdmin(interaction, 'fine or suspend wrestlers');
    const c = await char(interaction.guildId, id);
    return show(interaction, {
        content: `⚖️ **${c.name}**: fine or suspend? _(Story only: it shows on their profile and gets announced, but never blocks booking.)_`,
        embeds: [],
        components: [row(btn(`ui:sy:fk:${c.id}:fine`, '💸 Fine', P), btn(`ui:sy:fk:${c.id}:suspension`, '🚫 Suspension', D)), row(backHub(), homeRow().components[0])],
        allowedMentions: NO_MENTIONS
    });
}

async function fineSave(interaction, id, kind) {
    requireAdmin(interaction, 'fine or suspend wrestlers');
    const guildId = interaction.guildId;
    const c = await char(guildId, id);
    const amount = field(interaction, 'amount');
    const reason = field(interaction, 'reason');
    const body = kind === 'fine'
        ? `**${c.name}** was fined${amount ? ` **${amount}**` : ''} by the GM${reason ? ` for ${reason.replace(/\.$/, '')}` : ''}.`
        : `**${c.name}** was suspended${amount ? ` for **${amount}**` : ''}${reason ? ` for ${reason.replace(/\.$/, '')}` : ''}.`;
    await S.logEvent({ guildId, kind, characterIds: [c.id], body, details: reason, createdBy: interaction.user.id });
    await require('../utils/audit').logAudit(guildId, interaction.user.id, `story_${kind}`, { name: c.name, amount });
    const title = kind === 'fine' ? '💸 OFFICIAL: FINE ISSUED' : '🚫 OFFICIAL: SUSPENSION';
    const posted = await S.postNews(interaction.client, guildId, { embeds: [S.newsEmbed(title, `${body}\n\n_By order of the GM, Lil Jimmy 👔_`, S.COLORS.gm)] });
    return hub(interaction, [`✅ ${body}`, S.postedNote(posted)].join('\n'));
}

// =================================================================== 💰 bounties

async function bountyList(interaction, notice = null) {
    requireAdmin(interaction, 'manage bounties');
    const { rows } = await pool.query(
        `SELECT b.*, c.name, w.name AS winner FROM bounties b JOIN characters c ON c.id = b.target_id LEFT JOIN characters w ON w.id = b.claimed_by
         WHERE b.guild_id = $1 AND (b.status = 'open' OR b.closed_at > now() - interval '30 days') ORDER BY (b.status = 'open') DESC, b.id DESC LIMIT 25`, [interaction.guildId]);
    const open_ = rows.filter((b) => b.status === 'open');
    const done = rows.filter((b) => b.status !== 'open').slice(0, 8);
    const embed = new EmbedBuilder().setColor(0xF39C12).setTitle('💰 Bounties')
        .setDescription(['💡 _Put a price on someone\'s head. When someone beats them, I\'ll ask you in the staff channel whether to award it._', '',
            open_.length ? open_.map(bountyLine).join('\n') : '_No open bounties._'].join('\n'));
    if (done.length) embed.addFields({ name: 'Last 30 days', value: clip(done.map((b) => `${b.status === 'claimed' ? '✅' : '✖'} **${b.name}**${b.winner ? `: claimed by **${b.winner}**` : ' (cancelled)'}`).join('\n'), 1024) });
    const components = [row(btn('ui:pg:sbt:0:all:0', '➕ New bounty', G), backHub())];
    if (open_.length) components.unshift(select('ui:sy:bo', 'Manage a bounty…', open_.map((b) => ({ value: String(b.id), label: clip(b.name, 100), description: clip(S.REWARDS[b.reward_kind]?.label || b.reward_kind, 100) }))));
    return show(interaction, withNotice({ embeds: [embed], components: withHome(components), allowedMentions: NO_MENTIONS }, notice));
}

async function bountyView(interaction, id, notice = null) {
    requireAdmin(interaction, 'manage bounties');
    const b = await getBounty(interaction.guildId, id);
    return show(interaction, withNotice({
        content: `💰 Bounty on **${b.name}**: ${S.REWARDS[b.reward_kind]?.emoji || ''} ${S.REWARDS[b.reward_kind]?.label || b.reward_kind}${b.reward_text ? ` (${b.reward_text})` : ''}\nSet ${short(b.created_at)}.`,
        embeds: [],
        components: withHome([row(btn(`ui:pg:sbc:${b.id}:all:0`, '🏆 Claimed by…', G, b.status !== 'open'), btn(`ui:sy:bx:${b.id}`, '✖ Cancel it', D, b.status !== 'open'), btn('ui:sy:b', '◀ Bounties'))]),
        allowedMentions: NO_MENTIONS
    }, notice));
}

async function getBounty(guildId, id) {
    const { rows } = await pool.query(`SELECT b.*, c.name FROM bounties b JOIN characters c ON c.id = b.target_id WHERE b.id = $1 AND b.guild_id = $2`, [id, guildId]);
    if (!rows[0]) throw new UserError('That bounty is gone.');
    return rows[0];
}

async function bountyCreate(interaction, targetId, kind) {
    requireAdmin(interaction, 'manage bounties');
    const guildId = interaction.guildId;
    const c = await char(guildId, targetId);
    if (!S.REWARDS[kind]) throw new UserError('That form is from an older version. Run `/staff` again.');
    const text = field(interaction, 'reward') || null;
    await pool.query(`INSERT INTO bounties (guild_id, target_id, reward_kind, reward_text, created_by) VALUES ($1,$2,$3,$4,$5)`, [guildId, c.id, kind, text, interaction.user.id]);
    await require('../utils/audit').logAudit(guildId, interaction.user.id, 'bounty_set', { name: c.name, reward: kind });
    const R = S.REWARDS[kind];
    const posted = await S.postNews(interaction.client, guildId, { embeds: [S.newsEmbed(`💰 BOUNTY: ${c.name.toUpperCase()}`, `Lil Jimmy has put a bounty on **${c.name}**!\n\nBeat them and claim: ${R.emoji} **${R.label}**${text ? `\n_${text}_` : ''}`, S.COLORS.gold)] });
    return bountyList(interaction, [`✅ Bounty on ${c.name} is up.`, S.postedNote(posted)].join('\n'));
}

async function bountyClaim(client, guildId, id, winnerId, by) {
    const b = await getBounty(guildId, id);
    const w = await char(guildId, winnerId);
    if (String(w.id) === String(b.target_id)) throw new UserError('They can\'t claim the bounty on themselves.');
    const { rowCount } = await pool.query(`UPDATE bounties SET status = 'claimed', claimed_by = $2, closed_at = now() WHERE id = $1 AND status = 'open'`, [id, w.id]);
    if (!rowCount) throw new UserError('That bounty was already closed.');
    await require('../utils/audit').logAudit(guildId, by, 'bounty_claimed', { target: b.name, winner: w.name });
    const R = S.REWARDS[b.reward_kind] || {};
    let extra = '';
    if (b.reward_kind === 'momentum') { // 4.5: a momentum bounty pays out in momentum
        const M = require('../utils/momentum');
        const pts = (await M.settings(guildId)).bounty;
        await M.award(guildId, w.id, pts, 'bounty', { reason: `Claimed the bounty on ${b.name}`, ref: `bounty:${b.id}`, by });
        extra = ` (+${pts} momentum)`;
    }
    const posted = await S.postNews(client, guildId, { embeds: [S.newsEmbed('💰 BOUNTY CLAIMED!', `**${w.name}** took down **${b.name}** and claimed the bounty: ${R.emoji || '🎁'} **${R.label || b.reward_kind}**${extra}${b.reward_text ? `\n_${b.reward_text}_` : ''}`, S.COLORS.gold)] });
    return `✅ ${w.name} claimed the bounty on ${b.name}${extra}. ${S.postedNote(posted)}`;
}

// =================================================================== 🤕 injury storylines (opt-in)

async function injuryOptPanel(interaction, id, notice = null) {
    requireAdmin(interaction, 'change injury storylines');
    const c = await char(interaction.guildId, id);
    return show(interaction, withNotice({
        content: `🤕 **${c.name}**: injury storylines are **${c.injury_storylines ? 'ON' : 'OFF'}**.\n💡 _Only switch this on once their player says they're okay with being written out by an injury angle._`,
        embeds: [],
        components: withHome([row(btn(`ui:sy:iw:${c.id}:on`, '✅ Turn on', G, c.injury_storylines), btn(`ui:sy:iw:${c.id}:off`, '⛔ Turn off', D, !c.injury_storylines), btn('ui:pg:sij:0:all:0', '🔄 Someone else'), backHub())]),
        allowedMentions: NO_MENTIONS
    }, notice));
}

async function injuryOptList(interaction) {
    requireAdmin(interaction, 'change injury storylines');
    const { rows } = await pool.query(`SELECT name FROM characters WHERE guild_id = $1 AND injury_storylines AND status = 'approved' ORDER BY lower(name)`, [interaction.guildId]);
    return show(interaction, {
        content: ['🤕 **Injury storylines** are opt-in. Angles can only injure wrestlers whose player said okay.', '',
            rows.length ? `**Opted in:** ${rows.map((r) => r.name).join(', ')}` : '_Nobody has opted in yet._'].join('\n'),
        embeds: [],
        components: withHome([row(btn('ui:pg:sij:0:all:0', '🔎 Pick a wrestler', P), backHub())]),
        allowedMentions: NO_MENTIONS
    });
}

async function setInjuryOpt(guildId, id, on, by) {
    const c = await char(guildId, id);
    await pool.query(`UPDATE characters SET injury_storylines = $2 WHERE id = $1`, [c.id, on]);
    await require('../utils/audit').logAudit(guildId, by, 'injury_storylines', { name: c.name, on });
    return `✅ Injury storylines are now **${on ? 'ON' : 'OFF'}** for ${c.name}.`;
}

// =================================================================== 🎞 Previously on… (AI hype package)

async function hypeList(interaction) {
    requireAdmin(interaction, 'make hype packages');
    const { rows } = await pool.query(
        `SELECT f.id, f.name, a.name AS a, b.name AS b FROM feuds f JOIN characters a ON a.id = f.char_a JOIN characters b ON b.id = f.char_b
         WHERE f.guild_id = $1 AND f.status = 'active' ORDER BY f.id DESC LIMIT 25`, [interaction.guildId]);
    if (!rows.length) return hub(interaction, '⚠️ There are no active feuds. Start one (🔥 Feuds) or add an angle first.');
    return show(interaction, {
        content: '🎞 **Previously on…**\n💡 _Pick a feud. Lil Jimmy writes a "previously on" hype package from its matches and moments. Staff check it before it posts._',
        embeds: [],
        components: withHome([select('ui:sy:hf', 'Which feud?', rows.map((f) => ({ value: String(f.id), label: clip(f.name, 100), description: clip(`${f.a} vs ${f.b}`, 100) }))), row(backHub())]),
        allowedMentions: NO_MENTIONS
    });
}

async function hypeFacts(guildId, feudId) {
    const { rows } = await pool.query(
        `SELECT f.*, a.name AS a, b.name AS b FROM feuds f JOIN characters a ON a.id = f.char_a JOIN characters b ON b.id = f.char_b WHERE f.id = $1 AND f.guild_id = $2`, [feudId, guildId]);
    const f = rows[0];
    if (!f) throw new UserError('That feud is gone.');
    const { rows: moments } = await pool.query(`SELECT body, created_at FROM feud_entries WHERE feud_id = $1 ORDER BY created_at LIMIT 20`, [f.id]);
    const { rows: ms } = await pool.query(
        `SELECT m.id FROM matches m WHERE m.guild_id = $1
           AND EXISTS (SELECT 1 FROM match_participants WHERE match_id = m.id AND character_id = $2)
           AND EXISTS (SELECT 1 FROM match_participants WHERE match_id = m.id AND character_id = $3)
         ORDER BY m.created_at LIMIT 10`, [guildId, f.char_a, f.char_b]);
    const lines = ms.length ? await require('../utils/leagueDigest').matchLines(guildId, { ids: ms.map((m) => m.id), limit: 10 }) : [];
    const events = (await pool.query(`SELECT * FROM story_events WHERE guild_id = $1 AND (character_ids @> ARRAY[$2::bigint] OR character_ids @> ARRAY[$3::bigint]) ORDER BY created_at LIMIT 12`, [guildId, f.char_a, f.char_b])).rows;
    return [`Feud: ${f.name} (${f.a} vs ${f.b}), started ${short(f.created_at)}.`,
        moments.length ? `Moments:\n${moments.map((m) => `- ${short(m.created_at)}: ${m.body}`).join('\n')}` : null,
        events.length ? `Angles, turns and news:\n${events.map((e) => `- ${short(e.created_at)}: ${String(e.body).replace(/\*\*/g, '')}`).join('\n')}` : null,
        lines.length ? `Their matches:\n${lines.join('\n')}` : 'They have not wrestled each other yet.'].filter(Boolean).join('\n\n');
}

// =================================================================== 🏟 venues

const VENUES = [
    'Madison Square Garden, New York', 'The Allstate Arena, Chicago', 'Crypto.com Arena, Los Angeles', 'The O2 Arena, London',
    'Arena México, Mexico City', 'AT&T Stadium, Arlington', 'Barclays Center, Brooklyn', 'Amalie Arena, Tampa', 'The Superdome, New Orleans',
    'Rogers Centre, Toronto', 'Philips Arena, Atlanta', 'The FNLW Performance Center', 'A sketchy bingo hall', 'Lil Jimmy\'s backyard',
    'An abandoned Walmart parking lot', 'Tokyo Dome, Tokyo', 'Coliseo de Puerto Rico, San Juan', 'Kia Forum, Inglewood'
];
const BRANDS = () => require('../utils/constants').CARD_BRANDS;

async function venuePanel(interaction, notice = null) {
    requireAdmin(interaction, 'set venues');
    const { rows } = await pool.query(`SELECT brand, venue FROM card_shows WHERE guild_id = $1`, [interaction.guildId]);
    const by = new Map(rows.map((r) => [r.brand, r.venue]));
    const embed = new EmbedBuilder().setColor(0x2C3E50).setTitle('🏟 Live from…')
        .setDescription(['💡 _Where each brand\'s next show is. It\'s used in commentary recaps; the card itself doesn\'t change._', '',
            ...Object.entries(BRANDS()).map(([k, b]) => `**${b.name}:** ${by.get(k) || '_not set_'}`)].join('\n'));
    return show(interaction, withNotice({
        embeds: [embed],
        components: withHome([row(...Object.entries(BRANDS()).map(([k, b]) => btn(`ui:sy:vb:${k}`, `🏟 ${b.name}`, P))), row(backHub())]),
        allowedMentions: NO_MENTIONS
    }, notice));
}

async function venueBrand(interaction, brand, notice = null) {
    requireAdmin(interaction, 'set venues');
    if (!BRANDS()[brand]) throw new UserError('That button is from an older version. Run `/staff` again.');
    return show(interaction, withNotice({
        content: `🏟 **${BRANDS()[brand].name}**: where is the next show?`,
        embeds: [],
        components: withHome([
            select(`ui:sy:vs:${brand}`, 'Pick a venue…', VENUES.map((v) => ({ value: v.slice(0, 100), label: v.slice(0, 100) }))),
            row(btn(`ui:sy:vt:${brand}`, '✏️ Type one'), btn(`ui:sy:va:${brand}`, '🎲 Let Lil Jimmy pick'), btn(`ui:sy:vc:${brand}`, '🧹 Clear'), btn('ui:sy:v', '◀ Venues'))]),
        allowedMentions: NO_MENTIONS
    }, notice));
}

async function setVenue(guildId, brand, venue, by) {
    if (!BRANDS()[brand]) throw new UserError('That button is from an older version. Run `/staff` again.');
    await pool.query(
        `INSERT INTO card_shows (guild_id, brand, venue, created_by) VALUES ($1,$2,$3,$4)
         ON CONFLICT (guild_id, brand) DO UPDATE SET venue = EXCLUDED.venue, updated_at = now()`, [guildId, brand, venue ? clip(venue, 100) : null, by]);
    return venue ? `✅ ${BRANDS()[brand].name} is live from **${clip(venue, 100)}**.` : `✅ ${BRANDS()[brand].name} has no venue now.`;
}

async function aiVenue(guildId, brand, userId) {
    const ai = require('../utils/ai');
    if (!(await ai.ready(guildId))) return VENUES[Math.floor(Math.random() * VENUES.length)];
    const text = await ai.write({
        guildId, feature: 'venue', userId, maxTokens: 60,
        system: 'You name venues for a fun wrestling league\'s TV shows. Answer with ONLY the venue and city, like "The Thunderdome, Las Vegas". Real arenas or funny made-up ones are both fine. No quotes, nothing else.',
        prompt: `Name a venue for the next ${BRANDS()[brand].name} show.`
    });
    return clip(String(text || '').split('\n')[0].replace(/^["']|["']$/g, '').trim() || VENUES[0], 100);
}

// =================================================================== 🎙 commentary

async function commentaryPanel(interaction, notice = null) {
    requireAdmin(interaction, 'use commentary');
    const g = await S.guildRow(interaction.guildId);
    const { BOOTHS } = require('../utils/commentary');
    const embed = new EmbedBuilder().setColor(0x1F8B4C).setTitle('🎙 Commentary')
        .setDescription(['💡 _When every match on a show is recorded, the booth writes a recap. Staff check it, then it posts in the commentary channel._', '',
            ...Object.entries(BOOTHS).map(([k, b]) => `**${BRANDS()[k]?.name || k}:** ${b.names}`), '',
            `**Channel:** ${g.commentary_channel_id ? `<#${g.commentary_channel_id}>` : '_not set (📺 Channels → Commentary)_'}`,
            `**Automatic recaps:** ${g.ai_auto_commentary ? 'on' : 'off'}`].join('\n'));
    return show(interaction, withNotice({
        embeds: [embed],
        components: withHome([
            row(...Object.keys(BOOTHS).map((k) => btn(`ui:sy:cb:${k}`, `🎙 ${BRANDS()[k]?.name || k} recap now`, P))),
            row(btn('ui:sy:ct', g.ai_auto_commentary ? '⏸ Turn automatic recaps off' : '▶️ Turn automatic recaps on'), btn('ui:ch:h', '📺 Channels'), backHub())]),
        allowedMentions: NO_MENTIONS
    }, notice));
}

// =================================================================== 🏆 Grand Slam

async function grandSlamPanel(interaction, notice = null) {
    requireAdmin(interaction, 'set up the Grand Slam');
    const g = await S.guildRow(interaction.guildId);
    const { rows: titles } = await pool.query(`SELECT id, name, division FROM titles WHERE guild_id = $1 ORDER BY division, is_tag_title, name LIMIT 25`, [interaction.guildId]);
    const set = new Set((g.grand_slam_title_ids || []).map(String));
    const embed = new EmbedBuilder().setColor(0xF1C40F).setTitle('🏆 Grand Slam')
        .setDescription(['💡 _Pick the titles someone needs to have held to be a Grand Slam champion. When someone completes it, the #ANDNEW post says so and their profile shows it._', '',
            set.size ? titles.filter((t) => set.has(String(t.id))).map((t) => `🏆 ${t.name}`).join('\n') : '_No titles picked yet, so the Grand Slam is off._'].join('\n'));
    const components = [];
    if (titles.length) components.push(select('ui:sy:gss', 'Pick the Grand Slam titles…', titles.map((t) => ({ value: String(t.id), label: clip(t.name, 100), description: DIVISION_LABELS[t.division] || t.division, default: set.has(String(t.id)) })), { min: 0, max: titles.length }));
    components.push(row(backHub()));
    return show(interaction, withNotice({ embeds: [embed], components: withHome(components), allowedMentions: NO_MENTIONS }, notice));
}

// =================================================================== 🎟 card extras

async function slotOf(guildId, draftId, position) {
    const { rows } = await pool.query(
        `SELECT cdm.*, cd.division, cd.brand, cd.guild_id FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id
         WHERE cd.id = $1 AND cd.guild_id = $2 AND cdm.position = $3`, [draftId, guildId, position]);
    if (!rows[0]) throw new UserError('That match isn\'t on the card anymore.');
    return { ...rows[0], character_ids: (rows[0].character_ids || []).map(String) };
}

async function extrasPanel(interaction, draftId, position, notice = null) {
    requireAdmin(interaction, 'change the card');
    const m = await slotOf(interaction.guildId, draftId, position);
    const e = X.read(m.extras);
    const tag = MATCH_CONFIG[m.match_type]?.winnerMode === 'team';
    const { rows: titles } = await pool.query(`SELECT id, name FROM titles WHERE guild_id = $1 AND division = $2 AND is_tag_title = $3 ORDER BY name LIMIT 24`, [interaction.guildId, m.division, tag]);
    const { rows: names } = await pool.query(`SELECT id, name FROM characters WHERE id = ANY($1::bigint[])`, [m.character_ids]);
    const nm = new Map(names.map((c) => [String(c.id), c.name]));
    const current = X.line(m, titles.find((t) => String(t.id) === String(m.contender_title_id))?.name);
    const rows = [
        row(btn(`ui:cx:mn:${draftId}:${position}`, e.main ? '⭐ Main event: ON' : '⭐ Make it the main event', e.main ? G : ButtonStyle.Secondary),
            btn(`ui:cx:oc:${draftId}:${position}`, e.oc ? '📣 Open challenge: ON' : '📣 Open challenge', e.oc ? G : ButtonStyle.Secondary),
            btn(`ui:cx:st:${draftId}:${position}`, '✏️ Type a stipulation'),
            btn(`cardui:mp:${draftId}:${position}`, '✅ Done', P))
    ];
    if (titles.length) {
        rows.push(select(`ui:cx:el:${draftId}:${position}`, '🎯 Championship eliminator? (winner = #1 contender)',
            [{ value: 'none', label: 'Not an eliminator', default: !e.elim }, ...titles.map((t) => ({ value: String(t.id), label: clip(`${t.name} Eliminator`, 100), default: Boolean(e.elim) && String(m.contender_title_id) === String(t.id) }))]));
    }
    rows.push(select(`ui:cx:gr:${draftId}:${position}`, '🧑‍⚖️ Special guest referee / enforcer / manager?',
        [{ value: 'none', label: 'No special guest', default: !e.guest }, ...Object.entries(X.GUEST_ROLES).map(([k, r]) => ({ value: k, label: `${r.label}${e.guest?.role === k ? `: ${e.guest.name}` : '…'}`, emoji: r.emoji, default: e.guest?.role === k }))]));
    rows.push(select(`ui:cx:fs:${draftId}:${position}`, '😂 Fun stipulations for heated rivalries…',
        X.FUN_STIPULATIONS.slice(0, 25).map((s) => ({ value: s.slice(0, 100), label: s.slice(0, 100), default: m.stipulation === s }))));
    return show(interaction, withNotice({
        content: [`🎟 **Extras for match ${position}:** ${m.character_ids.map((id) => nm.get(id) || 'TBD').join(' vs ')}`,
            `On the card: ${current ? `**${current}**` : '_nothing extra_'}`,
            '💡 _These show where the stipulation goes, so the card looks the same. One main event per division._'].join('\n'),
        embeds: [], components: rows.slice(0, 5), allowedMentions: NO_MENTIONS
    }, notice));
}

/** Changes one slot's extras/stipulation/contender title in place. */
async function updateSlot(guildId, draftId, position, fn) {
    const m = await slotOf(guildId, draftId, position);
    if (m.match_id) throw new UserError('That match is already logged, so it can\'t be changed on the card.');
    const e = X.read(m.extras);
    const patch = { extras: e, stipulation: m.stipulation, contender_title_id: m.contender_title_id };
    await fn(patch, m);
    if (patch.extras.main) await pool.query(`UPDATE card_draft_matches SET extras = extras - 'main' WHERE draft_id = $1 AND position <> $2 AND extras ? 'main'`, [draftId, position]);
    const clean = X.clean(patch.extras);
    if (clean && !patch.contender_title_id) delete clean.elim;
    await pool.query(`UPDATE card_draft_matches SET extras = $2, stipulation = $3, contender_title_id = $4 WHERE id = $1`,
        [m.id, clean && Object.keys(clean).length ? JSON.stringify(clean) : null, patch.stipulation || null, patch.contender_title_id || null]);
    await pool.query(`UPDATE card_drafts SET updated_at = now() WHERE id = $1`, [draftId]);
}

async function setEliminator(interaction, draftId, position, value) {
    let note;
    await updateSlot(interaction.guildId, draftId, position, async (p, m) => {
        if (value === 'none') {
            if (p.extras.elim) { p.contender_title_id = null; delete p.extras.elim; }
            note = '✅ Not an eliminator.';
            return;
        }
        if (m.title_id) throw new UserError('This is already a title match. A match can be a title match or an eliminator, not both.');
        const { rows } = await pool.query(`SELECT id, name, division FROM titles WHERE id = $1 AND guild_id = $2`, [value, interaction.guildId]);
        if (!rows[0] || rows[0].division !== m.division) throw new UserError('Pick a title from this division.');
        p.contender_title_id = rows[0].id;
        p.extras.elim = true;
        note = `✅ It's now a **${rows[0].name} Eliminator**. The winner becomes #1 contender automatically.`;
    });
    return extrasPanel(interaction, draftId, position, note);
}

// =================================================================== 📣 open challenges

async function myWrestlers(guildId, discordId) {
    const { rows } = await pool.query(
        `SELECT c.id, c.name, c.division FROM characters c JOIN users u ON u.id = c.owner_id
         WHERE c.guild_id = $1 AND u.discord_id = $2 AND c.status = 'approved' ORDER BY lower(c.name)`, [guildId, discordId]);
    return rows;
}

async function challengesScreen(interaction, notice = null) {
    const guildId = interaction.guildId;
    const { rows } = await pool.query(
        `SELECT oc.*, c.name, c.division, u.discord_id AS owner, a.name AS accepter FROM open_challenges oc
         JOIN characters c ON c.id = oc.challenger_id JOIN users u ON u.id = c.owner_id LEFT JOIN characters a ON a.id = oc.accepter_id
         WHERE oc.guild_id = $1 AND oc.status IN ('open','accepted') ORDER BY oc.id DESC LIMIT 25`, [guildId]);
    const openOnes = rows.filter((r) => r.status === 'open');
    const embed = new EmbedBuilder().setColor(0xE67E22).setTitle('📣 Open challenges')
        .setDescription(['💡 _Issue an open challenge and anyone in your division can accept it. Staff approve it, then it\'s booked on the next card._', '',
            rows.length ? rows.map((r) => `${r.status === 'accepted' ? '⏳' : '📣'} **${r.name}** (${DIVISION_LABELS[r.division] || r.division})${r.status === 'accepted' ? ` vs **${r.accepter}**: waiting for staff` : ''}${r.note ? `\n> ${clip(r.note, 120)}` : ''}`).join('\n') : '_No open challenges right now._'].join('\n'));
    const components = [];
    if (openOnes.length) components.push(select('ui:oc:a', '🙋 Accept a challenge…', openOnes.map((r) => ({ value: String(r.id), label: clip(`${r.name} (${DIVISION_LABELS[r.division] || r.division})`, 100), description: clip(r.note || 'Open to anyone in the division', 100) }))));
    const mine = rows.filter((r) => r.owner === interaction.user.id && r.status === 'open');
    const btns = [btn('ui:oc:n', '📣 Issue an open challenge', G)];
    if (mine.length) btns.push(btn(`ui:oc:x:${mine[0].id}`, '↩ Withdraw mine', D));
    btns.push(btn('ui:sy:m', '🎭 Storylines'));
    components.push(row(...btns));
    return show(interaction, withNotice({ embeds: [embed], components: withHome(components), allowedMentions: NO_MENTIONS }, notice));
}

async function issueChallenge(interaction, charId) {
    const guildId = interaction.guildId;
    const mine = await myWrestlers(guildId, interaction.user.id);
    const c = mine.find((w) => String(w.id) === String(charId));
    if (!c) throw new UserError('You can only issue a challenge with your own wrestler.');
    const { rows: already } = await pool.query(`SELECT 1 FROM open_challenges WHERE challenger_id = $1 AND status IN ('open','accepted')`, [c.id]);
    if (already.length) throw new UserError(`${c.name} already has an open challenge out there.`);
    const note = field(interaction, 'note') || null;
    await pool.query(`INSERT INTO open_challenges (guild_id, challenger_id, note) VALUES ($1,$2,$3)`, [guildId, c.id, note]);
    const posted = await S.postNews(interaction.client, guildId, { embeds: [S.newsEmbed(`📣 OPEN CHALLENGE: ${c.name.toUpperCase()}`, `**${c.name}** has issued an open challenge to anyone in the ${DIVISION_LABELS[c.division] || c.division} division!${note ? `\n\n> ${note}` : ''}\n\nAccept it from 🏠 Home → 📂 More → 🎭 Storylines.`, 0xE67E22)] });
    return challengesScreen(interaction, `✅ Challenge issued for ${c.name}.${posted ? ` It was announced in <#${posted}>.` : ''}`);
}

async function acceptChallenge(interaction, challengeId, charId) {
    const guildId = interaction.guildId;
    const { rows } = await pool.query(
        `SELECT oc.*, c.name, c.division, u.discord_id AS owner FROM open_challenges oc JOIN characters c ON c.id = oc.challenger_id JOIN users u ON u.id = c.owner_id
         WHERE oc.id = $1 AND oc.guild_id = $2`, [challengeId, guildId]);
    const ch = rows[0];
    if (!ch || ch.status !== 'open') throw new UserError('That challenge isn\'t open anymore.');
    if (ch.owner === interaction.user.id) throw new UserError('You can\'t accept your own challenge.');
    const mine = (await myWrestlers(guildId, interaction.user.id)).filter((w) => w.division === ch.division);
    const w = mine.find((x) => String(x.id) === String(charId));
    if (!w) throw new UserError(`Only ${DIVISION_LABELS[ch.division] || ch.division} wrestlers can accept this one.`);
    const { rowCount } = await pool.query(`UPDATE open_challenges SET status = 'accepted', accepter_id = $2 WHERE id = $1 AND status = 'open'`, [ch.id, w.id]);
    if (!rowCount) throw new UserError('Someone else just accepted it.');
    // staff approve it in the approval channel
    const g = await S.guildRow(guildId);
    const chId = g.pending_channel_id || g.admin_channel_id;
    if (chId) {
        const channel = await interaction.client.channels.fetch(chId).catch(() => null);
        if (channel?.send) {
            const msg = await channel.send(await approvalPayload(guildId, ch.id)).catch(() => null);
            if (msg) await pool.query(`UPDATE open_challenges SET approval_channel_id = $2, approval_message_id = $3 WHERE id = $1`, [ch.id, chId, msg.id]);
        }
    }
    return challengesScreen(interaction, `✅ **${w.name}** accepted **${ch.name}**'s open challenge! Staff will approve it and book it on the next card.`);
}

async function challengeRow(guildId, id) {
    const { rows } = await pool.query(
        `SELECT oc.*, c.name, c.division, cu.discord_id AS owner, a.name AS accepter, au.discord_id AS accepter_owner
         FROM open_challenges oc JOIN characters c ON c.id = oc.challenger_id JOIN users cu ON cu.id = c.owner_id
         LEFT JOIN characters a ON a.id = oc.accepter_id LEFT JOIN users au ON au.id = a.owner_id
         WHERE oc.id = $1 AND oc.guild_id = $2`, [id, guildId]);
    if (!rows[0]) throw new UserError('That challenge is gone.');
    return rows[0];
}

async function approvalPayload(guildId, id, notice = null) {
    const ch = await challengeRow(guildId, id);
    const { divisionsForBrand, CARD_BRANDS } = require('../utils/constants');
    const brands = Object.keys(CARD_BRANDS).filter((b) => divisionsForBrand(b).includes(ch.division));
    const embed = new EmbedBuilder().setColor(0xE67E22).setTitle('📣 Open challenge accepted')
        .setDescription([`**${ch.name}** (<@${ch.owner}>) vs **${ch.accepter}** (<@${ch.accepter_owner}>)`, `Division: ${DIVISION_LABELS[ch.division] || ch.division}`, ch.note ? `> ${ch.note}` : null].filter(Boolean).join('\n'));
    if (ch.status !== 'accepted') {
        embed.setFooter({ text: ch.status === 'booked' ? 'Approved and booked.' : ch.status === 'denied' ? 'Rejected.' : 'Withdrawn.' });
        return { content: notice, embeds: [embed], components: [], allowedMentions: NO_MENTIONS };
    }
    return {
        content: notice, embeds: [embed], allowedMentions: NO_MENTIONS,
        components: [row(...brands.map((b) => btn(`ui:oc:ok:${ch.id}:${b}`, `✅ Book it on ${CARD_BRANDS[b].name}`, G)), btn(`ui:oc:no:${ch.id}`, '❌ Reject', D))]
    };
}

async function approveChallenge(interaction, id, brand) {
    requireAdmin(interaction, 'approve open challenges');
    const guildId = interaction.guildId;
    const ch = await challengeRow(guildId, id);
    if (ch.status !== 'accepted') throw new UserError('That challenge was already handled.');
    const svc = require('../utils/cardService');
    const r = await svc.addMatchToCard(guildId, brand, { matchType: 'singles', characterIds: [String(ch.challenger_id), String(ch.accepter_id)], createdBy: interaction.user.id, allowTwice: true });
    const { rows: d } = await pool.query(`SELECT id FROM card_drafts WHERE guild_id = $1 AND brand = $2 AND division = $3`, [guildId, brand, r.division]);
    if (d[0]) await updateSlot(guildId, d[0].id, r.number, async (p) => { p.extras.oc = true; });
    await pool.query(`UPDATE open_challenges SET status = 'booked', decided_by = $2, decided_at = now() WHERE id = $1`, [id, interaction.user.id]);
    const where = `${svc.brandLabel(brand)} (${svc.divisionLabel(r.division)} match ${r.number})`;
    for (const u of [ch.owner, ch.accepter_owner]) await interaction.client.users.fetch(u).then((x) => x.send(`📣 Your open challenge match is booked: **${ch.name} vs ${ch.accepter}** on ${where}.`)).catch(() => {});
    return `✅ Booked on ${where} as an Open Challenge.${r.warnings?.length ? `\n${r.warnings.join('\n')}` : ''}`;
}

// =================================================================== picker hand-off (from hub.js)

const PICK_PURPOSES = {
    sa1: { title: '💥 Angle: who did it?', back: () => 'ui:sy:a:0' },
    sa2: { title: '💥 Angle: who did it happen to?', back: () => 'ui:sy:a:0' },
    stn: { title: '🔄 Who is turning?', back: () => 'ui:sy:h' },
    sfn: { title: '⚖️ Fine or suspend who?', back: () => 'ui:sy:h' },
    sbt: { title: '💰 Put a bounty on who?', back: () => 'ui:sy:b' },
    sbc: { title: '💰 Who claimed the bounty?', back: (a) => `ui:sy:bv:${a}` },
    sij: { title: '🤕 Injury storylines for who?', back: () => 'ui:sy:i' },
    cxg: { title: '🧑‍⚖️ Who is the special guest?', back: (a) => `ui:cx:v:${String(a).split('.').slice(0, 2).join(':')}` }
};

async function onPick(interaction, purpose, arg, id) {
    requireAdmin(interaction, 'do that');
    if (purpose === 'sa1') { const [type, matchId] = String(arg).split('.'); return picker(interaction, 'sa2', `${type}.${matchId}.${id}`); }
    if (purpose === 'sa2') { const [type, matchId, a] = String(arg).split('.'); return angleForm(interaction, type, matchId, a, id); }
    if (purpose === 'stn') return turnPanel(interaction, id);
    if (purpose === 'sfn') return finePanel(interaction, id);
    if (purpose === 'sbt') {
        const c = await char(interaction.guildId, id);
        return show(interaction, { content: `💰 Bounty on **${c.name}**. What does the winner get?`, embeds: [], components: withHome([select(`ui:sy:br:${c.id}`, 'Pick the reward…', Object.entries(S.REWARDS).map(([value, r]) => ({ value, label: r.label, emoji: r.emoji }))), row(btn('ui:sy:b', '◀ Bounties'))]), allowedMentions: NO_MENTIONS });
    }
    if (purpose === 'sbc') {
        let note;
        try { note = await bountyClaim(interaction.client, interaction.guildId, arg, id, interaction.user.id); } catch (e) { if (!(e instanceof UserError)) throw e; note = `⚠️ ${e.message}`; }
        return bountyList(interaction, note);
    }
    if (purpose === 'sij') return injuryOptPanel(interaction, id);
    if (purpose === 'cxg') {
        const [draftId, position, role] = String(arg).split('.');
        const c = await char(interaction.guildId, id);
        let note = `✅ ${X.GUEST_ROLES[role]?.label || 'Special guest'}: **${c.name}**.`;
        try {
            await updateSlot(interaction.guildId, draftId, Number(position), async (p, m) => {
                if (m.character_ids.includes(String(c.id))) throw new UserError(`${c.name} is in this match, so they can't also be the ${X.GUEST_ROLES[role]?.label.toLowerCase() || 'guest'}.`);
                p.extras.guest = { role, id: String(c.id), name: c.name };
            });
        } catch (e) { if (!(e instanceof UserError)) throw e; note = `⚠️ ${e.message}`; }
        return extrasPanel(interaction, draftId, Number(position), note);
    }
    throw new UserError('That button is from an older version. Run `/fnlw` again.');
}

// =================================================================== router

async function handle(interaction, parts) {
    const [, kind, a, b, c, d] = parts;
    const v = interaction.values?.[0];
    const guildId = interaction.guildId;
    const isModal = interaction.isModalSubmit?.();

    if (kind === 'cx') {
        requireAdmin(interaction, 'change the card');
        const pos = Number(c);
        if (a === 'v') return extrasPanel(interaction, b, pos);
        if (a === 'mn' || a === 'oc') {
            let on;
            await updateSlot(guildId, b, pos, async (p) => { const k = a === 'mn' ? 'main' : 'oc'; on = !p.extras[k]; if (on) p.extras[k] = true; else delete p.extras[k]; });
            return extrasPanel(interaction, b, pos, a === 'mn' ? (on ? '✅ ⭐ This is the main event of its division now.' : '✅ Not the main event.') : (on ? '✅ 📣 Marked as an open challenge.' : '✅ Not an open challenge.'));
        }
        if (a === 'st' && !isModal) {
            const m = await slotOf(guildId, b, pos);
            return interaction.showModal(modal(`ui:cx:st:${b}:${pos}`, 'Stipulation', [{ id: 'stip', label: 'Stipulation (empty = none)', max: 40, value: m.stipulation, placeholder: 'e.g. Loser Wears a Tutu' }]));
        }
        if (a === 'st') {
            const text = field(interaction, 'stip');
            await updateSlot(guildId, b, pos, async (p) => { p.stipulation = text || null; });
            return extrasPanel(interaction, b, pos, text ? `✅ Stipulation: **${text}**.` : '✅ No stipulation.');
        }
        if (a === 'fs') { await updateSlot(guildId, b, pos, async (p) => { p.stipulation = clip(v, 40); }); return extrasPanel(interaction, b, pos, `✅ Stipulation: **${clip(v, 40)}**.`); }
        if (a === 'el') return setEliminator(interaction, b, pos, v);
        if (a === 'gr') {
            if (v === 'none') { await updateSlot(guildId, b, pos, async (p) => { delete p.extras.guest; }); return extrasPanel(interaction, b, pos, '✅ No special guest.'); }
            if (!X.GUEST_ROLES[v]) throw new UserError('That menu is from an older version.');
            return picker(interaction, 'cxg', `${b}.${pos}.${v}`);
        }
    }

    if (kind === 'oc') {
        if (a === 'h') return challengesScreen(interaction);
        if (a === 'n') {
            const mine = await myWrestlers(guildId, interaction.user.id);
            if (!mine.length) return challengesScreen(interaction, '⚠️ You need an approved wrestler to issue a challenge.');
            if (mine.length === 1) return interaction.showModal(modal(`ui:oc:nm:${mine[0].id}`, `Open challenge: ${mine[0].name}`, [{ id: 'note', label: 'Anything to say? (optional)', long: true, max: 300, placeholder: 'Anybody. Anytime. I\'ll be waiting.' }]));
            return show(interaction, { content: '📣 Who is issuing the challenge?', embeds: [], components: withHome([select('ui:oc:w', 'Pick your wrestler', mine.map((w) => ({ value: String(w.id), label: clip(w.name, 100), description: DIVISION_LABELS[w.division] || w.division }))), row(btn('ui:oc:h', '◀ Back'))]) });
        }
        if (a === 'w') {
            const w = (await myWrestlers(guildId, interaction.user.id)).find((x) => String(x.id) === String(v));
            if (!w) throw new UserError('Pick one of your own wrestlers.');
            return interaction.showModal(modal(`ui:oc:nm:${w.id}`, `Open challenge: ${w.name}`, [{ id: 'note', label: 'Anything to say? (optional)', long: true, max: 300 }]));
        }
        if (a === 'nm') return issueChallenge(interaction, b);
        if (a === 'a' || a === 'aw') {
            const challengeId = a === 'a' ? v : b;
            const ch = await challengeRow(guildId, challengeId);
            if (a === 'aw') return acceptChallenge(interaction, challengeId, v);
            const mine = (await myWrestlers(guildId, interaction.user.id)).filter((w) => w.division === ch.division);
            if (!mine.length) return challengesScreen(interaction, `⚠️ You need an approved ${DIVISION_LABELS[ch.division] || ch.division} wrestler to accept this one.`);
            if (mine.length === 1) return acceptChallenge(interaction, challengeId, mine[0].id);
            return show(interaction, { content: `🙋 Who accepts **${ch.name}**'s challenge?`, embeds: [], components: withHome([select(`ui:oc:aw:${challengeId}`, 'Pick your wrestler', mine.map((w) => ({ value: String(w.id), label: clip(w.name, 100) }))), row(btn('ui:oc:h', '◀ Back'))]), allowedMentions: NO_MENTIONS });
        }
        if (a === 'x') {
            const ch = await challengeRow(guildId, b);
            if (ch.owner !== interaction.user.id && !isAdmin(interaction)) throw new UserError('Only the wrestler\'s player can withdraw it.');
            await pool.query(`UPDATE open_challenges SET status = 'withdrawn', decided_at = now() WHERE id = $1 AND status = 'open'`, [ch.id]);
            return challengesScreen(interaction, '✅ Challenge withdrawn.');
        }
        if (a === 'ok' || a === 'no') {
            requireAdmin(interaction, 'approve open challenges');
            const fromPost = !onPrivateMessage(interaction) && interaction.message;
            let note;
            try {
                if (a === 'ok') note = await approveChallenge(interaction, b, c);
                else {
                    const ch = await challengeRow(guildId, b);
                    if (ch.status !== 'accepted') throw new UserError('That challenge was already handled.');
                    await pool.query(`UPDATE open_challenges SET status = 'denied', decided_by = $2, decided_at = now() WHERE id = $1`, [b, interaction.user.id]);
                    for (const u of [ch.owner, ch.accepter_owner]) await interaction.client.users.fetch(u).then((x) => x.send(`❌ Staff didn't approve the open challenge match **${ch.name} vs ${ch.accepter}**.`)).catch(() => {});
                    note = '✅ Rejected. Both players were told.';
                }
            } catch (e) { if (!(e instanceof UserError)) throw e; return respond(interaction, { content: `⚠️ ${e.message}`, flags: EPHEMERAL }); }
            const payload = await approvalPayload(guildId, b, `${note.split('\n')[0]} _(by <@${interaction.user.id}>)_`);
            if (fromPost) return interaction.update(payload);
            return respond(interaction, { content: note, flags: EPHEMERAL });
        }
    }

    if (kind === 'sy') {
        if (a === 'm') return membersScreen(interaction);
        requireAdmin(interaction, 'use the story tools');
        if (a === 'h') return hub(interaction);
        // 💥 angles
        if (a === 'a') return angleStart(interaction, b || '0');
        if (a === 'at') return picker(interaction, 'sa1', `${v}.${b || '0'}`);
        if (a === 'am') return angleSave(interaction, b, c, d, parts[6]);
        // 🔄 turns
        if (a === 't') return picker(interaction, 'stn');
        if (a === 'tw') {
            const ch = await char(guildId, b);
            return interaction.showModal(modal(`ui:sy:tm:${ch.id}:${c}`, `${S.ALIGN[c]?.emoji || ''} Turn ${ch.name} ${c}`, [{ id: 'reason', label: 'What happened? (optional, goes in the post)', long: true, max: 300 }]));
        }
        if (a === 'tm') {
            if (!S.ALIGN[c]) throw new UserError('That form is from an older version.');
            const ch = await char(guildId, b);
            const posted = await doTurn(guildId, ch, c, field(interaction, 'reason') || null, interaction.user.id, { client: interaction.client });
            return hub(interaction, [`✅ ${S.ALIGN[c].emoji} ${ch.name} is now ${c}. Commentary will react in the next recap.`, S.postedNote(posted)].join('\n'));
        }
        // ⚖️ fines
        if (a === 'f') return picker(interaction, 'sfn');
        if (a === 'fk') {
            const ch = await char(guildId, b);
            return interaction.showModal(modal(`ui:sy:fm:${ch.id}:${c}`, c === 'fine' ? `💸 Fine ${ch.name}` : `🚫 Suspend ${ch.name}`, [
                { id: 'amount', label: c === 'fine' ? 'How much? (optional, e.g. $5,000)' : 'How long? (optional, e.g. 2 weeks)', max: 40 },
                { id: 'reason', label: 'What for? (optional)', long: true, max: 300 }]));
        }
        if (a === 'fm') { if (!['fine', 'suspension'].includes(c)) throw new UserError('That form is from an older version.'); return fineSave(interaction, b, c); }
        // 💰 bounties
        if (a === 'b') return bountyList(interaction);
        if (a === 'bo') return bountyView(interaction, v);
        if (a === 'bv') return bountyView(interaction, b);
        if (a === 'br') return interaction.showModal(modal(`ui:sy:bm:${b}:${v}`, `${S.REWARDS[v]?.emoji || '💰'} ${S.REWARDS[v]?.label || 'Bounty'}`, [{ id: 'reward', label: 'Details (optional)', max: 150, placeholder: v === 'funny' ? 'Loser has to call them "sir" for a month' : 'Anything the winner should know' }]));
        if (a === 'bm') return bountyCreate(interaction, b, c);
        if (a === 'bx') {
            const bo = await getBounty(guildId, b);
            await pool.query(`UPDATE bounties SET status = 'cancelled', closed_at = now() WHERE id = $1 AND status = 'open'`, [bo.id]);
            return bountyList(interaction, `✅ The bounty on ${bo.name} was cancelled.`);
        }
        if (a === 'bw') {
            // from the staff-channel prompt after someone beat a bounty target
            let note;
            try { note = await bountyClaim(interaction.client, guildId, b, c, interaction.user.id); } catch (e) { if (!(e instanceof UserError)) throw e; note = `⚠️ ${e.message}`; }
            if (!onPrivateMessage(interaction) && interaction.message) return interaction.update({ content: `${note} _(by <@${interaction.user.id}>)_`, components: [], allowedMentions: NO_MENTIONS });
            return bountyList(interaction, note);
        }
        // 🤕 injury storylines
        if (a === 'i') return injuryOptList(interaction);
        if (a === 'iw') return injuryOptPanel(interaction, b, await setInjuryOpt(guildId, b, c === 'on', interaction.user.id));
        // 🎞 Previously on…
        if (a === 'hp') return hypeList(interaction);
        if (a === 'hf') {
            const facts = await hypeFacts(guildId, v);
            return open(interaction, async () => {
                await require('../utils/ai').requireReady(guildId);
                const D = require('../utils/aiDrafts');
                const draft = await D.createDraft(guildId, { kind: 'previously', voice: 'previously', facts, ref: `feud:${v}`, createdBy: interaction.user.id });
                const p = await D.staffPayload(draft, '🎞 Here\'s the hype package. Check it, then ✅ Post.');
                return { ...p, components: [...(p.components || []), row(backHub())].slice(0, 5) };
            }, { backRows: [row(backHub())] });
        }
        // 🏟 venues
        if (a === 'v') return venuePanel(interaction);
        if (a === 'vb') return venueBrand(interaction, b);
        if (a === 'vs') return venuePanel(interaction, await setVenue(guildId, b, v, interaction.user.id));
        if (a === 'vc') return venuePanel(interaction, await setVenue(guildId, b, null, interaction.user.id));
        if (a === 'vt' && !isModal) return interaction.showModal(modal(`ui:sy:vt:${b}`, `🏟 ${BRANDS()[b]?.name || ''} venue`, [{ id: 'venue', label: 'Venue and city', required: true, max: 100, placeholder: 'The Thunderdome, Las Vegas' }]));
        if (a === 'vt') return venuePanel(interaction, await setVenue(guildId, b, field(interaction, 'venue'), interaction.user.id));
        if (a === 'va') return open(interaction, async () => { await setVenue(guildId, b, await aiVenue(guildId, b, interaction.user.id), interaction.user.id); return venueBrandPayload(guildId, b); });
        // 🎙 commentary
        if (a === 'cm') return commentaryPanel(interaction);
        if (a === 'ct') {
            await pool.query(`UPDATE guilds SET ai_auto_commentary = NOT ai_auto_commentary WHERE guild_id = $1`, [guildId]);
            return commentaryPanel(interaction, '✅ Saved.');
        }
        if (a === 'cb') {
            return open(interaction, async () => {
                await require('../utils/ai').requireReady(guildId);
                const draft = await require('../utils/commentary').makeDraft(guildId, b, { createdBy: interaction.user.id });
                if (!draft) throw new UserError(`There are no recorded matches on the ${BRANDS()[b]?.name || b} card yet.`);
                const p = await require('../utils/aiDrafts').staffPayload(draft, '🎙 Here\'s the commentary recap. Check it, then ✅ Post.');
                return { ...p, components: [...(p.components || []), row(btn('ui:sy:cm', '◀ Commentary'))].slice(0, 5) };
            }, { backRows: [row(btn('ui:sy:cm', '◀ Commentary'))] });
        }
        // 🏆 Grand Slam
        if (a === 'gs') return grandSlamPanel(interaction);
        if (a === 'gss') {
            const picked = (interaction.values || []).map(String);
            await pool.query(`UPDATE guilds SET grand_slam_title_ids = $2::bigint[] WHERE guild_id = $1`, [guildId, picked.length ? picked : null]);
            return grandSlamPanel(interaction, picked.length ? `✅ The Grand Slam is ${picked.length} title${picked.length === 1 ? '' : 's'}.` : '✅ The Grand Slam is off.');
        }
        // 📣 #ANDSTILL (from the staff-channel prompt)
        if (a === 'as' || a === 'ax') {
            let note;
            if (a === 'as') {
                const chId = await require('../utils/titlePosts').postAndStill(interaction.client, guildId, b);
                note = chId ? `✅ #ANDSTILL posted in <#${chId}>.` : '⚠️ No news channel is set (📺 Channels → News & announcements).';
            } else note = '✖ Skipped. No #ANDSTILL post.';
            if (!onPrivateMessage(interaction) && interaction.message) return interaction.update({ content: `${note} _(by <@${interaction.user.id}>)_`, components: [], allowedMentions: NO_MENTIONS });
            return respond(interaction, { content: note, flags: EPHEMERAL });
        }
    }
    throw new UserError('That button is from an older version. Run `/fnlw` again.');
}

async function venueBrandPayload(guildId, brand) {
    const { rows } = await pool.query(`SELECT venue FROM card_shows WHERE guild_id = $1 AND brand = $2`, [guildId, brand]);
    const venue = rows[0]?.venue;
    return {
        content: `🎲 Lil Jimmy picked: **${venue || 'nothing'}** for ${BRANDS()[brand].name}. Press 🎲 again for another one.`,
        components: withHome([row(btn(`ui:sy:va:${brand}`, '🎲 Another one'), btn(`ui:sy:vb:${brand}`, '✏️ Pick or type instead'), btn('ui:sy:v', '◀ Venues'))])
    };
}

module.exports = { KINDS, handle, onPick, PICK_PURPOSES, hub, membersScreen, bountyClaim, setInjuryOpt, doTurn, VENUES };
