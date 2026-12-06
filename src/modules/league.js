// 4.5: league systems.
//   ui:mo   📈 momentum: hot list, 🎤 Cut a promo, staff panel (settings, add/take away, Promo of the Week, title-shot hints)
//   ui:pe   🎪 PLE planner: name/date/brands, countdown, qualifiers board, #1 contenders, champions check,
//           📣 build-up posts, 🎤 press conference (AI draft)
const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js');
const { pool } = require('../db/pool');
const { isAdmin, requireAdmin, DIVISION_LABELS, NO_MENTIONS } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { btn, row, clip, homeRow, show, open, withNotice, ButtonStyle } = require('../utils/panelKit');
const M = require('../utils/momentum');
const S = require('../utils/storyUtils');
const { CARD_BRANDS, divisionsForBrand, MATCH_CONFIG } = require('../utils/constants');

const KINDS = ['mo', 'pe'];
const P = ButtonStyle.Primary, G = ButtonStyle.Success, D = ButtonStyle.Danger, Sx = ButtonStyle.Secondary;
const select = (id, placeholder, options, { min = 1, max = 1 } = {}) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder)
    .setMinValues(min).setMaxValues(Math.max(min, Math.min(max, options.length))).addOptions(options.slice(0, 25)));
const withHome = (rows) => (rows.some((r) => (r.components || []).some((c) => c.data?.custom_id === 'ui:h:home')) ? rows : [...rows, homeRow()]).slice(0, 5);
const field = (interaction, k) => { try { return String(interaction.fields.getTextInputValue(k) ?? '').trim(); } catch (_) { return ''; } };
function modal(id, title, inputs) {
    const m = new ModalBuilder().setCustomId(id).setTitle(clip(title, 45));
    m.addComponents(...inputs.slice(0, 5).map((i) => {
        const t = new TextInputBuilder().setCustomId(i.id).setLabel(clip(i.label, 45))
            .setStyle(i.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(Boolean(i.required)).setMaxLength(i.max || 100);
        if (i.min) t.setMinLength(i.min);
        if (i.placeholder) t.setPlaceholder(clip(i.placeholder, 100));
        if (i.value !== undefined && i.value !== null && String(i.value) !== '') t.setValue(String(i.value).slice(0, i.max || 100));
        return new ActionRowBuilder().addComponents(t);
    }));
    return m;
}
const picker = (interaction, purpose, arg = '0') => open(interaction, () => require('./hub').pickerPayload(interaction, purpose, arg));
const day = (d) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });

async function char(guildId, id) {
    const { rows } = await pool.query(`SELECT c.*, u.discord_id AS owner_discord_id FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = $1 AND c.guild_id = $2`, [id, guildId]);
    if (!rows[0]) throw new UserError('That wrestler doesn\'t exist anymore.');
    return rows[0];
}
async function myWrestlers(guildId, discordId) {
    const { rows } = await pool.query(
        `SELECT c.id, c.name, c.division FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.guild_id = $1 AND u.discord_id = $2 AND c.status = 'approved' ORDER BY lower(c.name)`, [guildId, discordId]);
    return rows;
}

// =================================================================== 📈 hot list (everyone)

async function hotPanel(interaction, division = 'all') {
    const div = division === 'all' ? null : division;
    const list = await M.hotList(interaction.guildId, { division: div, limit: 15 });
    const s = await M.settings(interaction.guildId);
    const embed = new EmbedBuilder().setColor(0xE67E22).setTitle(`📈 Hot list${div ? `: ${DIVISION_LABELS[div] || div}` : ''}`)
        .setDescription([`💡 _Momentum comes from promos, social posts, interviews and wins (title wins count more). It slowly fades, so stay active._`, '',
            list.length ? list.map((r, i) => `${i === 0 ? '🔥' : `\`${i + 1}.\``} **${r.name}**${div ? '' : ` _(${DIVISION_LABELS[r.division] || r.division})_`}: ${r.m}`).join('\n') : '_Nobody has momentum yet. Cut a promo!_'].join('\n'))
        .setFooter({ text: `Half of it fades away every ${s.half_life_days} days.` });
    const tabs = require('../utils/panelKit').rows5([['all', 'All'], ...Object.entries(DIVISION_LABELS)].map(([d, l]) => btn(`ui:mo:hl:${d}`, l, d === (division || 'all') ? P : Sx)));
    return show(interaction, { embeds: [embed], components: withHome([...tabs, row(btn('ui:mo:p', '🎤 Cut a promo', G), btn('ui:sy:m', '🎭 Storylines'))]), allowedMentions: NO_MENTIONS });
}

// =================================================================== 🎤 Cut a promo

async function promoForm(interaction, charId) {
    const s = await M.settings(interaction.guildId);
    const c = (await myWrestlers(interaction.guildId, interaction.user.id)).find((w) => String(w.id) === String(charId));
    if (!c) throw new UserError('You can only cut a promo as your own wrestler.');
    return interaction.showModal(modal(`ui:mo:pm:${c.id}`, `🎤 ${c.name} cuts a promo`, [
        { id: 'promo', label: `Your promo (at least ${s.promo_min} characters)`, long: true, required: true, min: Math.min(s.promo_min, 1500) || undefined, max: 1800, placeholder: 'Grab the mic. Who are you calling out, and why should anyone care?' }]));
}

async function promoChannel(client, guildId) {
    const g = await S.guildRow(guildId);
    const chId = g.ai_promo_channel_id || S.newsChannelOf(g);
    if (!chId) return null;
    const ch = await client.channels.fetch(chId).catch(() => null);
    return ch?.send ? ch : null;
}

async function promoSave(interaction, charId) {
    const guildId = interaction.guildId;
    const c = (await myWrestlers(guildId, interaction.user.id)).find((w) => String(w.id) === String(charId));
    if (!c) throw new UserError('You can only cut a promo as your own wrestler.');
    const text = field(interaction, 'promo');
    const ch = await promoChannel(interaction.client, guildId);
    if (!ch) throw new UserError('Staff haven\'t picked a promo channel yet (🛠 Staff → 🤖 AI & Lil Jimmy).');
    const res = await M.savePromo(guildId, c, interaction.user.id, text);
    const full = await char(guildId, c.id);
    const embed = new EmbedBuilder().setColor(0xE67E22).setAuthor({ name: `🎤 ${c.name} cuts a promo` }).setDescription(clip(res.promo.body, 4000)).setTimestamp(new Date());
    if (/^https?:\/\//.test(full.image_url || '')) embed.setThumbnail(full.image_url);
    const tr = await englishFor(guildId, interaction.user.id, res.promo.body); // 4.10: 🌐 a promo in another language gets an English version
    if (tr) embed.addFields({ name: '🌐 In English', value: clip(tr, 1024) });
    const msg = await ch.send({ embeds: [embed], allowedMentions: NO_MENTIONS }).catch(() => null);
    if (msg) await pool.query(`UPDATE promos SET channel_id = $2, message_id = $3 WHERE id = $1`, [res.promo.id, ch.id, msg.id]);
    return show(interaction, {
        content: `🎤 Posted${msg ? ` in <#${ch.id}>` : ''}! ${res.points ? `📈 **+${res.points} momentum** for ${c.name}.` : `No momentum this time: ${res.why}.`}`,
        embeds: [], components: withHome([row(btn('ui:mo:hl:all', '📈 Hot list'), btn('ui:sy:m', '🎭 Storylines'))]), allowedMentions: NO_MENTIONS
    });
}

/** 4.10: English version of a promo written in another language (null when it's English, or AI is off). Never throws. */
async function englishFor(guildId, userId, text) {
    try {
        const G = require('./guru');
        if (!G.looksForeign(text)) return null;
        return await G.translate(guildId, userId, text, 'English');
    } catch (_) { return null; }
}

/** Typed promos in the promo channel (only when the bot can read messages: MESSAGE_CONTENT=true). Credits a player's only wrestler. */
async function onMessage(client, message) {
    try {
        if (process.env.MESSAGE_CONTENT !== 'true' || !message.guildId || message.author?.bot || !message.content) return;
        const g = await S.guildRow(message.guildId);
        if (!g.ai_promo_channel_id || message.channelId !== g.ai_promo_channel_id) return;
        const mine = await myWrestlers(message.guildId, message.author.id);
        let c = mine.length === 1 ? mine[0] : null;
        if (!c && mine.length > 1) c = mine.find((w) => message.content.toLowerCase().startsWith(w.name.toLowerCase())) || null; // "Cody: ..." picks Cody
        if (!c) return;
        const res = await M.savePromo(message.guildId, c, message.author.id, message.content, { channelId: message.channelId, messageId: message.id });
        if (res.points) await message.react('📈').catch(() => {});
        const tr = await englishFor(message.guildId, message.author.id, message.content); // 4.10: 🌐 translate it for everyone else
        if (tr) await message.reply({ embeds: [new EmbedBuilder().setColor(0x3498DB).setAuthor({ name: `🌐 ${c.name}'s promo in English` }).setDescription(clip(tr, 4000))], allowedMentions: { parse: [], repliedUser: false } }).catch(() => {});
    } catch (e) { if (!(e instanceof UserError)) console.error('Typed promo failed:', e.message); }
}

// =================================================================== 📈 staff momentum panel

async function staffPanel(interaction, notice = null) {
    requireAdmin(interaction, 'manage momentum');
    const s = await M.settings(interaction.guildId);
    const hot = await M.hotList(interaction.guildId, { limit: 8 });
    const embed = new EmbedBuilder().setColor(0xE67E22).setTitle('📈 Momentum (staff)')
        .setDescription(['💡 _Earned from talking and winning, fades over time. Change the numbers, add or take away momentum, pick the Promo of the Week, and see title-shot hints._', '',
            `**Earning:** promo ${s.promo} · social post ${s.social} · interview ${s.interview} · win ${s.win} · title win ${s.title}`,
            `**Limits:** promos at least ${s.promo_min} characters, ${s.promo_cooldown_h}h apart · at most ${s.daily_cap} a day from talking · no copy-paste`,
            `**Fade:** half gone every ${s.half_life_days} days · **Bounty:** ${s.bounty} · **Promo of the Week:** +${s.pow}`].join('\n'));
    if (hot.length) embed.addFields({ name: '🔥 Hottest right now', value: clip(hot.map((r, i) => `${i + 1}. **${r.name}** (${DIVISION_LABELS[r.division] || r.division}): ${r.m}${r.popularity ? ` · ⭐ ${r.popularity}` : ''}`).join('\n'), 1024) });
    return show(interaction, withNotice({
        embeds: [embed], allowedMentions: NO_MENTIONS,
        components: withHome([
            row(btn('ui:pg:mo+:0:all:0', '➕ / ➖ Change someone\'s momentum', P), btn('ui:mo:pw', '🏅 Promo of the Week'), btn('ui:mo:th', '🎯 Title-shot hints')),
            row(btn('ui:mo:se:1', '⚙️ Earning numbers'), btn('ui:mo:se:2', '⚙️ Limits & fade'), btn('ui:mo:hl:all', '📈 Hot list'), btn('ui:sy:h', '◀ Story'))])
    }, notice));
}

async function titleHints(interaction) {
    requireAdmin(interaction, 'see title-shot hints');
    const guildId = interaction.guildId;
    const { rows: titles } = await pool.query(
        `SELECT t.id, t.name, t.division, tr.character_id AS champ, ct.character_id AS contender FROM titles t
         LEFT JOIN title_reigns tr ON tr.title_id = t.id AND tr.lost_date IS NULL
         LEFT JOIN contenders ct ON ct.title_id = t.id AND ct.status = 'active'
         WHERE t.guild_id = $1 AND NOT t.is_tag_title ORDER BY t.division, t.name`, [guildId]);
    const embed = new EmbedBuilder().setColor(0xE67E22).setTitle('🎯 Title-shot hints')
        .setDescription('💡 _The wrestlers with the most momentum in each title\'s division who aren\'t the champion or #1 contender (⭐ = popularity). Just hints: staff decide._');
    const usedDiv = new Map();
    for (const t of titles.slice(0, 20)) {
        if (!usedDiv.has(t.division)) usedDiv.set(t.division, await M.hotList(guildId, { division: t.division, limit: 10 }));
        const pool_ = usedDiv.get(t.division).filter((r) => String(r.id) !== String(t.champ) && String(r.id) !== String(t.contender)).slice(0, 3);
        embed.addFields({ name: `🏆 ${t.name}`, value: pool_.length ? pool_.map((r) => `**${r.name}**: ${r.m}${r.popularity ? ` · ⭐ ${r.popularity}` : ''}`).join('\n') : '_Nobody with momentum yet._', inline: true });
    }
    return show(interaction, { embeds: [embed], components: withHome([row(btn('ui:mo:s', '◀ Momentum'))]), allowedMentions: NO_MENTIONS });
}

async function powPanel(interaction, notice = null) {
    requireAdmin(interaction, 'pick the Promo of the Week');
    const { rows } = await pool.query(
        `SELECT p.id, p.body, p.potw, c.name FROM promos p JOIN characters c ON c.id = p.character_id
         WHERE p.guild_id = $1 AND p.created_at > now() - interval '8 days' ORDER BY p.created_at DESC LIMIT 25`, [interaction.guildId]);
    const s = await M.settings(interaction.guildId);
    return show(interaction, withNotice({
        content: `🏅 **Promo of the Week**: pick the best promo from the last week. It's announced and they get **+${s.pow}** momentum.${rows.length ? '' : '\n_No promos in the last week._'}`,
        embeds: [], allowedMentions: NO_MENTIONS,
        components: withHome([...(rows.length ? [select('ui:mo:pws', 'Pick the promo…', rows.map((p) => ({ value: String(p.id), label: clip(`${p.potw ? '🏅 ' : ''}${p.name}`, 100), description: clip(p.body.replace(/\s+/g, ' '), 100) })))] : []), row(btn('ui:mo:s', '◀ Momentum'))])
    }, notice));
}

// =================================================================== 🎪 PLE planner

async function getPle(guildId, id) {
    const { rows } = await pool.query(`SELECT * FROM ples WHERE id = $1 AND guild_id = $2`, [id, guildId]);
    if (!rows[0]) throw new UserError('That PLE is gone.');
    return rows[0];
}
function daysTo(date) {
    if (!date) return null;
    const ms = new Date(`${new Date(date).toISOString().slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime();
    return Math.round(ms / 86400000);
}
const countdown = (d) => (d === null ? 'date not set' : d > 1 ? `in **${d} days**` : d === 1 ? '**tomorrow**' : d === 0 ? '**TONIGHT**' : `${-d} day${d === -1 ? '' : 's'} ago`);

/** "🎪 WrestleMania is in 5 days" for Home (the next planned PLE), or null. */
async function homeLine(guildId) {
    const { rows } = await pool.query(`SELECT name, show_date FROM ples WHERE guild_id = $1 AND status = 'planned' AND (show_date IS NULL OR show_date >= CURRENT_DATE) ORDER BY show_date NULLS LAST, id LIMIT 1`, [guildId]);
    if (!rows[0]) return null;
    return `🎪 **${rows[0].name}** is ${countdown(daysTo(rows[0].show_date))}${rows[0].show_date ? ` (${day(rows[0].show_date)})` : ''}`;
}

async function pleList(interaction, notice = null) {
    const { rows } = await pool.query(`SELECT * FROM ples WHERE guild_id = $1 AND status <> 'cancelled' ORDER BY (status = 'planned') DESC, show_date NULLS LAST, id DESC LIMIT 25`, [interaction.guildId]);
    const staff = isAdmin(interaction);
    const embed = new EmbedBuilder().setColor(0xF1C40F).setTitle('🎪 PLEs')
        .setDescription([`💡 _${staff ? 'Plan the next premium live event: date, brands, qualifiers, #1 contenders, which champions are booked, build-up posts and a press conference.' : 'The premium live events coming up.'}_`, '',
            rows.length ? rows.map((p) => `${p.status === 'done' ? '✅' : '🎪'} **${p.name}**: ${p.show_date ? day(p.show_date) : 'date TBA'}${p.status === 'planned' ? ` (${countdown(daysTo(p.show_date))})` : ''}${p.brands.length ? ` · ${p.brands.map((b) => CARD_BRANDS[b]?.name || b).join(' + ')}` : ''}`).join('\n') : '_Nothing planned yet._'].join('\n'));
    const comps = [];
    if (rows.length) comps.push(select('ui:pe:o', 'Open a PLE…', rows.map((p) => ({ value: String(p.id), label: clip(p.name, 100), description: p.show_date ? day(p.show_date) : 'Date TBA' }))));
    comps.push(row(...(staff ? [btn('ui:pe:n', '➕ Plan a PLE', G)] : []), btn(staff ? 'ui:h:staff' : 'ui:sy:m', staff ? '🛠 Staff' : '🎭 Storylines')));
    return show(interaction, withNotice({ embeds: [embed], components: withHome(comps), allowedMentions: NO_MENTIONS }, notice));
}

/** The matches on the PLE's brands' cards right now. */
async function pleCard(guildId, ple) {
    const { rows } = await pool.query(
        `SELECT cdm.*, cd.brand, cd.division FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id
         WHERE cd.guild_id = $1 AND cd.brand = ANY($2::text[]) ORDER BY cd.brand, cd.division, cdm.position`, [guildId, ple.brands]);
    const ids = [...new Set(rows.flatMap((r) => r.character_ids.map(String)))];
    const { rows: chars } = ids.length ? await pool.query(`SELECT id, name FROM characters WHERE id = ANY($1::bigint[])`, [ids]) : { rows: [] };
    const nm = new Map(chars.map((c) => [String(c.id), c.name]));
    const { rows: titles } = await pool.query(`SELECT id, name FROM titles WHERE guild_id = $1`, [guildId]);
    const tn = new Map(titles.map((t) => [String(t.id), t.name]));
    return rows.map((m) => {
        const half = m.character_ids.length / 2;
        const team = MATCH_CONFIG[m.match_type]?.winnerMode === 'team';
        const who = team ? `${m.character_ids.slice(0, half).map((i) => nm.get(String(i)) || 'TBD').join(' & ')} vs ${m.character_ids.slice(half).map((i) => nm.get(String(i)) || 'TBD').join(' & ')}`
            : m.character_ids.map((i) => nm.get(String(i)) || 'TBD').join(' vs ');
        const sig = `${m.brand}:${m.division}:${[...m.character_ids].map(String).sort().join('-')}:${m.title_id || ''}`;
        return { ...m, ids: m.character_ids.map(String), who, sig, title: m.title_id ? tn.get(String(m.title_id)) : null,
            line: `${who}${m.title_id ? ` 🏆 ${tn.get(String(m.title_id))}` : ''}${require('../utils/cardExtras').line(m, tn.get(String(m.contender_title_id))) ? ` _(${require('../utils/cardExtras').line(m, tn.get(String(m.contender_title_id)))})_` : ''}` };
    });
}

/** Every champion in the PLE's divisions: defending on the card, on the card but not defending, or not booked. */
async function championsCheck(guildId, ple, card) {
    const divs = [...new Set(ple.brands.flatMap((b) => divisionsForBrand(b)))];
    const { rows } = await pool.query(
        `SELECT t.id, t.name, tr.id AS reign_id, COALESCE(tm.name, c.name, tr.reign_char_name) AS holder, tr.character_id, tr.team_id
         FROM titles t JOIN title_reigns tr ON tr.title_id = t.id AND tr.lost_date IS NULL
         LEFT JOIN characters c ON c.id = tr.character_id LEFT JOIN teams tm ON tm.id = tr.team_id
         WHERE t.guild_id = $1 AND t.division = ANY($2::text[]) ORDER BY t.division, t.is_tag_title, t.name`, [guildId, divs]);
    const out = [];
    for (const t of rows) {
        const members = new Set();
        if (t.character_id) members.add(String(t.character_id));
        const { rows: ms } = await pool.query(`SELECT character_id FROM title_reign_members WHERE reign_id = $1 AND character_id IS NOT NULL`, [t.reign_id]);
        ms.forEach((m) => members.add(String(m.character_id)));
        if (t.team_id) (await pool.query(`SELECT character_id FROM team_members WHERE team_id = $1`, [t.team_id])).rows.forEach((m) => members.add(String(m.character_id)));
        const defending = card.some((m) => String(m.title_id) === String(t.id));
        const onCard = card.some((m) => m.ids.some((i) => members.has(i)));
        out.push(`${defending ? '✅' : onCard ? '🟡' : '❌'} **${t.name}**: ${t.holder || 'champion'}${defending ? ' defends' : onCard ? ' is on the card, not defending' : ' isn\'t booked yet'}`);
    }
    return out;
}

async function pleView(interaction, id, notice = null) {
    const guildId = interaction.guildId;
    const ple = await getPle(guildId, id);
    const staff = isAdmin(interaction);
    const card = ple.brands.length ? await pleCard(guildId, ple) : [];
    const { rows: quals } = await pool.query(`SELECT q.*, c.name FROM ple_qualifiers q LEFT JOIN characters c ON c.id = q.character_id WHERE q.ple_id = $1 ORDER BY q.id`, [ple.id]);
    const divs = [...new Set(ple.brands.flatMap((b) => divisionsForBrand(b)))];
    const { rows: conts } = await pool.query(
        `SELECT t.name AS title, COALESCE(c.name, tm.name) AS who FROM contenders ct JOIN titles t ON t.id = ct.title_id
         LEFT JOIN characters c ON c.id = ct.character_id LEFT JOIN teams tm ON tm.id = ct.team_id
         WHERE ct.guild_id = $1 AND ct.status = 'active' AND t.division = ANY($2::text[]) ORDER BY t.name`, [guildId, divs]);
    const embed = new EmbedBuilder().setColor(0xF1C40F).setTitle(`🎪 ${ple.name}`)
        .setDescription([`📅 ${ple.show_date ? `${day(ple.show_date)}, ${countdown(daysTo(ple.show_date))}` : 'Date TBA'}${ple.status === 'done' ? ' · ✅ done' : ''}`,
            `📺 ${ple.brands.length ? ple.brands.map((b) => CARD_BRANDS[b]?.name || b).join(' + ') : '_no brands picked yet_'}`].join('\n'));
    embed.addFields({ name: `🎟 The card (${card.length})`, value: clip(card.length ? card.map((m) => `• ${m.line}`).join('\n') : '_Nothing booked on these brands\' cards yet._', 1024) });
    embed.addFields({ name: '🏁 Qualifiers', value: clip(quals.length ? quals.map((q) => `${q.character_id ? '✅' : '⏳'} ${q.label}${q.name ? `: **${q.name}**` : ''}`).join('\n') : '_No qualifiers._', 1024) });
    embed.addFields({ name: '🎯 #1 contenders', value: clip(conts.length ? conts.map((c) => `**${c.who}** for the ${c.title}`).join('\n') : '_Nobody is #1 contender right now._', 1024) });
    if (ple.brands.length) {
        const champs = await championsCheck(guildId, ple, card);
        embed.addFields({ name: '🏆 Champions check', value: clip(champs.length ? champs.join('\n') : '_No champions in these divisions._', 1024) });
    }
    const comps = [];
    if (staff) {
        comps.push(row(btn(`ui:pe:e:${ple.id}`, '✏️ Name & date'), btn(`ui:pe:b:${ple.id}`, '📺 Brands'), btn(`ui:pe:qa:${ple.id}`, '🏁 Add a qualifier'),
            btn(`ui:pe:ws:${ple.id}`, '📅 Make it the show', Sx, !ple.brands.length)));
        if (quals.length) comps.push(select(`ui:pe:qw:${ple.id}`, '🏁 Set a qualifier winner / remove one…', quals.map((q) => ({ value: String(q.id), label: clip(q.label, 100), description: q.name ? `Won by ${q.name}` : 'Not decided yet' }))));
        comps.push(row(btn(`ui:pe:an:${ple.id}`, '📣 Announce new matches', G, !card.length), btn(`ui:pe:pc:${ple.id}`, '🎤 Press conference', P, !card.length),
            btn(`ui:pe:dn:${ple.id}`, ple.status === 'done' ? '↩ Not done' : '✅ Mark done'), btn(`ui:pe:x:${ple.id}`, '✖ Cancel', D)));
    }
    comps.push(row(btn('ui:pe:l', '◀ PLEs')));
    return show(interaction, withNotice({ embeds: [embed], components: withHome(comps), allowedMentions: NO_MENTIONS }, notice));
}

function pleForm(id, ple = null) {
    return modal(id, ple ? `Edit ${ple.name}` : 'Plan a PLE', [
        { id: 'name', label: 'Name', required: true, max: 40, value: ple?.name, placeholder: 'WrestleMania' },
        { id: 'date', label: 'Date (YYYY-MM-DD, empty = TBA)', max: 10, value: ple?.show_date ? new Date(ple.show_date).toISOString().slice(0, 10) : '', placeholder: '2026-12-20' }]);
}
function readPleForm(interaction) {
    const name = field(interaction, 'name');
    if (!name) throw new UserError('Give the PLE a name.');
    const date = field(interaction, 'date');
    return { name: clip(name, 40), date: date ? require('../utils/dates').parseDate(date) : null };
}

async function announce(interaction, ple) {
    const card = await pleCard(interaction.guildId, ple);
    const done = new Set(ple.announced || []);
    const fresh = card.filter((m) => !done.has(m.sig));
    if (!fresh.length) return '⚠️ Every match on the card was already announced.';
    const posted = await S.postNews(interaction.client, interaction.guildId, { embeds: [S.newsEmbed(`📣 OFFICIAL FOR ${ple.name.toUpperCase()}`,
        [`${fresh.length === 1 ? 'This match is' : 'These matches are'} now official${ple.show_date ? ` for ${day(ple.show_date)}` : ''}:`, '', ...fresh.map((m) => `🔥 ${m.line}`)].join('\n'), S.COLORS.gold)] });
    if (!posted) return S.postedNote(null);
    await pool.query(`UPDATE ples SET announced = $2 WHERE id = $1`, [ple.id, JSON.stringify([...done, ...fresh.map((m) => m.sig)])]);
    return `✅ ${fresh.length} match${fresh.length === 1 ? '' : 'es'} announced. ${S.postedNote(posted)}`;
}

async function pressFacts(guildId, ple) {
    const card = await pleCard(guildId, ple);
    const ids = [...new Set(card.flatMap((m) => m.ids))];
    const { rows: cs } = ids.length ? await pool.query(`SELECT id, name, alignment, bio, catchphrase, popularity FROM characters WHERE id = ANY($1::bigint[])`, [ids]) : { rows: [] };
    const story = await S.recentEvents(guildId, { days: 21, limit: 10 });
    return [`Press conference for ${ple.name}${ple.show_date ? ` on ${day(ple.show_date)}` : ''}.`,
        `The card:\n${card.map((m) => `- ${m.line.replace(/\*\*/g, '')}`).join('\n')}`,
        `The wrestlers:\n${cs.map((c) => `- ${c.name}${[c.alignment, M.starLabel(c.popularity)].filter(Boolean).length ? ` (${[c.alignment, M.starLabel(c.popularity)].filter(Boolean).join(', ')})` : ''}${c.bio ? `: ${clip(c.bio, 160)}` : ''}${c.catchphrase ? ` Catchphrase: "${c.catchphrase}"` : ''}`).join('\n')}`,
        story.length ? `Recent storylines:\n${story.map((e) => `- ${String(e.body).replace(/\*\*/g, '')}`).join('\n')}` : null].filter(Boolean).join('\n\n');
}

// =================================================================== picker hand-off

const PICK_PURPOSES = {
    'mo+': { title: '📈 Change whose momentum?', back: () => 'ui:mo:s' },
    peq: { title: '🏁 Who won the qualifier?', back: (a) => `ui:pe:v:${String(a).split('.')[0]}` }
};
async function onPick(interaction, purpose, arg, id) {
    requireAdmin(interaction, 'do that');
    if (purpose === 'mo+') {
        const c = await char(interaction.guildId, id);
        const s = await M.standing(interaction.guildId, c);
        return interaction.showModal(modal(`ui:mo:am:${c.id}`, `📈 ${c.name} (now ${s.m})`, [
            { id: 'points', label: 'Points to add (use - to take away, e.g. -10)', required: true, max: 4, placeholder: '10' },
            { id: 'reason', label: 'Why? (optional, e.g. great promo on stream)', max: 120 }]));
    }
    if (purpose === 'peq') {
        const [pleId, qid] = String(arg).split('.');
        const c = await char(interaction.guildId, id);
        const { rowCount } = await pool.query(`UPDATE ple_qualifiers q SET character_id = $2 FROM ples p WHERE q.id = $1 AND p.id = q.ple_id AND p.guild_id = $3`, [qid, c.id, interaction.guildId]);
        if (!rowCount) throw new UserError('That qualifier is gone.');
        return pleView(interaction, pleId, `✅ ${c.name} qualified.`);
    }
    throw new UserError('That button is from an older version. Run `/fnlw` again.');
}

// =================================================================== router

async function handle(interaction, parts) {
    const [, kind, a, b] = parts;
    const v = interaction.values?.[0];
    const guildId = interaction.guildId;

    if (kind === 'mo') {
        if (a === 'hl') return hotPanel(interaction, b || 'all');
        if (a === 'p') {
            const mine = await myWrestlers(guildId, interaction.user.id);
            if (!mine.length) throw new UserError('You need an approved wrestler to cut a promo.');
            if (mine.length === 1) return promoForm(interaction, mine[0].id);
            return show(interaction, { content: '🎤 Who is cutting the promo?', embeds: [], components: withHome([select('ui:mo:pw2', 'Pick your wrestler', mine.map((w) => ({ value: String(w.id), label: clip(w.name, 100), description: DIVISION_LABELS[w.division] || w.division }))), row(btn('ui:mo:hl:all', '◀ Back'))]) });
        }
        if (a === 'pw2') return promoForm(interaction, v);
        if (a === 'pm') return promoSave(interaction, b);
        requireAdmin(interaction, 'manage momentum');
        if (a === 's') return staffPanel(interaction);
        if (a === 'th') return titleHints(interaction);
        if (a === 'pw') return powPanel(interaction);
        if (a === 'pws') {
            const { rows } = await pool.query(`SELECT p.*, c.name FROM promos p JOIN characters c ON c.id = p.character_id WHERE p.id = $1 AND p.guild_id = $2`, [v, guildId]);
            const p = rows[0];
            if (!p) throw new UserError('That promo is gone.');
            if (p.potw) return powPanel(interaction, '⚠️ That one was already Promo of the Week.');
            const s = await M.settings(guildId);
            await pool.query(`UPDATE promos SET potw = true WHERE id = $1`, [p.id]);
            await M.award(guildId, p.character_id, s.pow, 'pow', { reason: 'Promo of the Week', ref: `pow:${p.id}`, by: interaction.user.id });
            const link = p.channel_id && p.message_id ? `\n\n[Read it](https://discord.com/channels/${guildId}/${p.channel_id}/${p.message_id})` : '';
            const posted = await S.postNews(interaction.client, guildId, { embeds: [S.newsEmbed('🏅 PROMO OF THE WEEK', `**${p.name}** cut the best promo of the week!\n\n> ${clip(p.body.replace(/\n+/g, ' '), 300)}${link}`, S.COLORS.gold)] });
            return powPanel(interaction, `✅ ${p.name}: Promo of the Week, +${s.pow} momentum. ${S.postedNote(posted)}`);
        }
        if (a === 'se') {
            const s = await M.settings(guildId);
            const keys = b === '1' ? ['promo', 'social', 'interview', 'win', 'title'] : ['promo_min', 'promo_cooldown_h', 'daily_cap', 'half_life_days', 'bounty'];
            if (!interaction.isModalSubmit?.()) return interaction.showModal(modal(`ui:mo:se:${b}`, b === '1' ? 'Momentum: earning' : 'Momentum: limits & fade', keys.map((k) => ({ id: k, label: M.LABELS[k], required: true, max: 4, value: s[k] }))));
            const patch = Object.fromEntries(keys.map((k) => [k, field(interaction, k)]));
            let note = '✅ Saved.';
            try { await M.saveSettings(guildId, patch); } catch (e) { if (!(e instanceof UserError)) throw e; note = `⚠️ ${e.message}`; }
            return staffPanel(interaction, note);
        }
        if (a === 'am') {
            const c = await char(guildId, b);
            const n = Number(field(interaction, 'points'));
            if (!Number.isInteger(n) || n === 0 || Math.abs(n) > 500) return staffPanel(interaction, '⚠️ Points must be a whole number from -500 to 500 (not 0). Nothing was changed.');
            await M.award(guildId, c.id, n, 'staff', { reason: field(interaction, 'reason') || null, by: interaction.user.id });
            await require('../utils/audit').logAudit(guildId, interaction.user.id, 'momentum_changed', { name: c.name, points: n });
            const s = await M.standing(guildId, c);
            return staffPanel(interaction, `✅ ${n > 0 ? '+' : ''}${n} momentum for ${c.name} (now ${s.m}).`);
        }
    }

    if (kind === 'pe') {
        if (a === 'l') return pleList(interaction);
        if (a === 'o') return pleView(interaction, v);
        if (a === 'v') return pleView(interaction, b);
        requireAdmin(interaction, 'plan PLEs');
        if (a === 'n' && !interaction.isModalSubmit?.()) return interaction.showModal(pleForm('ui:pe:n'));
        if (a === 'n') {
            const f = readPleForm(interaction);
            const { rows } = await pool.query(`INSERT INTO ples (guild_id, name, show_date, created_by) VALUES ($1,$2,$3,$4) RETURNING id`, [guildId, f.name, f.date, interaction.user.id]);
            return pleView(interaction, rows[0].id, `✅ ${f.name} planned. Pick its 📺 Brands next.`);
        }
        const ple = await getPle(guildId, b);
        if (a === 'e' && !interaction.isModalSubmit?.()) return interaction.showModal(pleForm(`ui:pe:e:${ple.id}`, ple));
        if (a === 'e') {
            const f = readPleForm(interaction);
            await pool.query(`UPDATE ples SET name = $2, show_date = $3 WHERE id = $1`, [ple.id, f.name, f.date]);
            return pleView(interaction, ple.id, '✅ Saved.');
        }
        if (a === 'b') {
            return show(interaction, { content: `📺 Which brands are on **${ple.name}**?`, embeds: [], components: withHome([select(`ui:pe:bs:${ple.id}`, 'Pick the brands…', Object.entries(CARD_BRANDS).map(([k, x]) => ({ value: k, label: x.name, default: ple.brands.includes(k) })), { min: 1, max: 3 }), row(btn(`ui:pe:v:${ple.id}`, '◀ Back'))]) });
        }
        if (a === 'bs') {
            const picked = (interaction.values || []).filter((x) => CARD_BRANDS[x]);
            await pool.query(`UPDATE ples SET brands = $2 WHERE id = $1`, [ple.id, picked]);
            return pleView(interaction, ple.id, '✅ Brands saved. Their cards are the PLE card.');
        }
        if (a === 'ws') {
            // the brands' next show is this PLE (name and date on the card)
            for (const br of ple.brands) {
                await pool.query(
                    `INSERT INTO card_shows (guild_id, brand, name, show_date, created_by) VALUES ($1,$2,$3,$4,$5)
                     ON CONFLICT (guild_id, brand) DO UPDATE SET name = EXCLUDED.name, show_date = EXCLUDED.show_date, updated_at = now()`, [guildId, br, ple.name, ple.show_date, interaction.user.id]);
            }
            return pleView(interaction, ple.id, `✅ ${ple.brands.map((x) => CARD_BRANDS[x]?.name || x).join(' + ')}'s next show is now **${ple.name}**${ple.show_date ? ` on ${day(ple.show_date)}` : ''}.`);
        }
        if (a === 'qa' && !interaction.isModalSubmit?.()) return interaction.showModal(modal(`ui:pe:qa:${ple.id}`, '🏁 Add a qualifier', [{ id: 'label', label: 'What does it qualify for?', required: true, max: 80, placeholder: 'Money in the Bank ladder match spot' }]));
        if (a === 'qa') {
            await pool.query(`INSERT INTO ple_qualifiers (ple_id, label) VALUES ($1,$2)`, [ple.id, field(interaction, 'label')]);
            return pleView(interaction, ple.id, '✅ Qualifier added. Pick it from the menu to set who won it.');
        }
        if (a === 'qw') {
            const { rows } = await pool.query(`SELECT * FROM ple_qualifiers WHERE id = $1 AND ple_id = $2`, [v, ple.id]);
            if (!rows[0]) throw new UserError('That qualifier is gone.');
            return show(interaction, { content: `🏁 **${rows[0].label}**`, embeds: [], components: withHome([row(btn(`ui:pg:peq:${ple.id}.${rows[0].id}:all:0`, '✅ Who won it?', G), btn(`ui:pe:qd:${ple.id}:${rows[0].id}`, '🗑 Remove it', D), btn(`ui:pe:v:${ple.id}`, '◀ Back'))]) });
        }
        if (a === 'qd') {
            await pool.query(`DELETE FROM ple_qualifiers WHERE id = $1 AND ple_id = $2`, [parts[4], ple.id]);
            return pleView(interaction, ple.id, '✅ Qualifier removed.');
        }
        if (a === 'an') return pleView(interaction, ple.id, await announce(interaction, ple));
        if (a === 'pc') {
            const facts = await pressFacts(guildId, ple);
            return open(interaction, async () => {
                await require('../utils/ai').requireReady(guildId);
                const D_ = require('../utils/aiDrafts');
                const d = await D_.createDraft(guildId, { kind: 'presser', voice: 'jj', facts, ref: `ple:${ple.id}`, createdBy: interaction.user.id });
                const p = await D_.staffPayload(d, `🎤 Jimmy Jefferson's ${ple.name} press conference. Check it, then ✅ Post.`);
                return { ...p, components: [...(p.components || []), row(btn(`ui:pe:v:${ple.id}`, '◀ PLE'))].slice(0, 5) };
            }, { backRows: [row(btn(`ui:pe:v:${ple.id}`, '◀ PLE'))] });
        }
        if (a === 'dn') {
            await pool.query(`UPDATE ples SET status = CASE WHEN status = 'done' THEN 'planned' ELSE 'done' END WHERE id = $1`, [ple.id]);
            return pleView(interaction, ple.id, '✅ Saved.');
        }
        if (a === 'x') {
            await pool.query(`UPDATE ples SET status = 'cancelled' WHERE id = $1`, [ple.id]);
            return pleList(interaction, `✅ ${ple.name} was cancelled.`);
        }
    }
    throw new UserError('That button is from an older version. Run `/fnlw` again.');
}

module.exports = { KINDS, handle, onPick, PICK_PURPOSES, homeLine, onMessage, hotPanel, staffPanel, pleList };
