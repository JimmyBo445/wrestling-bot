// 3.22: AI screens.
//   ui:ai:*   staff settings (🛠 Admin panel → 🤖 AI & Lil Jimmy)
//   ui:aim:*  their forms
//   ui:aid:*  draft buttons (✅ Post · 🔄 Try again · 🔁 other voice · ✏️ Edit · ✖ Skip)
//   ui:cu:*   🗞 Catch me up (everyone)

const { EmbedBuilder, ActionRowBuilder, ChannelSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { pool } = require('../db/pool');
const { requireAdmin, isAdmin, EPHEMERAL } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { btn, row, clip, open, withNotice, NOPING, ButtonStyle } = require('../utils/panelKit');
const ai = require('../utils/ai');
const drafts = require('../utils/aiDrafts');
const { DEFAULT_LORE, VOICES, systemFor } = require('../utils/aiVoices');

const KINDS = ['ai', 'aim', 'aid', 'cu'];
const P = ButtonStyle.Primary, S = ButtonStyle.Secondary, G = ButtonStyle.Success, D = ButtonStyle.Danger;
const CATCHUP_PER_DAY = 5;
const PERIODS = [[1, 'Last day'], [3, '3 days'], [7, 'Week'], [14, '2 weeks'], [30, 'Month']];

const AUTO = [
    ['card', 'ai_auto_card', '📋 Card posted'],
    ['titles', 'ai_auto_titles', '🏆 Title changes & upsets'],
    ['question', 'ai_auto_question', '💬 After-show question'],
    ['wotw', 'ai_auto_wotw', '🏅 Wrestler of the Week']
];

function modal(id, title, inputs) {
    const m = new ModalBuilder().setCustomId(id).setTitle(clip(title, 45));
    m.addComponents(...inputs.map((i) => {
        const t = new TextInputBuilder().setCustomId(i.id).setLabel(clip(i.label, 45))
            .setStyle(i.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(i.required !== false).setMaxLength(i.max || 100);
        if (i.placeholder) t.setPlaceholder(clip(i.placeholder, 100));
        if (i.value) t.setValue(String(i.value).slice(0, i.max || 100));
        return new ActionRowBuilder().addComponents(t);
    }));
    return m;
}
const field = (interaction, k) => { try { return String(interaction.fields.getTextInputValue(k) ?? '').trim(); } catch (_) { return ''; } };
const money = (n) => `$${Number(n).toFixed(2)}`;
/** 3.22.1: only the server owner sees and changes the AI budget. */
const isOwner = (interaction) => Boolean(interaction.guild?.ownerId) && interaction.guild.ownerId === interaction.user.id;
function requireOwner(interaction) {
    if (!isOwner(interaction)) throw new UserError('Only the server owner can see or change the AI budget.');
}

async function guild(guildId) {
    const { rows } = await pool.query(`SELECT * FROM guilds WHERE guild_id = $1`, [guildId]);
    return rows[0] || {};
}

// ------------------------------------------------------------------------- staff settings

async function settingsPanel(interaction, notice = null) {
    requireAdmin(interaction, 'change the AI settings');
    return open(interaction, async () => {
        const g = await guild(interaction.guildId);
        const s = await ai.spend(interaction.guildId);
        const owner = isOwner(interaction);
        const ch = (id, none) => (id ? `<#${id}>` : none);
        const status = !ai.configured() ? '⚠️ **Not set up yet.** The bot owner adds an `ANTHROPIC_API_KEY` variable on Railway, then everything here turns on.'
            : s.paused ? '⏸ **Paused** by staff. Nothing AI runs until you press ▶ Resume.'
                : s.spent >= s.cap ? (owner ? `🛑 **Monthly budget used** (${money(s.spent)} of ${money(s.cap)}). AI rests until the 1st.` : '🛑 **Resting until the 1st.**')
                    : '✅ **Ready.**';
        const embed = new EmbedBuilder().setColor(VOICES.gm.color).setTitle('🤖 AI & Lil Jimmy').setDescription([
            status,
            owner ? `💵 **This month:** ${money(s.spent)} of ${money(s.cap)} (${s.calls} AI call${s.calls === 1 ? '' : 's'}) · _only you (the server owner) see this_` : null,
            '',
            `👔 **Lil Jimmy posts in:** ${ch(g.ai_gm_channel_id, '_not set_')}`,
            `🚨 **Breaking News posts in:** ${ch(g.ai_news_channel_id, g.ai_gm_channel_id ? 'Lil Jimmy\'s channel' : '_not set_')}`,
            `📝 **Drafts for staff go to:** ${ch(g.admin_channel_id, '_not set (📺 Channels → Staff reminders & bot alerts)_')}`,
            '',
            '**Everything the AI writes is a draft first.** Staff press ✅ Post, 🔄 Try again, ✏️ Edit or ✖ Skip. Nothing goes out on its own.',
            '',
            '**Automatic drafts** (sent to the staff channel to approve):',
            ...AUTO.map(([, col, label]) => `${g[col] ? '🟢' : '⚪'} ${label}`)
        ].filter((x) => x !== null).join('\n'));
        return withNotice({
            embeds: [embed],
            components: [
                row(btn('ui:ai:say', '📣 Lil Jimmy says…', P), btn('ui:ai:news', '🚨 Breaking news…', P), btn('ui:ai:lore', '📜 League lore')),
                row(...[btn('ui:ai:ch:gm', '👔 Lil Jimmy\'s channel'), btn('ui:ai:ch:news', '🚨 News channel'), owner ? btn('ui:ai:cap', `💵 Monthly cap: ${money(s.cap)}`) : null,
                    g.ai_paused ? btn('ui:ai:pause:off', '▶ Resume AI', G) : btn('ui:ai:pause:on', '⏸ Pause AI', D)].filter(Boolean)),
                row(...AUTO.map(([key, col, label]) => btn(`ui:ai:auto:${key}`, `${label}: ${g[col] ? 'on' : 'off'}`, g[col] ? G : S))),
                row(btn('ui:ad:h', '◀ Admin panel'), btn('ui:h:home', '🏠 Home'))
            ]
        }, notice);
    });
}

async function channelScreen(interaction, which) {
    requireAdmin(interaction, 'change the AI settings');
    const label = which === 'gm' ? '👔 Lil Jimmy' : '🚨 Breaking News';
    const menu = new ChannelSelectMenuBuilder().setCustomId(`ui:ai:chs:${which}`).setPlaceholder(`Where ${label} posts`).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    return open(interaction, async () => ({
        embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle(`📺 ${label}'s channel`).setDescription(`Pick the channel below. It's saved as soon as you pick it.${which === 'news' ? '\nTurn it off to post Breaking News in Lil Jimmy\'s channel.' : ''}`)],
        components: [new ActionRowBuilder().addComponents(menu), row(btn('ui:ai:h', '◀ Back'), btn(`ui:ai:choff:${which}`, '🔕 Turn this off', D))]
    }));
}

async function handleSettings(interaction, a, b) {
    const gid = interaction.guildId;
    if (a === 'h') return settingsPanel(interaction);
    requireAdmin(interaction, 'change the AI settings');
    if (a === 'ch') return channelScreen(interaction, b);
    if (a === 'chs' || a === 'choff') {
        const col = b === 'news' ? 'ai_news_channel_id' : 'ai_gm_channel_id';
        const id = a === 'chs' ? interaction.values?.[0] : null;
        await pool.query(`UPDATE guilds SET ${col} = $2 WHERE guild_id = $1`, [gid, id || null]);
        return settingsPanel(interaction, id ? `✅ Saved: <#${id}>.` : '✅ Turned off.');
    }
    if (a === 'pause') {
        await pool.query(`UPDATE guilds SET ai_paused = $2 WHERE guild_id = $1`, [gid, b === 'on']);
        return settingsPanel(interaction, b === 'on' ? '⏸ AI paused. Nothing AI runs until you resume it.' : '▶ AI is back on.');
    }
    if (a === 'auto') {
        const item = AUTO.find(([k]) => k === b);
        if (!item) throw new UserError('That button is from an older version.');
        await pool.query(`UPDATE guilds SET ${item[1]} = NOT ${item[1]} WHERE guild_id = $1`, [gid]);
        return settingsPanel(interaction);
    }
    if (a === 'cap') {
        requireOwner(interaction);
        const s = await ai.spend(gid);
        return interaction.showModal(modal('ui:aim:cap', 'Monthly AI budget', [{ id: 'cap', label: 'Dollars per month (0 to 100)', value: String(s.cap), max: 6 }]));
    }
    if (a === 'lore') {
        const g = await guild(gid);
        return interaction.showModal(modal('ui:aim:lore', 'League lore', [{ id: 'lore', label: 'History every AI character knows', long: true, max: 4000, value: g.ai_lore || DEFAULT_LORE, placeholder: 'Legends, famous teams, classic moments, running jokes…' }]));
    }
    if (a === 'say') return interaction.showModal(modal('ui:aim:say', '📣 Lil Jimmy says…', [{ id: 'what', label: 'What should Lil Jimmy announce?', long: true, max: 1500, placeholder: 'e.g. Roman Reigns gets a US title shot next Friday. No DQ.' }]));
    if (a === 'news') return interaction.showModal(modal('ui:aim:news', '🚨 Breaking news', [{ id: 'what', label: 'What happened?', long: true, max: 1500, placeholder: 'e.g. Cody Rhodes has been suspended for a week by Lil Jimmy.' }]));
    throw new UserError('That button is from an older version.');
}

async function handleForms(interaction, a, b) {
    const gid = interaction.guildId;
    requireAdmin(interaction, 'use the AI tools');
    if (a === 'cap') {
        requireOwner(interaction);
        const n = Number(field(interaction, 'cap').replace(/[$,\s]/g, ''));
        if (!Number.isFinite(n) || n < 0 || n > 100) return settingsPanel(interaction, '⚠️ Type a number from 0 to 100.');
        await pool.query(`UPDATE guilds SET ai_cap_usd = $2 WHERE guild_id = $1`, [gid, Math.round(n * 100) / 100]);
        return settingsPanel(interaction, `✅ Monthly AI budget set to ${money(n)}.`);
    }
    if (a === 'lore') {
        const t = field(interaction, 'lore');
        await pool.query(`UPDATE guilds SET ai_lore = $2 WHERE guild_id = $1`, [gid, t || null]);
        return settingsPanel(interaction, '✅ League lore saved. Every AI character knows it now.');
    }
    if (a === 'say' || a === 'news') {
        const what = field(interaction, 'what');
        return open(interaction, async () => {
            const d = await drafts.createDraft(gid, { kind: a === 'say' ? 'announce' : 'news', facts: what, createdBy: interaction.user.id });
            const p = await drafts.staffPayload(d, 'Here\'s the draft. Only you see this.');
            p.components.push(row(btn('ui:ai:h', '◀ AI & Lil Jimmy')));
            return p;
        }, { backRows: [row(btn('ui:ai:h', '◀ AI & Lil Jimmy'))] });
    }
    if (a === 'ed') { // edited draft text
        await interaction.deferUpdate();
        let notice = '✏️ Saved your edit. Press ✅ Post when it looks right.';
        let d;
        try { d = await drafts.editDraft(gid, b, field(interaction, 'body')); } catch (e) {
            if (!(e instanceof UserError)) throw e;
            notice = `⚠️ ${e.message}`;
            d = await drafts.getDraft(gid, b);
        }
        return interaction.editReply(await draftView(d, notice, interaction));
    }
    throw new UserError('That form is from an older version.');
}

// ------------------------------------------------------------------------- draft buttons

/** The draft view, keeping a "back" button when it's a private screen. */
async function draftView(d, notice, interaction) {
    const p = await drafts.staffPayload(d, notice);
    const f = interaction.message?.flags;
    const priv = typeof f === 'number' ? Boolean(f & EPHEMERAL) : Boolean(f?.has?.(EPHEMERAL));
    if (priv || !d.staff_message_id) p.components.push(row(btn('ui:ai:h', '◀ AI & Lil Jimmy')));
    return p;
}

async function handleDraft(interaction, a, id) {
    requireAdmin(interaction, 'handle AI drafts');
    const gid = interaction.guildId;
    if (a === 'e') {
        const d = await drafts.getDraft(gid, id);
        if (d.status !== 'pending') throw new UserError('That draft is already done.');
        return interaction.showModal(modal(`ui:aim:ed:${d.id}`, 'Edit the draft', [{ id: 'body', label: 'Text', long: true, max: 3900, value: d.body }]));
    }
    await interaction.deferUpdate();
    let d, notice = null;
    try {
        if (a === 'p') { d = await drafts.postDraft(interaction.client, gid, id, interaction.user.id); notice = `✅ Posted in <#${d.posted_channel_id}>.`; }
        else if (a === 'r') { d = await drafts.retryDraft(gid, id, interaction.user.id); notice = '🔄 Here\'s a new version.'; }
        else if (a === 'v') { d = await drafts.retryDraft(gid, id, interaction.user.id, { switchVoice: true }); notice = '🔁 Rewritten in the other voice.'; }
        else if (a === 'x') { d = await drafts.skipDraft(gid, id, interaction.user.id); }
        else throw new UserError('That button is from an older version.');
    } catch (e) {
        if (!(e instanceof UserError)) throw e;
        d = await drafts.getDraft(gid, id);
        notice = `⚠️ ${e.message}`;
    }
    return interaction.editReply(await draftView(d, notice, interaction));
}

// ------------------------------------------------------------------------- 🗞 Catch me up

const cache = new Map(); // `${guild}:${days}` → { at, text, n }
const CACHE_MS = 30 * 60 * 1000;

function periodRow(current = null) {
    return row(...PERIODS.map(([d, label]) => btn(`ui:cu:d:${d}`, label, d === current ? P : S)));
}

async function catchUp(interaction, a, b) {
    if (a === 'h') {
        return open(interaction, async () => ({
            embeds: [new EmbedBuilder().setColor(VOICES.recap.color).setTitle('🗞 Catch me up').setDescription('Been away? Pick how far back to go and I\'ll catch you up on title changes, big results, streaks and feuds.\n\nOnly you see this.')],
            components: [periodRow(), row(btn('ui:h:home', '🏠 Home'))]
        }));
    }
    const days = PERIODS.find(([d]) => String(d) === String(b))?.[0];
    if (!days) throw new UserError('That button is from an older version.');
    return open(interaction, async () => {
        const gid = interaction.guildId;
        const key = `${gid}:${days}`;
        const hit = cache.get(key);
        let text, n;
        if (hit && Date.now() - hit.at < CACHE_MS) ({ text, n } = hit);
        else {
            const D = require('../utils/leagueDigest');
            const facts = await D.catchUpFacts(gid, days);
            n = facts.matches;
            if (!n) text = `😴 A quiet stretch: no matches were logged in the last ${days === 1 ? 'day' : `${days} days`}. Try a longer period.`;
            else {
                if (!isAdmin(interaction) && (await ai.usedToday(gid, interaction.user.id, 'catchup')) >= CATCHUP_PER_DAY) {
                    throw new UserError(`You've used Catch me up ${CATCHUP_PER_DAY} times today. Try again tomorrow!`);
                }
                const g = await guild(gid);
                text = await ai.write({ guildId: gid, feature: 'catchup', userId: interaction.user.id, system: systemFor('recap', g.ai_lore), prompt: `Catch this member up on FNLW.\n\n${facts.text}`, maxTokens: 700 });
                cache.set(key, { at: Date.now(), text, n });
            }
        }
        const label = PERIODS.find(([d]) => d === days)[1];
        return {
            embeds: [new EmbedBuilder().setColor(VOICES.recap.color).setTitle(`🗞 Catch me up · ${days === 1 ? 'last day' : `last ${days} days`}`).setDescription(clip(text, 4000))
                .setFooter({ text: `${n} match${n === 1 ? '' : 'es'} · ${label} · only you see this` })],
            components: [periodRow(days), row(btn('ui:h:home', '🏠 Home'))]
        };
    }, { backRows: [periodRow(days)] });
}

// ------------------------------------------------------------------------- router

async function handle(interaction, parts) {
    const [, kind, a, b] = parts;
    if (kind === 'ai') return handleSettings(interaction, a, b);
    if (kind === 'aim') return handleForms(interaction, a, b);
    if (kind === 'aid') return handleDraft(interaction, a, b);
    if (kind === 'cu') return catchUp(interaction, a, b);
    throw new UserError('That button is from an older version.');
}

module.exports = { KINDS, handle, settingsPanel, NOPING };
