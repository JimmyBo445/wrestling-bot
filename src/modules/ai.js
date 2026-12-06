// 3.22: AI screens.
//   ui:ai:*   staff settings (🛠 Staff → 🤖 AI & Lil Jimmy)
//   ui:aim:*  their forms
//   ui:aid:*  draft buttons (✅ Post · 🔄 Try again · 🔁 other voice · ✏️ Edit · ✖ Skip)
//   ui:cu:*   🗞 Catch me up (everyone)

const { EmbedBuilder, ActionRowBuilder, ChannelSelectMenuBuilder, StringSelectMenuBuilder, ChannelType, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { pool } = require('../db/pool');
const { requireAdmin, isAdmin, EPHEMERAL } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { btn, row, clip, open, withNotice, NOPING, ButtonStyle } = require('../utils/panelKit');
const ai = require('../utils/ai');
const drafts = require('../utils/aiDrafts');
const { DEFAULT_LORE, VOICES, systemFor } = require('../utils/aiVoices');

const KINDS = ['ai', 'aim', 'aid', 'cu', 'iv', 'ivm', 'so', 'som', 'mb', 'mbm', 'la', 'fx'];
const P = ButtonStyle.Primary, S = ButtonStyle.Secondary, G = ButtonStyle.Success, D = ButtonStyle.Danger;
const CATCHUP_PER_DAY = 5;
const PERIODS = [[1, 'Last day'], [3, '3 days'], [7, 'Week'], [14, '2 weeks'], [30, 'Month']];

const AUTO = [
    ['card', 'ai_auto_card', '📋 Card posted'],
    ['titles', 'ai_auto_titles', '🏆 Title changes & upsets'],
    ['question', 'ai_auto_question', '💬 After-show question'],
    ['wotw', 'ai_auto_wotw', '🏅 Wrestler of the Week'],
    ['interviews', 'ai_auto_interviews', '🎤 Interview suggestions'],
    ['dirt', 'ai_auto_dirt', '📰 Daily Dirtsheets (7pm)'],
    ['drama', 'ai_auto_drama', '🔥 Feud alerts'],
    ['weekly', 'ai_auto_weekly', '📺 FNLW Weekly (Sun 5pm)']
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

// ------------------------------------------------------------------------- staff screens

const CHANNEL_TARGETS = {
    gm: ['ai_gm_channel_id', '👔 Lil Jimmy'], news: ['ai_news_channel_id', '🚨 Breaking News'], promo: ['ai_promo_channel_id', '🎤 Promos & interviews'],
    social: ['ai_social_channel_id', '📱 Social media'], dirt: ['ai_dirt_channel_id', '📰 The Dirtsheets'],
    weekly: ['ai_weekly_channel_id', '📺 FNLW Weekly'], assistant: ['ai_assistant_channel_id', '🤖 /staffjimmy']
};

function statusLine(s, owner) {
    return !ai.configured() ? '⚠️ **Not set up yet.** The bot owner adds an `ANTHROPIC_API_KEY` variable on Railway, then everything here turns on.'
        : s.paused ? '⏸ **Paused** by staff. Nothing AI runs until you press ▶ Resume.'
            : s.spent >= s.cap ? (owner ? `🛑 **Monthly budget used** (${money(s.spent)} of ${money(s.cap)}). AI rests until the 1st.` : '🛑 **Resting until the 1st.**')
                : '✅ **Ready.**';
}

/** The main 🤖 screen: things staff do. `work` runs first (inside the screen's loading state) and its result becomes the notice. */
async function settingsPanel(interaction, notice = null, work = null) {
    requireAdmin(interaction, 'use the AI tools');
    return open(interaction, async () => {
        if (work) {
            try { notice = await work(); } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; }
        }
        const g = await guild(interaction.guildId);
        const s = await ai.spend(interaction.guildId);
        const owner = isOwner(interaction);
        const ch = (id, none = '_not set_') => (id ? `<#${id}>` : none);
        const mail = (await require('../utils/aiStudio').mailbagList(interaction.guildId)).length;
        const { rows: tips } = await pool.query(`SELECT COUNT(*) FILTER (WHERE approved)::int AS n, COUNT(*) FILTER (WHERE NOT approved)::int AS p FROM ai_dirt_tips WHERE guild_id = $1 AND used_draft_id IS NULL`, [interaction.guildId]);
        const embed = new EmbedBuilder().setColor(VOICES.gm.color).setTitle('🤖 AI & Lil Jimmy').setDescription([
            statusLine(s, owner),
            owner ? `💵 **This month:** ${money(s.spent)} of ${money(s.cap)} (${s.calls} AI call${s.calls === 1 ? '' : 's'}) · _only you (the server owner) see this_` : null,
            '',
            `👔 Lil Jimmy: ${ch(g.ai_gm_channel_id)} · 🚨 News: ${ch(g.ai_news_channel_id, g.ai_gm_channel_id ? 'Lil Jimmy\'s channel' : '_not set_')}`,
            `🎤 Promos: ${ch(g.ai_promo_channel_id)} · 📱 Social: ${ch(g.ai_social_channel_id)} · 📰 Dirtsheets: ${ch(g.ai_dirt_channel_id)}`,
            `📺 Weekly: ${ch(g.ai_weekly_channel_id, g.ai_gm_channel_id ? 'Lil Jimmy\'s channel' : '_not set_')} · 🤖 /staffjimmy: ${ch(g.ai_assistant_channel_id)}`,
            `📝 Drafts for staff: ${ch(g.admin_channel_id, '_not set (📺 Channels → Staff reminders & bot alerts)_')}`,
            '',
            g.ai_post_now ? '⚡ **Your tools post right away** (📣 💬 📰 📬). Automatic drafts still wait for ✅ Post.' : '**Nothing the AI writes goes out on its own.** Staff press ✅ Post on every draft.',
            `📬 Mailbag: **${mail}** waiting · 🗣 Rumors: **${tips[0].n}** ready${tips[0].p ? ` · **${tips[0].p}** player tip${tips[0].p === 1 ? '' : 's'} to check` : ''}`,
            '',
            '📣 **Row 1, post:** Lil Jimmy, Breaking News, a backstage scene, FNLW Weekly',
            '🎤 **Row 2, talent & storylines:** interviews, contract signings, hottest rivalries, title shot candidates',
            '📰 **Row 3, gossip & mail:** rumors, the Dirtsheets, Lil Jimmy\'s mailbag'
        ].filter((x) => x !== null).join('\n'));
        return withNotice({
            embeds: [embed],
            components: [
                // 4.1: grouped rows: 📣 post · 🎤 talent & storylines · 📰 gossip & mail · ⚙️
                row(btn('ui:ai:say', '📣 Lil Jimmy says…', P), btn('ui:ai:news', '🚨 Breaking news…', P), btn('ui:ai:seg', '🎬 Backstage segment', P), btn('ui:ai:wk', '📺 FNLW Weekly now', P)),
                row(btn('ui:ai:iv', '🎤 Interview', G), btn('ui:ai:ct', '🎟 Contract signing', G), btn('ui:ai:hot', '🔥 Storylines', G), btn('ui:ai:ts', '🏆 Title shots', G)),
                row(btn('ui:ai:tip', '🗣 Plant a rumor'), btn('ui:ai:tips', `🗂 Waiting rumors (${tips[0].n + tips[0].p})`, tips[0].p ? D : S), btn('ui:ai:dirt', '📰 Write the Dirtsheets'), btn('ui:ai:mb', `📬 Mailbag (${mail})`, mail ? D : S)),
                row(btn('ui:ai:lore', '📜 League lore'), btn('ui:ai:set', '⚙️ Settings & channels'), g.ai_paused ? btn('ui:ai:pause:off', '▶ Resume AI', G) : btn('ui:ai:pause:on', '⏸ Pause AI', D), btn('ui:ad:h', '◀ Staff'), btn('ui:h:home', '🏠 Home'))
            ]
        }, notice);
    });
}

/** ⚙️ Settings: channels, automatic drafts, budget (owner). */
async function settingsScreen(interaction, notice = null) {
    requireAdmin(interaction, 'change the AI settings');
    return open(interaction, async () => {
        const g = await guild(interaction.guildId);
        const s = await ai.spend(interaction.guildId);
        const owner = isOwner(interaction);
        const ch = (id) => (id ? `<#${id}>` : '_not set_');
        const embed = new EmbedBuilder().setColor(0x5865F2).setTitle('⚙️ AI settings').setDescription([
            '**Channels**',
            ...Object.entries(CHANNEL_TARGETS).map(([, [col, label]]) => `${label}: ${ch(g[col])}`),
            '',
            '**Automatic** (each makes a draft or a suggestion in the staff channel; nothing posts without staff):',
            ...AUTO.map(([, col, label]) => `${g[col] ? '🟢' : '⚪'} ${label}`),
            '',
            `${g.ai_post_now ? '⚡ **On:**' : '⚪ **Off:**'} 📣 Lil Jimmy says, 🚨 Breaking news, 📰 Write the Dirtsheets now and mailbag answers ${g.ai_post_now ? 'post right away (🗑 Take it down undoes it)' : 'show you a draft first'}.`
        ].join('\n'));
        const toggles = AUTO.map(([key, col, label]) => btn(`ui:ai:auto:${key}`, `${label}: ${g[col] ? 'on' : 'off'}`, g[col] ? G : S));
        const pick = new StringSelectMenuBuilder().setCustomId('ui:ai:chk').setPlaceholder('📺 Set a channel for…')
            .addOptions(Object.entries(CHANNEL_TARGETS).map(([v, [, label]]) => ({ label, value: v })));
        return withNotice({
            embeds: [embed],
            components: [
                new ActionRowBuilder().addComponents(pick),
                row(...toggles.slice(0, 3)), row(...toggles.slice(3, 6)),
                row(...toggles.slice(6), btn('ui:ai:now', `⚡ Post right away: ${g.ai_post_now ? 'on' : 'off'}`, g.ai_post_now ? G : S)),
                row(...[owner ? btn('ui:ai:cap', `💵 Monthly cap: ${money(s.cap)}`) : null, btn('ui:ai:h', '◀ AI & Lil Jimmy')].filter(Boolean))
            ]
        }, notice);
    });
}

async function channelScreen(interaction, which) {
    requireAdmin(interaction, 'change the AI settings');
    const t = CHANNEL_TARGETS[which];
    if (!t) throw new UserError('That button is from an older version.');
    const menu = new ChannelSelectMenuBuilder().setCustomId(`ui:ai:chs:${which}`).setPlaceholder(`Where ${t[1]} posts`).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    return open(interaction, async () => ({
        embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle(`📺 ${t[1]}'s channel`).setDescription(`Pick the channel below. It's saved as soon as you pick it.${which === 'news' ? '\nTurn it off to post Breaking News in Lil Jimmy\'s channel.' : ''}`)],
        components: [new ActionRowBuilder().addComponents(menu), row(btn('ui:ai:set', '◀ Back'), btn(`ui:ai:choff:${which}`, '🔕 Turn this off', D))]
    }));
}

/** A draft shown privately to the staff member who asked for it. */
function privateDraft(interaction, make) {
    return open(interaction, async () => {
        let d = await make();
        let notice = 'Here\'s the draft. Only you see this.';
        const g = await guild(interaction.guildId);
        if (g.ai_post_now) { // 3.24: ⚡ post right away
            try {
                d = await drafts.postDraft(interaction.client, interaction.guildId, d.id, interaction.user.id);
                notice = `⚡ Posted right away in <#${d.posted_channel_id}>. Not happy with it? Press 🗑 Take it down.`;
            } catch (e) {
                if (!(e instanceof UserError)) throw e;
                notice = `⚠️ Couldn't post it right away: ${e.message} Here's the draft instead.`;
            }
        }
        const p = await drafts.staffPayload(d, notice);
        p.components.push(row(btn('ui:ai:h', '◀ AI & Lil Jimmy')));
        return p;
    }, { backRows: [row(btn('ui:ai:h', '◀ AI & Lil Jimmy'))] });
}

async function mailbagScreen(interaction) {
    return open(interaction, async () => {
        const list = await require('../utils/aiStudio').mailbagList(interaction.guildId);
        const embed = new EmbedBuilder().setColor(VOICES.gm.color).setTitle('📬 Lil Jimmy\'s mailbag')
            .setDescription(list.length ? `${list.map((m, i) => `**${i + 1}.** <@${m.user_discord_id}>: ${clip(m.question, 180)}`).join('\n')}\n\nPick one and Lil Jimmy writes an answer. You check it, can mark it ⭐ official, then ✅ Post.` : 'No questions waiting. Players send them with 📬 Ask Lil Jimmy on Home.');
        const components = [];
        if (list.length) components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('ui:ai:mbs').setPlaceholder('Answer a question…')
            .addOptions(list.map((m, i) => ({ label: clip(`${i + 1}. ${m.question}`, 100), value: String(m.id) })))));
        components.push(row(btn('ui:ai:h', '◀ AI & Lil Jimmy')));
        return { embeds: [embed], components, allowedMentions: NOPING };
    });
}

/** 3.25: 🗂 planted rumors that haven't been used yet; delete any before they go in a column. */
async function tipsScreen(interaction, notice = null) {
    return open(interaction, async () => {
        const { rows } = await pool.query(`SELECT * FROM ai_dirt_tips WHERE guild_id = $1 AND used_draft_id IS NULL ORDER BY approved, id LIMIT 25`, [interaction.guildId]);
        const line = (t, i) => `**${i + 1}.** ${t.approved ? '' : '🆕 '}${clip(t.body, 200)} · _${t.named ? 'names named' : 'hint only'}_${t.credit ? ` · "a source close to ${t.credit}"` : ''} · ${t.source === 'player' ? `player tip from <@${t.created_by}>${t.approved ? ', approved' : ', **needs ✅**'}` : `by <@${t.created_by}>`}`;
        const embed = new EmbedBuilder().setColor(VOICES.dirt.color).setTitle('🗂 Waiting rumors')
            .setDescription(rows.length ? `${rows.map(line).join('\n')}\n\nApproved ones go in the next Dirtsheets. 🆕 player tips need ✅ first (players never see who approved). Delete any you don't want.`
                : 'No rumors waiting. Plant one with 🗣 Plant a rumor.');
        const components = [];
        const pending = rows.filter((t) => !t.approved);
        if (pending.length) components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('ui:ai:tipok').setPlaceholder('✅ Approve player tips…')
            .setMinValues(1).setMaxValues(pending.length).addOptions(pending.map((t) => ({ label: clip(`${rows.indexOf(t) + 1}. ${t.body}`, 100), value: String(t.id) })))));
        if (rows.length) components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('ui:ai:tipdel').setPlaceholder('🗑 Delete rumors…')
            .setMinValues(1).setMaxValues(rows.length).addOptions(rows.map((t, i) => ({ label: clip(`${i + 1}. ${t.body}`, 100), value: String(t.id) })))));
        components.push(row(btn('ui:ai:tip', '🗣 Plant a rumor'), btn('ui:ai:h', '◀ AI & Lil Jimmy')));
        return withNotice({ embeds: [embed], components, allowedMentions: NOPING }, notice);
    });
}

async function handleSettings(interaction, a, b, c, d) {
    const gid = interaction.guildId;
    if (a === 'h') return settingsPanel(interaction);
    requireAdmin(interaction, 'use the AI tools');
    if (a === 'set') return settingsScreen(interaction);
    if (a === 'chk') return channelScreen(interaction, interaction.values?.[0]);
    if (a === 'ch') return channelScreen(interaction, b);
    if (a === 'chs' || a === 'choff') {
        const t = CHANNEL_TARGETS[b];
        if (!t) throw new UserError('That button is from an older version.');
        const id = a === 'chs' ? interaction.values?.[0] : null;
        await pool.query(`UPDATE guilds SET ${t[0]} = $2 WHERE guild_id = $1`, [gid, id || null]);
        return settingsScreen(interaction, id ? `✅ ${t[1]}: <#${id}>.` : `✅ ${t[1]}: turned off.`);
    }
    if (a === 'pause') {
        await pool.query(`UPDATE guilds SET ai_paused = $2 WHERE guild_id = $1`, [gid, b === 'on']);
        return settingsPanel(interaction, b === 'on' ? '⏸ AI paused. Nothing AI runs until you resume it.' : '▶ AI is back on.');
    }
    if (a === 'now') {
        await pool.query(`UPDATE guilds SET ai_post_now = NOT ai_post_now WHERE guild_id = $1`, [gid]);
        return settingsScreen(interaction);
    }
    if (a === 'auto') {
        const item = AUTO.find(([k]) => k === b);
        if (!item) throw new UserError('That button is from an older version.');
        await pool.query(`UPDATE guilds SET ${item[1]} = NOT ${item[1]} WHERE guild_id = $1`, [gid]);
        return settingsScreen(interaction);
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
    if (a === 'iv') return interaction.showModal(modal('ui:aim:iv', '🎤 Send Jimmy Jefferson', [
        { id: 'who', label: 'Which wrestler?', max: 60, placeholder: 'Their name' },
        { id: 'topic', label: 'What\'s it about? (optional)', long: true, max: 500, required: false, placeholder: 'e.g. losing the US title, the upcoming tag match…' }]));
    if (a === 'ct') return interaction.showModal(modal('ui:aim:ct', '🎟 Contract signing', [
        { id: 'a', label: 'Wrestler 1', max: 60 }, { id: 'b', label: 'Wrestler 2', max: 60 },
        { id: 'stakes', label: 'What\'s the match? (title, show, stipulation)', long: true, max: 500, required: false }]));
    if (a === 'tip') return interaction.showModal(modal('ui:aim:tip', '🗣 Plant a rumor', [
        { id: 'rumor', label: 'The rumor', long: true, max: 500, placeholder: 'e.g. A big name is coming to LuchaDerpy.' },
        { id: 'named', label: 'Name names? Type yes or no', max: 3, value: 'no', required: false }]));
    if (a === 'dirt') return privateDraft(interaction, () => drafts.dirtNow(gid, interaction.user.id));
    if (a === 'mb') return mailbagScreen(interaction);
    if (a === 'tips') return tipsScreen(interaction);
    if (a === 'tipok') {
        const { rowCount } = await pool.query(`UPDATE ai_dirt_tips SET approved = true WHERE guild_id = $1 AND used_draft_id IS NULL AND id = ANY($2::bigint[])`, [gid, (interaction.values || []).map(String)]);
        return tipsScreen(interaction, `✅ Approved ${rowCount} tip${rowCount === 1 ? '' : 's'}. They'll go in the next Dirtsheets.`);
    }
    if (a === 'hot') return storylinesScreen(interaction);
    if (a === 'hots') return pairScreen(interaction, ...String(interaction.values?.[0] || '').split(':'));
    if (a === 'hp') return pairAction(interaction, b, ...String(c || '').split('-'), d);
    if (a === 'seg') return interaction.showModal(modal('ui:aim:seg', '🎬 Backstage segment', [
        { id: 'what', label: 'What happens?', long: true, max: 600, placeholder: 'e.g. Cody walks into Roman\'s locker room and tells him he\'s next.' },
        { id: 'who', label: 'Who\'s in it? (names, separated by commas)', max: 200, placeholder: 'Cody Rhodes, Roman Reigns' }]));
    if (a === 'wk') return privateDraft(interaction, async () => {
        const facts = await drafts.weeklyFacts(gid);
        if (!facts) throw new UserError('Nothing happened this week, so there\'s nothing for FNLW Weekly yet.');
        return drafts.createDraft(gid, { kind: 'weekly', facts, createdBy: interaction.user.id });
    });
    if (a === 'ts') return titlePickScreen(interaction);
    if (a === 'tss') return titleCandidatesScreen(interaction, interaction.values?.[0]);
    if (a === 'tsc') {
        const [type, id] = String(interaction.values?.[0] || '').split('-');
        return titleCandidatesScreen(interaction, b, async () => {
            const { withTransaction } = require('../db/pool');
            const { setContender } = require('../utils/contenderLogic');
            const { requireTitle } = require('../utils/titleLogic');
            const title = await requireTitle(gid, b);
            const q2 = type === 'team' ? `SELECT name, division FROM teams WHERE id = $1 AND guild_id = $2` : `SELECT name, division FROM characters WHERE id = $1 AND guild_id = $2`;
            const { rows: who } = await pool.query(q2, [id, gid]);
            if (!who[0]) throw new UserError('I couldn\'t find them.');
            await withTransaction((cl) => setContender(cl, { guildId: gid, title, subject: { type, id }, subjectDivision: who[0].division, earnedVia: 'admin_award', awardedBy: interaction.user.id }));
            return `🎯 **${who[0].name}** is now the #1 contender for the **${title.name}**.`;
        });
    }
    if (a === 'tipdel') {
        const picks = (interaction.values || []).map(String);
        const { rowCount } = await pool.query(`DELETE FROM ai_dirt_tips WHERE guild_id = $1 AND used_draft_id IS NULL AND id = ANY($2::bigint[])`, [gid, picks]);
        return tipsScreen(interaction, `🗑 Deleted ${rowCount} rumor${rowCount === 1 ? '' : 's'}. ${rowCount ? 'They won\'t go in the Dirtsheets.' : ''}`);
    }
    if (a === 'mbs') return privateDraft(interaction, () => drafts.mailbagDraft(gid, interaction.values?.[0], interaction.user.id));
    throw new UserError('That button is from an older version.');
}

async function handleForms(interaction, a, b) {
    const gid = interaction.guildId;
    requireAdmin(interaction, 'use the AI tools');
    if (a === 'cap') {
        requireOwner(interaction);
        const n = Number(field(interaction, 'cap').replace(/[$,\s]/g, ''));
        if (!Number.isFinite(n) || n < 0 || n > 100) return settingsScreen(interaction, '⚠️ Type a number from 0 to 100.');
        await pool.query(`UPDATE guilds SET ai_cap_usd = $2 WHERE guild_id = $1`, [gid, Math.round(n * 100) / 100]);
        return settingsScreen(interaction, `✅ Monthly AI budget set to ${money(n)}.`);
    }
    if (a === 'lore') {
        const t = field(interaction, 'lore');
        await pool.query(`UPDATE guilds SET ai_lore = $2 WHERE guild_id = $1`, [gid, t || null]);
        return settingsPanel(interaction, '✅ League lore saved. Every AI character knows it now.');
    }
    if (a === 'iv') {
        const st = require('../utils/aiStudio');
        return settingsPanel(interaction, null, async () => {
            const c = await st.findByName(gid, field(interaction, 'who'));
            await st.startInterview(interaction.client, gid, { characterIds: [c.id], topic: field(interaction, 'topic'), createdBy: interaction.user.id });
            return `🎤 Jimmy Jefferson is on his way: **${c.name}**'s player was pinged in the promo channel. They have ${st.INTERVIEW_MINUTES} minutes.`;
        });
    }
    if (a === 'ct') {
        const st = require('../utils/aiStudio');
        return settingsPanel(interaction, null, async () => {
            const x = await st.findByName(gid, field(interaction, 'a'));
            const y = await st.findByName(gid, field(interaction, 'b'));
            await st.startInterview(interaction.client, gid, { kind: 'contract', characterIds: [x.id, y.id], topic: field(interaction, 'stakes') || 'their upcoming match', createdBy: interaction.user.id });
            return `🎟 Contract signing called: **${x.name}** and **${y.name}** were pinged in the promo channel.`;
        });
    }
    if (a === 'tip') {
        const named = /^y/i.test(field(interaction, 'named'));
        return settingsPanel(interaction, null, async () => {
            const n = await require('../utils/aiStudio').plantTip(gid, field(interaction, 'rumor'), named, interaction.user.id);
            return `🗣 Rumor planted (${named ? 'names named' : 'hinted only'}). ${n} will go in the next Dirtsheets.`;
        });
    }
    if (a === 'seg') {
        const st = require('../utils/aiStudio');
        const names = field(interaction, 'who').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 6);
        const idea = field(interaction, 'what');
        return privateDraft(interaction, async () => {
            if (!names.length) throw new UserError('Name at least one wrestler.');
            const cs = [];
            for (const n of names) cs.push(await st.findByName(gid, n));
            const full = await st.chars(gid, cs.map((x) => x.id));
            const D = require('../utils/leagueDigest');
            const drama = (await D.dramaLines(gid, new Date(Date.now() - 14 * D.DAY), new Date(), 40)).filter((l) => full.some((x) => l.includes(x.name))).slice(-6);
            const people = [];
            for (const x of full) people.push(`${x.name}: ${x.alignment || 'neutral'}, record ${await st.record(x.id)}${x.finisher ? `, finisher ${x.finisher}` : ''}${x.bio ? `. ${String(x.bio).slice(0, 300)}` : ''}`);
            const facts = `Staff's idea: ${idea}\n\nWrestlers in the scene:\n${people.join('\n')}${drama.length ? `\n\nRecent talk between them:\n${drama.join('\n')}` : ''}`;
            return drafts.createDraft(gid, { kind: 'segment', facts, createdBy: interaction.user.id });
        });
    }
    if (a === 'say' || a === 'news') {
        const what = field(interaction, 'what');
        return privateDraft(interaction, () => drafts.createDraft(gid, { kind: a === 'say' ? 'announce' : 'news', facts: what, createdBy: interaction.user.id }));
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
        await require('../utils/panelKit').working(interaction, async () => {
        if (a === 'p') { d = await drafts.postDraft(interaction.client, gid, id, interaction.user.id); notice = `✅ Posted in <#${d.posted_channel_id}>.`; }
        else if (a === 'r') { d = await drafts.retryDraft(gid, id, interaction.user.id); notice = '🔄 Here\'s a new version.'; }
        else if (a === 'v') { d = await drafts.retryDraft(gid, id, interaction.user.id, { switchVoice: true }); notice = '🔁 Rewritten in the other voice.'; }
        else if (a === 'x') { d = await drafts.skipDraft(gid, id, interaction.user.id); }
        else if (a === 'cut') { d = await drafts.cutItems(gid, id, interaction.values); notice = `🗑 Cut ${interaction.values.length} rumor${interaction.values.length === 1 ? '' : 's'}. The rest is unchanged.`; }
        else if (a === 'del') { d = await drafts.takeDown(interaction.client, gid, id, interaction.user.id); }
        else if (a === 'o') { d = await drafts.toggleOfficial(gid, id); notice = d.official ? '⭐ This answer will be posted as **official**.' : 'Not official anymore.'; }
        else throw new UserError('That button is from an older version.');
        });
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
            if (!n && !facts.drama) text = `😴 A quiet stretch: no matches were logged in the last ${days === 1 ? 'day' : `${days} days`}. Try a longer period.`;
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

// ------------------------------------------------------------------------- 🔥 storylines (4.0)

async function storylinesScreen(interaction, notice = null) {
    return open(interaction, async () => {
        const D = require('../utils/leagueDigest');
        const pairs = await D.hotPairs(interaction.guildId, 30, 10);
        const flame = (n) => '🔥'.repeat(Math.min(5, Math.max(1, Math.round(n / 4))));
        const embed = new EmbedBuilder().setColor(0xE67E22).setTitle('🔥 Storylines · the last 30 days')
            .setDescription(pairs.length ? `${pairs.map((p, i) => `**${i + 1}. ${p.aName} vs ${p.bName}** ${flame(p.score)}\n${[p.callouts && `📱 ${p.callouts} callout${p.callouts === 1 ? '' : 's'}`, p.matches && `🤼 ${p.matches} match${p.matches === 1 ? '' : 'es'}`, p.signings && `🎟 ${p.signings} signing${p.signings === 1 ? '' : 's'}`, p.feud && '⚔️ active feud'].filter(Boolean).join(' · ')}`).join('\n')}\n\nPick a rivalry to do something with it.`
                : 'Nothing heating up yet. Callouts on social media, contract signings, rematches and feuds show up here.');
        const components = [];
        if (pairs.length) components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('ui:ai:hots').setPlaceholder('Pick a rivalry…')
            .addOptions(pairs.map((p, i) => ({ label: clip(`${i + 1}. ${p.aName} vs ${p.bName}`, 100), value: `${p.a}:${p.b}` })))));
        components.push(row(btn('ui:ai:h', '◀ AI & Lil Jimmy')));
        return withNotice({ embeds: [embed], components, allowedMentions: NOPING }, notice);
    });
}

async function pairScreen(interaction, a, b, notice = null) {
    return open(interaction, async () => {
        const st = require('../utils/aiStudio');
        const cs = await st.chars(interaction.guildId, [a, b]);
        if (cs.length < 2) throw new UserError('One of them is gone.');
        const D = require('../utils/leagueDigest');
        const drama = (await D.dramaLines(interaction.guildId, new Date(Date.now() - 30 * D.DAY), new Date(), 60)).filter((l) => l.includes(cs[0].name) && l.includes(cs[1].name)).slice(-5);
        const { CARD_BRANDS } = require('../utils/constants');
        const brands = cs[0].division === 'luchaderpy' ? ['luchaderpy'] : ['raw', 'smackdown'];
        const k = `${cs[0].id}-${cs[1].id}`;
        const embed = new EmbedBuilder().setColor(0xE67E22).setTitle(`🔥 ${cs[0].name} vs ${cs[1].name}`)
            .setDescription(`${cs[0].name}: ${await st.record(cs[0].id)} · ${cs[1].name}: ${await st.record(cs[1].id)}${drama.length ? `\n\n**Recent talk**\n${drama.map((l) => clip(l, 220)).join('\n')}` : ''}`);
        return withNotice({
            embeds: [embed],
            components: [
                row(btn(`ui:ai:hp:c:${k}`, '🎟 Contract signing', P), btn(`ui:ai:hp:j:${k}`, '👔 Lil Jimmy hypes it'), btn(`ui:ai:hp:n:${k}`, '🚨 Breaking news')),
                row(...brands.map((br) => btn(`ui:ai:hp:b:${k}:${br}`, `📋 Book it on ${CARD_BRANDS[br].name}`)), btn(`ui:ai:hp:i:${cs[0].id}-${cs[1].id}`, clip(`🎤 Interview ${cs[0].name}`, 80)), btn(`ui:ai:hp:i:${cs[1].id}-${cs[0].id}`, clip(`🎤 Interview ${cs[1].name}`, 80))),
                row(btn('ui:ai:hot', '◀ Storylines'))
            ]
        }, notice);
    });
}

/** One-tap actions for a rivalry (from 🔥 Storylines or a feud alert). */
async function rivalryAction(interaction, act, a, b, brand) {
    const gid = interaction.guildId;
    const st = require('../utils/aiStudio');
    const cs = await st.chars(gid, [a, b]);
    if (cs.length < 2) throw new UserError('One of them is gone.');
    const D = require('../utils/leagueDigest');
    const factsOf = async () => {
        const drama = (await D.dramaLines(gid, new Date(Date.now() - 30 * D.DAY), new Date(), 60)).filter((l) => l.includes(cs[0].name) && l.includes(cs[1].name)).slice(-6);
        const h2h = await require('../utils/aiAssistant').readTool(gid, 'head_to_head', { wrestler1: cs[0].name, wrestler2: cs[1].name }).catch(() => '');
        return `${cs[0].name} (${await st.record(cs[0].id)}) vs ${cs[1].name} (${await st.record(cs[1].id)})\n${h2h}\n${drama.length ? `Recent talk:\n${drama.join('\n')}` : ''}`;
    };
    if (act === 'j' || act === 'n') return { draft: async () => drafts.createDraft(gid, { kind: act === 'j' ? 'hype' : 'news', facts: act === 'n' ? `Write about the heated rivalry between ${cs[0].name} and ${cs[1].name}.\n${await factsOf()}` : await factsOf(), createdBy: interaction.user.id }) };
    if (act === 'c') {
        await st.startInterview(interaction.client, gid, { kind: 'contract', characterIds: [cs[0].id, cs[1].id], topic: `their rivalry\n${await factsOf()}`.slice(0, 1500), createdBy: interaction.user.id });
        return { notice: `🎟 Contract signing called: **${cs[0].name}** and **${cs[1].name}** were pinged in the promo channel.` };
    }
    if (act === 'i') {
        await st.startInterview(interaction.client, gid, { characterIds: [cs[0].id], topic: `their rivalry with ${cs[1].name}\n${await factsOf()}`.slice(0, 1500), createdBy: interaction.user.id });
        return { notice: `🎤 Jimmy Jefferson is on his way to **${cs[0].name}**.` };
    }
    if (act === 'b') {
        const svc = require('../utils/cardService');
        const r = await svc.addMatchToCard(gid, brand, { matchType: 'singles', characterIds: [String(cs[0].id), String(cs[1].id)], createdBy: interaction.user.id });
        return { notice: `📋 Booked **${cs[0].name} vs ${cs[1].name}** as ${svc.divisionLabel(r.division)} match ${r.number} on ${svc.brandLabel(brand)}.` };
    }
    throw new UserError('That button is from an older version.');
}

async function pairAction(interaction, act, a, b, brand) {
    requireAdmin(interaction, 'use the AI tools');
    if (act === 'j' || act === 'n') {
        const r = await rivalryAction(interaction, act, a, b, brand);
        return privateDraft(interaction, r.draft);
    }
    let notice;
    try { notice = (await rivalryAction(interaction, act, a, b, brand)).notice; } catch (e) {
        if (!(e instanceof UserError) && !(e?.name === 'DoubleBooked')) throw e;
        notice = `⚠️ ${e.message}`;
    }
    return pairScreen(interaction, ...(act === 'i' ? [a, b].sort((x, y) => Number(x) - Number(y)) : [a, b]), notice);
}

/** 🔥 Feud alert buttons in the staff channel. */
async function handleDramaButton(interaction, a, postId, brand) {
    requireAdmin(interaction, 'use the AI tools');
    const st = require('../utils/aiStudio');
    const { post, text } = await st.dramaFacts(interaction.guildId, postId);
    const x = post.character_id, y = post.target_character_id;
    if (a === 'j') return privateDraft(interaction, () => drafts.createDraft(interaction.guildId, { kind: 'reaction', facts: text, createdBy: interaction.user.id }));
    await interaction.deferUpdate();
    let msg;
    try { msg = (await rivalryAction(interaction, a, x, y, brand)).notice; } catch (e) {
        if (!(e instanceof UserError)) throw e;
        msg = `⚠️ ${e.message}`;
    }
    return interaction.editReply({ content: `${msg} (by <@${interaction.user.id}>)`, components: [], allowedMentions: NOPING });
}

// ------------------------------------------------------------------------- 🏆 title shot candidates (4.0)

async function titlePickScreen(interaction) {
    return open(interaction, async () => {
        const { rows } = await pool.query(`SELECT id, name, division FROM titles WHERE guild_id = $1 ORDER BY division, name LIMIT 25`, [interaction.guildId]);
        return {
            embeds: [new EmbedBuilder().setColor(0xD4AF37).setTitle('🏆 Title shot candidates').setDescription(rows.length ? 'Pick a belt. The AI makes the case for who deserves a shot, from their records. You decide.' : 'No titles yet.')],
            components: [...(rows.length ? [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId('ui:ai:tss').setPlaceholder('Pick a belt…')
                .addOptions(rows.map((t) => ({ label: clip(t.name, 100), value: String(t.id) }))))] : []), row(btn('ui:ai:h', '◀ AI & Lil Jimmy'))]
        };
    });
}

async function titleCandidatesScreen(interaction, titleId, work = null) {
    requireAdmin(interaction, 'use the AI tools');
    return open(interaction, async () => {
        let notice = null;
        if (work) { try { notice = await work(); } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; } }
        const st = require('../utils/aiStudio');
        const data = await st.titleCandidates(interaction.guildId, titleId);
        let text;
        if (!data.cands.length) text = 'Nobody in this division has a record yet.';
        else {
            const g = await guild(interaction.guildId);
            text = await ai.write({ guildId: interaction.guildId, feature: 'title_candidates', userId: interaction.user.id, system: systemFor('assistant', g.ai_lore),
                prompt: `Make the case for the top 3 candidates for a shot at this title, best first. For each: name in bold, then 1 to 2 sentences on why, using only these facts. Then one line on who is NOT ready yet and why. No predictions of who would win.\n\n${data.facts}`, maxTokens: 600 });
        }
        const embed = new EmbedBuilder().setColor(0xD4AF37).setTitle(`🏆 Who deserves a shot at the ${data.title.name}?`)
            .setDescription(clip(`${data.reign ? `Champion: **${data.reign.holder}**` : '**Vacant**'}\n\n${text}`, 4000)).setFooter({ text: 'Only staff see this. Nothing changes unless you pick someone below.' });
        const components = [];
        if (data.cands.length) components.push(new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`ui:ai:tsc:${data.title.id}`).setPlaceholder('🎯 Make someone #1 contender…')
            .addOptions(data.cands.slice(0, 8).map((x) => ({ label: clip(x.name, 100), value: `${x.type}-${x.id}`, description: clip(`${x.w}-${x.l} all-time · ${x.w30}-${x.l30} last 30 days`, 100) })))));
        components.push(row(btn('ui:ai:ts', '◀ Pick another belt'), btn('ui:ai:h', '◀ AI & Lil Jimmy')));
        return withNotice({ embeds: [embed], components, allowedMentions: NOPING }, notice);
    });
}

// ------------------------------------------------------------------------- 🤖 /staffjimmy buttons (4.0)

async function handleAssistantButton(interaction, a, id) {
    requireAdmin(interaction, 'confirm /staffjimmy actions');
    if (a === 'f') return interaction.showModal(require('../utils/aiCommands').takeForm(id)); // 4.2: a command that needs a form
    const asst = require('../utils/aiAssistant');
    await interaction.deferUpdate();
    let line;
    try {
        if (a === 'y') line = (await asst.runAction(interaction.client, interaction.guildId, id, interaction.user.id, interaction.channelId)).result;
        else { const act = await asst.cancelAction(interaction.guildId, id, interaction.user.id); line = `✖ Cancelled: ${act.summary}`; }
    } catch (e) { if (!(e instanceof UserError)) throw e; line = `⚠️ ${e.message}`; }
    // rebuild the buttons for whatever is still waiting
    const idsOnMsg = [];
    for (const r of interaction.message?.components || []) {
        for (const c of r.components || []) {
            const cid = c.customId || c.custom_id || c.data?.custom_id || '';
            const m = /^ui:la:y:(\d+)$/.exec(cid);
            if (m) idsOnMsg.push(m[1]);
        }
    }
    const { rows } = idsOnMsg.length ? await pool.query(`SELECT id, summary FROM ai_actions WHERE id = ANY($1::bigint[]) AND status = 'pending' ORDER BY id`, [idsOnMsg]) : { rows: [] };
    const left = require('../commands/staffjimmy').actionRows(rows);
    const prev = (interaction.message?.content || '').split('\n').filter((l) => l && !/nothing happens until you press/.test(l));
    return interaction.editReply({ content: [...prev, `${line} _(by <@${interaction.user.id}>)_`, rows.length ? 'Still waiting for ✅:' : null].filter(Boolean).join('\n'), components: left, allowedMentions: NOPING });
}

// ------------------------------------------------------------------------- 🎤 interviews (players answer, staff send)

async function handleInterview(interaction, kind, a, b, c, d) {
    const gid = interaction.guildId;
    const st = require('../utils/aiStudio');
    if (kind === 'iv' && a === 'a') { // 🎤 Answer Jimmy Jefferson (public button)
        const iv = await st.getInterview(gid, b);
        const mine = await st.answererFor(gid, iv, interaction.user.id);
        return interaction.showModal(modal(`ui:ivm:a:${iv.id}:${mine.id}`, `🎤 Jimmy Jefferson × ${mine.name}`,
            iv.questions.map((q, i) => ({ id: `q${i}`, label: `${i + 1}. ${q}`, long: true, max: 1000, required: i === 0, placeholder: q }))));
    }
    if (kind === 'ivm' && a === 'a') {
        const iv = await st.getInterview(gid, b);
        await st.answererFor(gid, iv, interaction.user.id);
        await st.saveAnswers(gid, b, c, iv.questions.map((_, i) => field(interaction, `q${i}`)));
        return interaction.reply({
            content: '🎤 Got it! Should I fix your spelling and grammar, or post it exactly as you typed it?',
            components: [row(btn(`ui:iv:c:${b}:${c}:1`, '✨ Clean it up', P), btn(`ui:iv:c:${b}:${c}:0`, '📝 Post as-is'))],
            flags: EPHEMERAL
        });
    }
    if (kind === 'iv' && a === 'c') { // ✨ / 📝 choice
        await interaction.deferUpdate();
        let msg;
        try {
            const [own] = await st.chars(gid, [c]);
            if (!own || own.owner_discord_id !== interaction.user.id) throw new UserError('That\'s not your interview.');
            let iv = await st.getInterview(gid, b);
            if (iv.status !== 'waiting') throw new UserError('This interview is already posted.');
            if (d === '1') iv = await st.cleanAnswers(gid, b, c, interaction.user.id);
            else await pool.query(`UPDATE ai_interviews SET clean = clean || jsonb_build_object($2::text, false) WHERE id = $1`, [b, String(c)]);
            iv = await st.getInterview(gid, b);
            if (st.everyoneAnswered(iv)) {
                const done = await st.finishInterview(interaction.client, gid, b);
                msg = `✅ Your interview is up${done?.posted_channel_id ? ` in <#${done.posted_channel_id}>` : ''}!`;
            } else msg = '✅ Saved! It goes up once everyone at the table has answered (or time runs out).';
        } catch (e) { if (!(e instanceof UserError)) throw e; msg = `⚠️ ${e.message}`; }
        return interaction.editReply({ content: msg, components: [] });
    }
    if (kind === 'iv' && a === 'n') return interaction.update({ content: 'OK, no interview this time.', components: [] });
    if (kind === 'iv' && (a === 's' || a === 'r')) { // staff: 📨 send / 💬 ask to respond
        requireAdmin(interaction, 'send interviews');
        await interaction.deferUpdate();
        let msg;
        try {
            if (a === 's') {
                const D = require('../utils/leagueDigest');
                const line = (await D.matchLines(gid, { ids: [b], limit: 1 }))[0] || '';
                await st.startInterview(interaction.client, gid, { characterIds: [c], matchId: b, topic: `Their match: ${line}`, createdBy: interaction.user.id });
            } else await st.startResponse(interaction.client, gid, b, c, interaction.user.id);
            const [who] = await st.chars(gid, [c]);
            msg = `📨 Sent. Jimmy Jefferson is pinging **${who?.name}** in the promo channel (by <@${interaction.user.id}>).`;
        } catch (e) { if (!(e instanceof UserError)) throw e; msg = `⚠️ ${e.message}`; }
        return interaction.editReply({ content: msg, components: [], allowedMentions: NOPING });
    }
    throw new UserError('That button is from an older version.');
}

// ------------------------------------------------------------------------- 📱 social posts

async function handleSocial(interaction, kind, a, b, c) {
    const gid = interaction.guildId;
    const st = require('../utils/aiStudio');
    const uid = interaction.user.id;
    if (kind === 'so' && a === 'n') {
        const ch = await st.requireOwnChar(gid, b, uid);
        return interaction.showModal(modal(`ui:som:n:${ch.id}`, `📱 Post as ${ch.name}`, [
            { id: 'idea', label: 'What do you want to say? (rough is fine)', long: true, max: 400, placeholder: 'e.g. I want the US title and Cody is ducking me' },
            { id: 'target', label: 'Calling someone out? Their name (optional)', max: 60, required: false }]));
    }
    if (kind === 'so' && (a === 'g' || a === 'gs')) { // 4.0 📢 team / stable statement
        const ch = await st.requireOwnChar(gid, b, uid);
        const groups = await st.groupsOf(ch.id);
        const pick = a === 'gs' ? interaction.values?.[0] : groups.length === 1 ? `${groups[0].type}-${groups[0].id}` : null;
        if (!groups.length) throw new UserError(`**${ch.name}** isn't in a tag team or stable.`);
        if (!pick) {
            return open(interaction, async () => ({
                content: `📢 Which group is **${ch.name}** speaking for?`,
                components: [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`ui:so:gs:${ch.id}`).setPlaceholder('Pick a group')
                    .addOptions(groups.slice(0, 25).map((x) => ({ label: clip(x.name, 100), value: `${x.type}-${x.id}`, description: x.type === 'team' ? 'Tag team' : 'Stable' }))))]
            }));
        }
        const grp = groups.find((x) => `${x.type}-${x.id}` === pick);
        return interaction.showModal(modal(`ui:som:g:${ch.id}:${pick}`, clip(`📢 ${grp?.name || 'Group'} statement`, 45), [
            { id: 'idea', label: 'What should the statement say?', long: true, max: 400, placeholder: 'e.g. We\'re coming for the tag titles and nobody can stop us' }]));
    }
    if (kind === 'som' && a === 'g') {
        const [type, gidStr] = String(c || '').split('-');
        return open(interaction, async () => st.socialPreview(gid, await st.draftGroupPost(gid, { characterId: b, userId: uid, groupType: type, groupId: gidStr, idea: field(interaction, 'idea') })));
    }
    if (kind === 'so' && a === 'r') { // 💬 Respond (public button on a callout)
        const p = await st.getSocial(gid, b);
        const [t] = await st.chars(gid, [p.target_character_id]);
        if (!t || t.owner_discord_id !== uid) throw new UserError('Only the wrestler who was called out can respond to this one.');
        return interaction.showModal(modal(`ui:som:r:${p.id}`, `💬 ${t.name} responds`, [{ id: 'idea', label: 'What do you want to fire back?', long: true, max: 400 }]));
    }
    if (kind === 'som' && (a === 'n' || a === 'r')) {
        return open(interaction, async () => {
            let p;
            if (a === 'n') p = await st.draftSocial(gid, { characterId: b, userId: uid, idea: field(interaction, 'idea'), targetName: field(interaction, 'target') });
            else {
                const orig = await st.getSocial(gid, b);
                p = await st.draftSocial(gid, { characterId: orig.target_character_id, userId: uid, idea: field(interaction, 'idea'), replyTo: orig.id });
            }
            return st.socialPreview(gid, p);
        });
    }
    if (kind === 'so' && a === 'e') {
        const p = await st.getSocial(gid, b);
        if (p.user_discord_id !== uid || p.status !== 'draft') throw new UserError('You can\'t edit that post.');
        return interaction.showModal(modal(`ui:som:e:${p.id}`, '✏️ Edit your post', [{ id: 'body', label: 'Your post', long: true, max: 900, value: p.body }]));
    }
    if (kind === 'so' && a === 'd') { // staff remove
        requireAdmin(interaction, 'remove social posts');
        await st.removeSocial(interaction.client, gid, b);
        return interaction.reply({ content: '🗑 Removed that post.', flags: EPHEMERAL });
    }
    if ((kind === 'so' && ['p', 't', 'x'].includes(a)) || (kind === 'som' && a === 'e')) {
        await interaction.deferUpdate();
        let p, notice = null;
        try {
            if (kind === 'som') { p = await st.editSocial(gid, b, uid, field(interaction, 'body')); notice = '✏️ Saved your edit. Press ✅ Post when it looks right.'; }
            else if (a === 'p') { p = await st.publishSocial(interaction.client, gid, b, uid); notice = `✅ Posted in <#${p.channel_id}>!`; }
            else if (a === 't') { p = await st.retrySocial(gid, b, uid); notice = '🔄 Here\'s another version.'; }
            else { p = await st.cancelSocial(gid, b, uid); notice = '✖ Cancelled. Nothing was posted.'; }
        } catch (e) {
            if (!(e instanceof UserError)) throw e;
            p = await st.getSocial(gid, b);
            notice = `⚠️ ${e.message}`;
        }
        return interaction.editReply(await st.socialPreview(gid, p, notice));
    }
    throw new UserError('That button is from an older version.');
}

// ------------------------------------------------------------------------- 📬 mailbag (players)

async function handleMailbag(interaction, kind, a) {
    if (kind === 'mb' && a === 'o') { // 4.0: Lil Jimmy's office
        return open(interaction, async () => ({
            embeds: [new EmbedBuilder().setColor(VOICES.gm.color).setTitle('🏢 Lil Jimmy\'s office')
                .setDescription('📬 **Ask Lil Jimmy** a question. If he picks it, you get pinged when he answers. (3 a week)\n🗣 **Tip the Dirtsheets**: send a rumor. It\'s anonymous; staff check it first. (3 a week)')],
            components: [row(btn('ui:mb:h', '📬 Ask Lil Jimmy', P), btn('ui:mb:t', '🗣 Tip the Dirtsheets'), btn('ui:h:home', '🏠 Home'))]
        }));
    }
    if (kind === 'mb' && a === 't') return interaction.showModal(modal('ui:mbm:t', '🗣 Tip the Dirtsheets', [
        { id: 'rumor', label: 'Your tip (it stays anonymous)', long: true, max: 400, placeholder: 'e.g. A certain tag team is about to break up…' },
        { id: 'credit', label: '"A source close to…" one of YOUR wrestlers?', max: 60, required: false, placeholder: 'Leave blank to stay fully anonymous' }]));
    if (kind === 'mbm' && a === 't') {
        await require('../utils/aiStudio').submitTip(interaction.guildId, interaction.user.id, { rumor: field(interaction, 'rumor'), credit: field(interaction, 'credit') });
        return interaction.reply({ content: '🗣 Tip sent! Staff check it first. If it makes the Dirtsheets, nobody will know it came from you. 🤫', flags: EPHEMERAL });
    }
    if (kind === 'mb') return interaction.showModal(modal('ui:mbm:q', '📬 Ask Lil Jimmy', [{ id: 'q', label: 'Your question for the GM', long: true, max: 400, placeholder: 'e.g. When do I get my title shot?!' }]));
    await require('../utils/aiStudio').askMailbag(interaction.guildId, interaction.user.id, field(interaction, 'q'));
    return interaction.reply({ content: '📬 Sent to Lil Jimmy! If he picks your question, you\'ll get pinged when he answers.', flags: EPHEMERAL });
}

// ------------------------------------------------------------------------- router

async function handle(interaction, parts) {
    const [, kind, a, b, c, d] = parts;
    if (kind === 'iv' || kind === 'ivm') return handleInterview(interaction, kind, a, b, c, d);
    if (kind === 'so' || kind === 'som') return handleSocial(interaction, kind, a, b, c);
    if (kind === 'mb' || kind === 'mbm') return handleMailbag(interaction, kind, a);
    if (kind === 'ai') return handleSettings(interaction, a, b, c, d);
    if (kind === 'la') return handleAssistantButton(interaction, a, b);
    if (kind === 'fx') return handleDramaButton(interaction, a, b, c);
    if (kind === 'aim') return handleForms(interaction, a, b);
    if (kind === 'aid') return handleDraft(interaction, a, b);
    if (kind === 'cu') return catchUp(interaction, a, b);
    throw new UserError('That button is from an older version.');
}

module.exports = { KINDS, handle, settingsPanel, NOPING };
