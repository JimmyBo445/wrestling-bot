// 4.10: wrestler pictures.
//   ✂️ Picture check: is a wrestler's picture a clean cut-out (see-through background) the cards can cut out?
//      Members with a background get a button to ask staff to cut it out; staff get a list of every one.
//   📥 Download: the picture of the wrestler you're looking at, as a file to save.
//   ui:pc:ask:<charId>   member asks staff to cut out the background
//   ui:pc:up:<reqId>     staff: upload the cut-out (a form with a file upload)   ui:pc:upm:<reqId> the form
//   ui:pc:no:<reqId>     staff: dismiss
//   ui:pc:dl:<charId>    download the picture
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder, ModalBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { UserError } = require('../utils/errors');
const { NO_MENTIONS, EPHEMERAL, isAdmin, respond, DIVISION_LABELS } = require('../utils/discordHelpers');

const KINDS = ['pc'];
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row = (...b) => new ActionRowBuilder().addComponents(...b);
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// ------------------------------------------------------------------------------------------------ the check

/** Is this picture a cut-out? Uses the same test the show cards use (see-through corners, or an old upload on the dark backdrop). */
async function isCutoutBuffer(buf) {
    const { loadImage } = require('@napi-rs/canvas');
    const img = await loadImage(buf);
    return require('../cards/tvCard').prepare(img).cutout;
}

/** 'none' (no picture) · 'cutout' · 'background' · 'unknown' (couldn't read it). Cached until the picture changes. */
async function status(c) {
    if (!c?.image_url) return 'none';
    const { rows } = await pool.query(`SELECT image_key, cutout FROM picture_checks WHERE character_id = $1`, [c.id]).catch(() => ({ rows: [] }));
    if (rows[0] && rows[0].image_key === c.image_url) return rows[0].cutout ? 'cutout' : 'background';
    let cut;
    try {
        const buf = await require('../utils/imageUrl').fetchImageBuffer(c.image_url);
        if (!buf) return 'unknown';
        cut = await isCutoutBuffer(buf);
    } catch (_) { return 'unknown'; }
    await pool.query(
        `INSERT INTO picture_checks (character_id, image_key, cutout) VALUES ($1,$2,$3)
         ON CONFLICT (character_id) DO UPDATE SET image_key = EXCLUDED.image_key, cutout = EXCLUDED.cutout, checked_at = now()`,
        [c.id, c.image_url, cut]).catch(() => {});
    return cut ? 'cutout' : 'background';
}

const BG_TIP = 'A **PNG render with a see-through background** looks best: the cards cut the wrestler out and put them in front of the graphics.';

/** A line for replies after a picture is saved: null when it's a clean cut-out. */
async function noteFor(characterId) {
    const { rows: [c] } = await pool.query(`SELECT id, image_url FROM characters WHERE id = $1`, [characterId]);
    if (!c) return null;
    if (await status(c) !== 'background') return null;
    return `⚠️ That picture has a background, so the cards can't cut the wrestler out. ${BG_TIP} Or press ✂️ **Ask staff to cut it out** in 🙋 My wrestlers.`;
}

/** Staff list: approved wrestlers whose picture has a background. */
async function backgroundList(guildId) {
    const { rows } = await pool.query(
        `SELECT id, name, division, image_url FROM characters WHERE guild_id = $1 AND status = 'approved' AND image_url IS NOT NULL
           AND NOT (division = 'luchaderpy' AND base_character_id IS NOT NULL)
         ORDER BY division, lower(name)`, [guildId]);
    const out = [];
    let unknown = 0;
    for (const c of rows) {
        const s = await status(c);
        if (s === 'background') out.push(c);
        else if (s === 'unknown') unknown++;
    }
    return { list: out, checked: rows.length, unknown };
}

async function backgroundText(guildId) {
    const { list, checked, unknown } = await backgroundList(guildId);
    const by = new Map();
    for (const r of list) { if (!by.has(r.division)) by.set(r.division, []); by.get(r.division).push(r.name); }
    const lines = list.length ? [...by].map(([d, ns]) => `**${DIVISION_LABELS[d] || d}** (${ns.length}): ${ns.join(', ')}`) : ['🎉 Every picture is a clean cut-out.'];
    const text = [`✂️ **Pictures with a background: ${list.length}** (of ${checked} checked${unknown ? `, ${unknown} couldn't be opened` : ''})`,
        'The cards can\'t cut these wrestlers out, so they show as a photo in a box. Upload a PNG render with a see-through background (🙋 My wrestlers → 🖼 Picture, or `/character picture`).', '', ...lines].join('\n');
    return text.length > 1900 ? `${text.slice(0, 1880)}\n…and more` : text;
}

// ------------------------------------------------------------------------------------------------ download

const fileName = (name, buf) => {
    const ext = buf[0] === 0x89 ? 'png' : buf[0] === 0xFF ? 'jpg' : buf.slice(8, 12).toString() === 'WEBP' ? 'webp' : buf.slice(0, 3).toString() === 'GIF' ? 'gif' : 'png';
    return `${String(name).replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'wrestler'}.${ext}`;
};

async function download(interaction, charId) {
    const { rows: [c] } = await pool.query(`SELECT id, name, image_url, base_character_id, division FROM characters WHERE id = $1 AND guild_id = $2`, [charId, interaction.guildId]);
    if (!c) throw new UserError('That wrestler doesn\'t exist anymore.');
    let url = c.image_url;
    if (!url && c.division === 'luchaderpy' && c.base_character_id) url = (await pool.query(`SELECT image_url FROM characters WHERE id = $1`, [c.base_character_id])).rows[0]?.image_url;
    if (!url) return respond(interaction, { content: `**${c.name}** doesn't have a picture yet.`, flags: EPHEMERAL });
    const buf = await require('../utils/imageUrl').fetchImageBuffer(url);
    if (!buf) return respond(interaction, { content: 'I couldn\'t open that picture right now. Try again in a bit.', flags: EPHEMERAL });
    return respond(interaction, { content: `📥 **${c.name}**: open the picture and use the download button to save it.`, files: [new AttachmentBuilder(buf, { name: fileName(c.name, buf) })], flags: EPHEMERAL });
}

// ------------------------------------------------------------------------------------------------ ask staff to cut it out

async function approvalChannel(client, guildId) {
    const { rows } = await pool.query(`SELECT pending_channel_id, admin_channel_id FROM guilds WHERE guild_id = $1`, [guildId]);
    const id = rows[0]?.pending_channel_id || rows[0]?.admin_channel_id;
    return id ? client.channels.fetch(id).catch(() => null) : null;
}

function requestEmbed(r, c) {
    const e = new EmbedBuilder().setColor(r.status === 'pending' ? 0xF1C40F : r.status === 'approved' ? 0x2ECC71 : 0x95A5A6)
        .setTitle(`✂️ Cut out the background: ${c?.name || 'a wrestler'}`)
        .setDescription(r.status === 'pending'
            ? `<@${r.requested_by}> asked for the background to be cut out of this picture.\nMake a PNG with a see-through background, then press 📤 **Upload the cut-out**.`
            : r.status === 'approved' ? '✅ Done: the cut-out is uploaded.' : '❌ Dismissed.');
    return e;
}

async function askCutout(interaction, charId) {
    const { rows: [c] } = await pool.query(
        `SELECT c.*, u.discord_id AS owner_discord_id FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = $1 AND c.guild_id = $2`, [charId, interaction.guildId]);
    if (!c) throw new UserError('That wrestler doesn\'t exist anymore.');
    if (c.owner_discord_id !== interaction.user.id && !isAdmin(interaction)) throw new UserError('You can only ask about your own wrestlers.');
    if (!c.image_url) throw new UserError(`**${c.name}** doesn't have a picture yet.`);
    const { rows: open } = await pool.query(`SELECT id FROM guru_requests WHERE character_id = $1 AND kind = 'cutout' AND status = 'pending'`, [c.id]);
    if (open.length) return respond(interaction, { content: `✂️ Staff already have a request to cut out **${c.name}**'s picture. You'll get a DM when it's done.`, flags: EPHEMERAL });
    const buf = await require('../utils/imageUrl').fetchImageBuffer(c.image_url);
    const { rows: [r] } = await pool.query(
        `INSERT INTO guru_requests (guild_id, kind, requested_by, character_id, payload) VALUES ($1,'cutout',$2,$3,$4) RETURNING *`,
        [interaction.guildId, interaction.user.id, c.id, JSON.stringify({ name: c.name })]);
    const ch = await approvalChannel(interaction.client, interaction.guildId);
    if (ch?.send) {
        const files = buf ? [new AttachmentBuilder(buf, { name: fileName(c.name, buf) })] : [];
        const e = requestEmbed(r, c);
        if (files.length) e.setImage(`attachment://${files[0].name}`);
        const msg = await ch.send({ embeds: [e], files, components: [row(btn(`ui:pc:up:${r.id}`, '📤 Upload the cut-out', ButtonStyle.Success), btn(`ui:pc:no:${r.id}`, '❌ Dismiss', ButtonStyle.Danger))], allowedMentions: NO_MENTIONS }).catch(() => null);
        if (msg) await pool.query(`UPDATE guru_requests SET channel_id = $2, message_id = $3 WHERE id = $1`, [r.id, ch.id, msg.id]);
    }
    return respond(interaction, { content: `✂️ Sent to staff! They'll cut the background out of **${c.name}**'s picture and you'll get a DM when it's done.`, flags: EPHEMERAL });
}

function uploadForm(reqId, name) {
    const { LabelBuilder, FileUploadBuilder } = require('discord.js');
    return new ModalBuilder().setCustomId(`ui:pc:upm:${reqId}`).setTitle(clip(`${name}: cut-out picture`, 45)).addLabelComponents(
        new LabelBuilder().setLabel('The cut-out (PNG, see-through background)').setFileUploadComponent(new FileUploadBuilder().setCustomId('pic').setRequired(true).setMaxValues(1)));
}

async function decide(interaction, reqId, ok, buffer = null) {
    const { rows: [r] } = await pool.query(`SELECT * FROM guru_requests WHERE id = $1 AND guild_id = $2 AND kind = 'cutout'`, [reqId, interaction.guildId]);
    if (!r) throw new UserError('That request is gone.');
    const { rows: [c] } = await pool.query(`SELECT * FROM characters WHERE id = $1`, [r.character_id]);
    if (r.status !== 'pending') return interaction.update({ embeds: [requestEmbed(r, c)], components: [], files: [], attachments: [] });
    if (ok && c && buffer) {
        const { saveCharacterImage } = require('../utils/imageUrl');
        const url = await saveCharacterImage(c.id, buffer);
        await pool.query(`UPDATE characters SET image_url = $1 WHERE guild_id = $3 AND (id = $2 OR base_character_id = $2)`, [url, c.id, interaction.guildId]);
        await require('../utils/audit').logAudit(interaction.guildId, interaction.user.id, 'character_edited', { id: c.id, changed: ['picture (cut-out)'] }).catch(() => {});
    }
    const { rows: [done] } = await pool.query(`UPDATE guru_requests SET status = $2, decided_by = $3, decided_at = now() WHERE id = $1 RETURNING *`, [r.id, ok ? 'approved' : 'denied', interaction.user.id]);
    try {
        const u = await interaction.client.users.fetch(r.requested_by);
        await u.send(ok ? `✂️ Staff cut the background out of **${c?.name}**'s picture. Check out the new trading card!` : `Staff didn't cut out **${c?.name || 'your wrestler'}**'s picture this time. A PNG render with a see-through background works best.`);
    } catch (_) { /* DMs closed */ }
    return interaction.update({ embeds: [requestEmbed(done, c)], components: [], files: [], attachments: [] });
}

// ------------------------------------------------------------------------------------------------ buttons

async function handle(interaction) {
    const [, , action, id] = interaction.customId.split(':');
    if (action === 'dl') return download(interaction, id);
    if (action === 'ask') return askCutout(interaction, id);
    if (!isAdmin(interaction)) return respond(interaction, { content: 'Only staff can do that.', flags: EPHEMERAL });
    if (action === 'no') return decide(interaction, id, false);
    if (action === 'up') {
        const { rows: [r] } = await pool.query(`SELECT g.*, c.name FROM guru_requests g LEFT JOIN characters c ON c.id = g.character_id WHERE g.id = $1 AND g.guild_id = $2`, [id, interaction.guildId]);
        if (!r) throw new UserError('That request is gone.');
        return interaction.showModal(uploadForm(id, r.name || 'Wrestler'));
    }
    if (action === 'upm') {
        let f = null;
        try { const files = interaction.fields.getUploadedFiles('pic'); f = files && [...files.values()][0]; } catch (_) { f = null; }
        if (!f) throw new UserError('No picture was attached, so nothing changed.');
        let buf;
        try { buf = await require('../utils/imageUrl').processUpload(f); } catch (err) { throw new UserError(`Picture problem: ${err.message}`); }
        let warn = '';
        try { if (!(await isCutoutBuffer(buf))) warn = '⚠️ Heads up: that picture still has a background. '; } catch (_) { /* fine */ }
        if (warn) return respond(interaction, { content: `${warn}Nothing was saved. Upload a PNG with a see-through background.`, flags: EPHEMERAL });
        return decide(interaction, id, true, buf);
    }
    throw new UserError('That button is from an older version.');
}

const askButton = (charId) => btn(`ui:pc:ask:${charId}`, '✂️ Ask staff to cut it out');
const downloadButton = (charId) => btn(`ui:pc:dl:${charId}`, '📥 Picture');

module.exports = { KINDS, handle, status, noteFor, isCutoutBuffer, backgroundList, backgroundText, download, askCutout, askButton, downloadButton, fileName };
