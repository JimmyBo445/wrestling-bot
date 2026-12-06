// 4.9: @FNLW Guru extras.
//   Information: "what did I miss", tale of the tape poster, promo drafts, shortcut buttons (see ask.js).
//   Member actions (only for the asker's OWN wrestlers, exactly what their buttons allow):
//     sign up for the open show, request finishers/signatures (staff approve), report a match from a screenshot
//     (staff approve, like any report).
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { UserError } = require('../utils/errors');
const { NO_MENTIONS, EPHEMERAL, isAdmin, respond, DIVISION_LABELS } = require('../utils/discordHelpers');

const DAY = 86400000;
const KINDS = ['gr'];
const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
const row = (...b) => new ActionRowBuilder().addComponents(...b);
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// ------------------------------------------------------------------------------------------------ activity

const touched = new Map();
/** Remembers when a member was last around (throttled to once per 10 minutes). Never throws. */
async function touch(guildId, userId) {
    if (!guildId || !userId) return;
    const k = `${guildId}:${userId}`;
    if (Date.now() - (touched.get(k) || 0) < 10 * 60000) return;
    touched.set(k, Date.now());
    if (touched.size > 20000) touched.delete(touched.keys().next().value);
    await pool.query(
        `INSERT INTO member_activity (guild_id, user_id, last_seen) VALUES ($1,$2,now()) ON CONFLICT (guild_id, user_id) DO UPDATE SET last_seen = now()`,
        [guildId, userId]).catch(() => {});
}

async function lastSeen(guildId, userId) {
    const { rows } = await pool.query(`SELECT last_seen FROM member_activity WHERE guild_id = $1 AND user_id = $2`, [guildId, userId]).catch(() => ({ rows: [] }));
    return rows[0]?.last_seen ? new Date(rows[0].last_seen) : null;
}

// ------------------------------------------------------------------------------------------------ what did I miss

async function myChars(guildId, userId, statuses = ['approved']) {
    const { rows } = await pool.query(
        `SELECT c.* FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.guild_id = $1 AND u.discord_id = $2 AND c.status = ANY($3::text[]) ORDER BY c.division, c.name`,
        [guildId, userId, statuses]);
    return rows;
}

/** Facts since the member was last around (1 to 30 days; 7 if we've never seen them). */
async function missedFacts(guildId, userId) {
    const seen = await lastSeen(guildId, userId);
    let days = seen ? (Date.now() - seen.getTime()) / DAY : 7;
    days = Math.min(30, Math.max(1, Math.round(days)));
    const D = require('../utils/leagueDigest');
    const facts = await D.catchUpFacts(guildId, days);
    const mine = await myChars(guildId, userId);
    let personal = '';
    if (mine.length) {
        const ids = mine.map((c) => c.id);
        const { rows } = await pool.query(
            `SELECT DISTINCT m.id FROM matches m JOIN match_participants mp ON mp.match_id = m.id
             WHERE mp.character_id = ANY($1::bigint[]) AND m.created_at > now() - ($2 || ' days')::interval ORDER BY m.id`, [ids, String(days)]);
        const lines = rows.length ? await D.matchLines(guildId, { ids: rows.map((r) => r.id), limit: 20 }) : [];
        const { rows: news } = await pool.query(
            `SELECT body FROM story_events WHERE guild_id = $1 AND character_ids && $2::bigint[] AND created_at > now() - ($3 || ' days')::interval ORDER BY created_at`,
            [guildId, ids, String(days)]).catch(() => ({ rows: [] }));
        personal = [`The member's wrestlers: ${mine.map((c) => c.name).join(', ')}.`,
            `Their matches in this period:\n${lines.length ? lines.join('\n') : 'None.'}`,
            news.length ? `Storyline news about them:\n${news.map((n) => n.body).join('\n')}` : null].filter(Boolean).join('\n');
    }
    return { days, text: `${facts.text}${personal ? `\n\n${personal}` : ''}`, matches: facts.matches };
}

// ------------------------------------------------------------------------------------------------ tale of the tape

async function tapeData(guildId, a, b) {
    const side = async (c0) => {
        const { rows: [c] } = await pool.query(`SELECT * FROM characters WHERE id = $1`, [c0.id]);
        const { rows: [r] } = await pool.query(
            `SELECT COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND mp.is_winner)::int AS w,
                    COUNT(*) FILTER (WHERE m.result_type = 'decisive' AND mp.is_winner = false)::int AS l
             FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = $1`, [c.id]);
        const { rows: reigns } = await pool.query(
            `SELECT t.name, tr.lost_date FROM title_reigns tr JOIN titles t ON t.id = tr.title_id
             WHERE tr.character_id = $1 OR EXISTS (SELECT 1 FROM title_reign_members x WHERE x.reign_id = tr.id AND x.character_id = $1)`, [c.id]);
        const { rows: [lg] } = await pool.query(`SELECT COUNT(*)::int AS n FROM legacy WHERE character_id = $1`, [c.id]).catch(() => ({ rows: [{ n: 0 }] }));
        let streak = null;
        try { const s = await require('../utils/streaks').getStreaks(c.id); if (s.current) streak = `${s.current}${s.direction === 'win' ? 'W' : 'L'}`; } catch (_) { /* none */ }
        const cur = reigns.filter((x) => !x.lost_date).map((x) => x.name);
        return { name: c.name, imageUrl: c.image_url, overall: c.overall, w: r.w, l: r.l, streak, reigns: reigns.length, current: cur.join(', ') || null, legacy: lg?.n || 0, finisher: c.finisher };
    };
    const { rows: hh } = await pool.query(
        `SELECT pa.is_winner AS aw, pb.is_winner AS bw, m.result_type FROM matches m
         JOIN match_participants pa ON pa.match_id = m.id AND pa.character_id = $1
         JOIN match_participants pb ON pb.match_id = m.id AND pb.character_id = $2 WHERE m.guild_id = $3`, [a.id, b.id, guildId]);
    return {
        a: await side(a), b: await side(b),
        h2h: { n: hh.length, a: hh.filter((r) => r.result_type === 'decisive' && r.aw && !r.bw).length, b: hh.filter((r) => r.result_type === 'decisive' && r.bw && !r.aw).length }
    };
}

async function tapePoster(guildId, a, b) {
    const data = await tapeData(guildId, a, b);
    const buf = await require('../cards/tapePoster').renderTapePoster(data);
    return { data, file: new AttachmentBuilder(buf, { name: 'tale-of-the-tape.png' }) };
}

// ------------------------------------------------------------------------------------------------ promo drafts

/** A promo draft for the asker's wrestler. Never posted as a promo (no momentum) — the member posts it themselves. */
async function promoDraft(guildId, userId, request) {
    const ai = require('../utils/ai');
    await ai.requireReady(guildId);
    const mine = await myChars(guildId, userId);
    if (!mine.length) throw new UserError('You need a wrestler first, so I know who\'s cutting the promo. Open `/fnlw` → 🙋 My wrestlers.');
    // which of their wrestlers? the one named in the request, else their first
    const { scoreName } = require('./ask');
    const toks = String(request).toLowerCase().replace(/[^a-z0-9' ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
    const fit = (c) => Math.max(0, ...toks.map((w) => scoreName(w, c.name)));
    const speaker = mine.map((c) => ({ c, s: fit(c) })).sort((x, y) => y.s - x.s)[0].c;
    // who is it about? any other roster name in the request
    const { rows: all } = await pool.query(`SELECT id, name, division, finisher, alignment FROM characters WHERE guild_id = $1 AND status = 'approved' AND id <> $2`, [guildId, speaker.id]);
    const target = all.map((c) => ({ c, s: fit(c) })).filter((x) => x.s >= 55).sort((x, y) => y.s - x.s)[0]?.c || null;
    const facts = [];
    const { readTool } = require('../utils/aiAssistant');
    facts.push(`SPEAKER\n${await readTool(guildId, 'wrestler_details', { name: speaker.name }).catch(() => speaker.name)}`);
    if (target) {
        facts.push(`TARGET\n${await readTool(guildId, 'wrestler_details', { name: target.name }).catch(() => target.name)}`);
        facts.push(`HEAD TO HEAD\n${await readTool(guildId, 'head_to_head', { wrestler1: speaker.name, wrestler2: target.name }).catch(() => '')}`);
    }
    const system = [
        'You write wrestling promos for members of FNLW, an online wrestling league, to use as a DRAFT.',
        `Write it in first person as ${speaker.name}${speaker.alignment ? ` (a ${speaker.alignment})` : ''}.`,
        'Use the real facts given (records, titles, history) and the member\'s idea. Never invent FNLW results or titles.',
        'Promo style: punchy, confident, quotable, 120-220 words, 2-4 short paragraphs. Some swearing is fine if the member\'s request is like that; no slurs, nothing sexual, no real-life personal attacks on the players.',
        'Output ONLY the promo text, no title, no quotes around it.'
    ].join('\n');
    const text = await ai.write({ guildId, feature: 'promo_draft', userId, system, prompt: `Member's request: ${clip(request, 500)}\n\nFacts:\n${facts.filter(Boolean).join('\n\n')}`, maxTokens: 600 });
    return { speaker, target, text };
}

// ------------------------------------------------------------------------------------------------ member actions

/** "sign me up (for RAW) with Cody" → signs that wrestler up on the open sign-up, like the ✋ button. */
async function signUp(client, guildId, userId, who) {
    const S = require('../utils/signupUtils');
    const mine = await myChars(guildId, userId);
    if (!mine.length) throw new UserError('You don\'t have a wrestler yet. Open `/fnlw` → 🙋 My wrestlers to request one.');
    let c = null;
    const q = String(who || '').trim();
    if (q) {
        const { scoreName } = require('./ask');
        const best = mine.map((x) => ({ x, s: scoreName(q, x.name) })).filter((y) => y.s > 0).sort((p, r) => r.s - p.s)[0];
        if (!best) throw new UserError(`**${clip(q, 40)}** isn't one of your wrestlers. Yours: ${mine.map((x) => `**${x.name}**`).join(', ')}.`);
        c = best.x;
    } else if (mine.length === 1) c = mine[0];
    else throw new UserError(`Which one? Say \`@FNLW sign me up with <name>\`. Yours: ${mine.map((x) => `**${x.name}**`).join(', ')}.`);
    const kind = S.kindForDivision(c.division);
    const signup = await S.latestSignup(guildId, { openOnly: true, kind });
    if (!signup || signup.status !== 'open') throw new UserError(`There's no ${kind === S.LUCHA_KIND ? 'LuchaDerpy ' : ''}sign-up open right now. Watch the announcements for the next one.`);
    const { chars } = await S.eligibleCharacters(guildId, userId, signup.kind);
    if (!chars.some((x) => String(x.id) === String(c.id))) throw new UserError(`**${c.name}** can't sign up right now (injured or not approved).`);
    const already = await S.signedUpIds(signup.id);
    if (already.has(String(c.id))) return { content: `✅ **${c.name}** is already signed up for **${signup.title}**.` };
    await S.addEntry(signup, c);
    await S.refreshSignupPost(client, signup);
    return { content: `✋ **${c.name}** is signed up for **${signup.title}**! Staff book the card from the sign-ups.` };
}

async function approvalChannel(client, guildId) {
    const { rows } = await pool.query(`SELECT pending_channel_id, admin_channel_id FROM guilds WHERE guild_id = $1`, [guildId]);
    const id = rows[0]?.pending_channel_id || rows[0]?.admin_channel_id;
    if (!id) return null;
    return client.channels.fetch(id).catch(() => null);
}

function movesEmbed(r, c) {
    const p = r.payload || {};
    const e = new EmbedBuilder().setColor(r.status === 'pending' ? 0xF1C40F : r.status === 'approved' ? 0x2ECC71 : 0x95A5A6)
        .setTitle(`🤼 Moves request: ${c.name}`)
        .setDescription([`From <@${r.requested_by}> (asked @FNLW)`, '',
            p.finisher ? `**Finisher:** ${p.finisher}${c.finisher ? `  _(was: ${c.finisher})_` : ''}` : null,
            p.signatures ? `**Signatures:** ${p.signatures}${c.signatures ? `  _(was: ${c.signatures})_` : ''}` : null].filter((x) => x !== null).join('\n'));
    if (r.status !== 'pending') e.setFooter({ text: `${r.status === 'approved' ? '✅ Approved' : '❌ Denied'}${r.decided_by ? ' by a staff member' : ''}` });
    return e;
}

/** "request finishers for Miz: …" → a request staff approve in the approval channel. */
async function requestMoves(client, guildId, userId, whoText, what, movesText) {
    const mine = await myChars(guildId, userId, ['approved', 'pending']);
    const { scoreName } = require('./ask');
    const best = mine.map((x) => ({ x, s: scoreName(whoText, x.name) })).filter((y) => y.s > 0).sort((p, r) => r.s - p.s)[0];
    if (!best) throw new UserError(mine.length ? `You can only request moves for your own wrestlers: ${mine.map((x) => `**${x.name}**`).join(', ')}.` : 'You don\'t have a wrestler yet.');
    const c = best.x;
    const t = String(movesText || '').trim();
    if (t.length < 3) throw new UserError('Tell me the moves after a colon, like `@FNLW request finishers for Miz: Skull Crushing Finale`.');
    const payload = {};
    const fin = t.match(/finishers?\s*[:-]\s*([^;\n]+)/i), sig = t.match(/(?:signatures?|sigs?)\s*[:-]\s*([^;\n]+)/i);
    if (fin || sig) { if (fin) payload.finisher = fin[1].trim(); if (sig) payload.signatures = sig[1].trim(); }
    else if (/^(sig|signature)/i.test(what)) payload.signatures = t;
    else payload.finisher = t;
    if (payload.finisher) payload.finisher = clip(payload.finisher, 80);
    if (payload.signatures) payload.signatures = clip(payload.signatures.replace(/\s*(&|\band\b|\/)\s*/g, ', '), 200);
    const { rows: [r] } = await pool.query(
        `INSERT INTO guru_requests (guild_id, kind, requested_by, character_id, payload) VALUES ($1,'moves',$2,$3,$4) RETURNING *`,
        [guildId, userId, c.id, JSON.stringify(payload)]);
    const ch = await approvalChannel(client, guildId);
    if (ch?.send) {
        const msg = await ch.send({ embeds: [movesEmbed(r, c)], components: [row(btn(`ui:gr:mok:${r.id}`, '✅ Approve', ButtonStyle.Success), btn(`ui:gr:mno:${r.id}`, '❌ Deny', ButtonStyle.Danger))], allowedMentions: NO_MENTIONS }).catch(() => null);
        if (msg) await pool.query(`UPDATE guru_requests SET channel_id = $2, message_id = $3 WHERE id = $1`, [r.id, ch.id, msg.id]);
    }
    return { content: `📨 Sent to staff: ${payload.finisher ? `finisher **${payload.finisher}**` : ''}${payload.finisher && payload.signatures ? ' and ' : ''}${payload.signatures ? `signatures **${payload.signatures}**` : ''} for **${c.name}**. You'll get a DM when they decide.` };
}

// ---- report from a screenshot ----

const pendingReports = new Map(); // token → { guildId, userId, draftId, position, code, finish, score, proof, at }
const token = () => Math.random().toString(36).slice(2, 10);

/** Reads a 2K results screenshot and drafts the report for the member to confirm (then it goes to staff). */
async function reportFromScreenshot(client, guildId, userId, attachment, note) {
    const R = require('./reports');
    const matches = await R.reportable(guildId, userId);
    if (!matches.length) throw new UserError('You don\'t have any unreported match on the current cards.');
    if (!attachment) throw new UserError('Attach the screenshot of the result to the same message, then ping me with "report this".');
    const ai = require('../utils/ai');
    await ai.requireReady(guildId);
    const { downloadImage } = require('../utils/imageUrl');
    const buf = await downloadImage(attachment.url).catch(() => null);
    if (!buf) throw new UserError('I couldn\'t open that screenshot. Try uploading it again.');
    const media = /png/i.test(attachment.contentType || attachment.name || '') ? 'image/png' : /webp/i.test(attachment.contentType || '') ? 'image/webp' : 'image/jpeg';
    const list = matches.map((m, i) => `${i + 1}. ${R.where(m)}: ${R.vsText(m)}${m.title_name ? ` (for the ${m.title_name})` : ''}${m.stipulation ? ` [${m.stipulation}]` : ''}\n   result codes: ${R.outcomes(m).map((o) => `${o.code} = ${o.label}`).join('; ')}`).join('\n');
    const prompt = [
        'This is a screenshot from a WWE 2K match result. Decide which of the member\'s booked matches it is and who won.',
        `The member's unreported matches:\n${list}`,
        note ? `The member also wrote: ${clip(note, 200)}` : null,
        'Reply with ONLY one line of JSON: {"match": <number from the list>, "code": "<result code>", "finish": "<pinfall|submission|dq|countout|knockout|escape|other or empty>", "score": "<e.g. 2-1 or empty>", "confidence": "<high|medium|low>", "why": "<short reason>"}',
        'If the screenshot doesn\'t show a clear result for any of these matches, use {"match": 0, "why": "..."}.'
    ].filter(Boolean).join('\n\n');
    const res = await ai.chat({ guildId, feature: 'report_read', userId, system: 'You read wrestling video game result screens carefully and answer in JSON only.', maxTokens: 300,
        messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: media, data: buf.toString('base64') } }, { type: 'text', text: prompt }] }] });
    const raw = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    let j = null;
    try { j = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || 'null'); } catch (_) { j = null; }
    const m = j && matches[Number(j.match) - 1];
    if (!m || !R.outcomes(m).some((o) => o.code === String(j.code))) {
        return { content: `🤔 I couldn't match that screenshot to one of your matches${j?.why ? ` (${clip(j.why, 150)})` : ''}. You can report it with the buttons instead: \`/fnlw\` → 🙋 My wrestlers → 📝 Report a result.` };
    }
    const finish = R.parseFinish(j.finish) || null;
    const tk = token();
    pendingReports.set(tk, { guildId, userId, draftId: m.draft_id, position: m.position, code: String(j.code), finish, score: j.score ? clip(String(j.score), 20) : null, proof: { url: attachment.url, name: attachment.name }, at: Date.now() });
    for (const [k, v] of pendingReports) if (Date.now() - v.at > 30 * 60000) pendingReports.delete(k);
    const label = R.outcomes(m).find((o) => o.code === String(j.code)).label;
    const e = new EmbedBuilder().setColor(0xF1C40F).setTitle('📝 Is this right?')
        .setDescription([`**${R.where(m)}:** ${R.vsText(m)}`, `**Result:** ${label}${finish ? ` by ${finish}` : ''}${j.score ? ` (${j.score})` : ''}`,
            j.confidence && j.confidence !== 'high' ? `_I'm not 100% sure (${j.confidence}): ${clip(j.why || '', 150)}_` : null,
            '', 'Press ✅ and it goes to staff to approve, with your screenshot. Only you can press these.'].filter((x) => x !== null).join('\n'));
    return { embeds: [e], components: [row(btn(`ui:gr:rp:${tk}`, '✅ Send to staff', ButtonStyle.Success), btn(`ui:gr:rx:${tk}`, '❌ Cancel'))] };
}


// ------------------------------------------------------------------------------------------------ 🎨 custom wrestler helper (4.10)

const drafts = new Map(); // token → { userId, division, draft, at }
const CUSTOM_DIVS = ['custom', 'custom_womens'];

/** "make me a custom wrestler: a cursed 1920s magician" → a draft (name, bio, finisher, signatures, theme) to edit and send. */
async function customDraft(guildId, userId, idea, division = null) {
    const ai = require('../utils/ai');
    await ai.requireReady(guildId);
    const t = String(idea || '').trim();
    if (t.length < 3) throw new UserError('Tell me the idea, like `@FNLW make me a custom wrestler: a cursed 1920s magician who never speaks`.');
    const system = [
        'You help members of FNLW, an online WWE 2K wrestling league, create an ORIGINAL custom wrestler from their idea.',
        'Never use the name of a real wrestler, celebrity or existing copyrighted character. Keep it fun and wrestling-flavoured.',
        'Reply with ONLY one line of JSON:',
        '{"name": "<max 30 chars>", "division": "custom" (male) or "custom_womens" (female), "alignment": "face|heel|neutral", "bio": "<one punchy line, max 115 chars>",',
        ' "finisher": "<max 35 chars>", "signatures": ["<2-3 moves, each max 30 chars>"], "billed_from": "<max 40 chars>", "catchphrase": "<max 70 chars>",',
        ' "theme_idea": "<the kind of entrance music, max 80 chars; describe a style, never name a copyrighted song>", "look": "<2K appearance ideas: attire, colours, mask, max 160 chars>"}'
    ].join('\n');
    const raw = await ai.write({ guildId, feature: 'custom_draft', userId, system, prompt: `Idea: ${clip(t, 500)}${division ? `\nDivision: ${division}` : ''}`, maxTokens: 500 });
    let d;
    try { d = JSON.parse(String(raw).match(/\{[\s\S]*\}/)?.[0] || ''); } catch (_) { d = null; }
    if (!d?.name) throw new UserError('Lil Jimmy came up blank on that one. Try describing the idea a little differently.');
    d.division = CUSTOM_DIVS.includes(division) ? division : CUSTOM_DIVS.includes(d.division) ? d.division : 'custom';
    if (!['face', 'heel', 'neutral'].includes(String(d.alignment).toLowerCase())) d.alignment = null; else d.alignment = d.alignment.toLowerCase();
    d.name = clip(d.name, 40); d.bio = d.bio ? clip(d.bio, 120) : null; d.finisher = d.finisher ? clip(d.finisher, 40) : null;
    d.signatures = (Array.isArray(d.signatures) ? d.signatures : String(d.signatures || '').split(',')).map((x) => clip(String(x).trim(), 40)).filter(Boolean).slice(0, 4);
    let taken = false;
    try { await require('../utils/characterUtils').assertNameFree(guildId, d.name); } catch (_) { taken = true; }
    const tk = token();
    drafts.set(tk, { userId, division: d.division, draft: d, at: Date.now() });
    for (const [k, v] of drafts) if (Date.now() - v.at > 2 * 3600000) drafts.delete(k);
    const e = new EmbedBuilder().setColor(0xF39C12).setAuthor({ name: '🎨 Lil Jimmy\'s custom wrestler draft' }).setTitle(d.name)
        .setDescription([
            `**${DIVISION_LABELS[d.division]}**${d.alignment ? ` · ${d.alignment}` : ''}${d.billed_from ? ` · from ${d.billed_from}` : ''}`,
            d.bio ? `_${d.bio}_` : null,
            '',
            d.finisher ? `**Finisher:** ${d.finisher}` : null,
            d.signatures.length ? `**Signatures:** ${d.signatures.join(', ')}` : null,
            d.catchphrase ? `**Catchphrase:** "${clip(d.catchphrase, 80)}"` : null,
            d.theme_idea ? `**Entrance music idea:** ${clip(d.theme_idea, 90)}` : null,
            d.look ? `**2K look:** ${clip(d.look, 170)}` : null,
            taken ? '\n⚠️ That name is already taken here, so change it in the form.' : null
        ].filter((x) => x !== null).join('\n'))
        .setFooter({ text: 'Press 🆕 to open the form with this filled in: change anything, add a picture, and send it to staff.' });
    return { embeds: [e], components: [row(btn(`ui:mk:dd:${tk}`, '🆕 Make this wrestler', ButtonStyle.Success), btn('ui:mk:i', '🎲 Another idea'))] };
}
const takeDraft = (tk) => drafts.get(tk) || null;

// ------------------------------------------------------------------------------------------------ 🌐 translate (4.10)

const EN = new Set('the a an and or but to of in on at for with is are was were be been it this that you your i me my we our he she they them his her not do does did have has had will would can just so if all what who how when where why from by as up out about get got like no yes im dont its'.split(' '));
/** True when a text probably isn't English (cheap check before asking Claude). */
function looksForeign(text) {
    const t = String(text || '');
    const letters = t.match(/\p{L}/gu) || [];
    if (letters.length < 12) return false;
    const nonLatin = letters.filter((ch) => !/[a-z]/i.test(ch)).length;
    if (nonLatin / letters.length > 0.25) return true;
    const words = t.toLowerCase().match(/[a-z']+/g) || [];
    if (words.length < 5) return false;
    return words.filter((w) => EN.has(w.replace(/'/g, ''))).length / words.length < 0.12;
}

/** Translates text into English (or another language). Returns null if it's already in that language. */
async function translate(guildId, userId, text, to = 'English') {
    const ai = require('../utils/ai');
    await ai.requireReady(guildId);
    const out = await ai.write({ guildId, feature: 'translate', userId, maxTokens: 900,
        system: `You translate messages from an online wrestling league's Discord into ${to}. Keep the tone, swearing, slang and wrestling terms; keep wrestler names as they are. If the text is already in ${to}, reply with exactly: ALREADY. Output only the translation.`,
        prompt: clip(text, 3500) });
    const r = String(out || '').trim();
    return !r || /^ALREADY\.?$/i.test(r) ? null : r;
}

// ------------------------------------------------------------------------------------------------ buttons

async function handle(interaction) {
    const [, , action, id] = interaction.customId.split(':');
    if (action === 'rp' || action === 'rx') {
        const p = pendingReports.get(id);
        if (!p) return respond(interaction, { content: 'That expired (or the bot restarted). Ping me again with the screenshot.', flags: EPHEMERAL });
        if (p.userId !== interaction.user.id) return respond(interaction, { content: 'Only the person who sent the screenshot can confirm it.', flags: EPHEMERAL });
        pendingReports.delete(id);
        if (action === 'rx') return interaction.update({ content: '❌ Cancelled. Nothing was sent.', embeds: [], components: [] });
        await interaction.deferUpdate();
        const R = require('./reports');
        let text;
        try { text = await R.submitReport(interaction, { draftId: p.draftId, position: p.position, code: p.code, finish: p.finish, score: p.score, notes: 'Read from a screenshot by @FNLW', proof: p.proof }); }
        catch (e) { if (!(e instanceof UserError)) throw e; text = `⚠️ ${e.message}`; }
        return interaction.editReply({ content: text, embeds: [], components: [] });
    }
    if (action === 'mok' || action === 'mno') {
        if (!isAdmin(interaction)) return respond(interaction, { content: 'Only staff can approve these.', flags: EPHEMERAL });
        const { rows: [r] } = await pool.query(`SELECT * FROM guru_requests WHERE id = $1 AND guild_id = $2`, [id, interaction.guildId]);
        if (!r) throw new UserError('That request is gone.');
        const { rows: [c] } = await pool.query(`SELECT * FROM characters WHERE id = $1`, [r.character_id]);
        if (r.status !== 'pending') return interaction.update({ embeds: [movesEmbed(r, c || { name: '?' })], components: [] });
        const ok = action === 'mok';
        if (ok && c) {
            const p = r.payload || {};
            if (p.finisher) await pool.query(`UPDATE characters SET finisher = $2 WHERE id = $1`, [c.id, p.finisher]);
            if (p.signatures) await pool.query(`UPDATE characters SET signatures = $2 WHERE id = $1`, [c.id, p.signatures]);
            await require('../utils/audit').logAudit(interaction.guildId, interaction.user.id, 'moves_request_approved', { character: c.name, ...p }).catch(() => {});
        }
        const { rows: [done] } = await pool.query(`UPDATE guru_requests SET status = $2, decided_by = $3, decided_at = now() WHERE id = $1 RETURNING *`, [r.id, ok ? 'approved' : 'denied', interaction.user.id]);
        try { const u = await interaction.client.users.fetch(r.requested_by); await u.send(`${ok ? '✅' : '❌'} Your moves request for **${c?.name || 'your wrestler'}** was ${ok ? 'approved' : 'denied'}.`); } catch (_) { /* DMs closed */ }
        return interaction.update({ embeds: [movesEmbed(done, c || { name: '?' })], components: [] });
    }
    throw new UserError('That button is from an older version.');
}

module.exports = { KINDS, handle, touch, customDraft, takeDraft, looksForeign, translate, lastSeen, missedFacts, tapeData, tapePoster, promoDraft, signUp, requestMoves, reportFromScreenshot, _pendingReports: pendingReports };
