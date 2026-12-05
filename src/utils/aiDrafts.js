// 3.22: everything the AI writes starts as a draft that staff check first.
// ✅ Post · 🔄 Try again · 🔁 Other voice · ✏️ Edit · ✖ Skip. Nothing reaches the server until staff press ✅.

const { EmbedBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { UserError } = require('./errors');
const ai = require('./ai');
const { VOICES, systemFor } = require('./aiVoices');
const { btn, row, clip, ButtonStyle } = require('./panelKit');
const { NO_MENTIONS } = require('./discordHelpers');

const KIND_LABEL = {
    announce: 'Lil Jimmy announcement', news: 'Breaking News', card: 'Lil Jimmy announces the card',
    title: 'Title change', upset: 'Big upset', question: 'After-show discussion question', wotw: 'Wrestler of the Week'
};

// What the AI is asked to do for each kind. The facts follow.
const ASK = {
    announce: 'Staff want you to announce the following. Announce it in your own voice. Do not add any details staff did not give.',
    news: 'Write a breaking news alert about the following. Do not add details that are not given.',
    card: 'The match card below was just posted. Hype up the show: mention two or three of the matches that stand out (title matches first). Keep it short.',
    title: 'A championship just changed hands. React to it.',
    upset: 'There was a big upset. React to it. The records show why it was a surprise.',
    question: 'The show below just finished. Ask the locker room ONE fun discussion question about what happened, the kind of hot take people will argue about. 1 to 3 sentences. End with the question.',
    wotw: 'Crown the Wrestler of the Week. The first wrestler listed has the best week. Name them, say why using their record, and give a shout-out to one runner-up. Keep it short.'
};

async function guild(guildId) {
    const { rows } = await pool.query(`SELECT * FROM guilds WHERE guild_id = $1`, [guildId]);
    return rows[0] || {};
}

async function generate(guildId, voice, kind, facts, userId) {
    const g = await guild(guildId);
    const prompt = `${ASK[kind] || ''}\n\n${facts}`;
    const text = await ai.write({ guildId, feature: `draft:${kind}`, system: systemFor(voice, g.ai_lore), prompt, maxTokens: 500, userId });
    return clip(text, 3900);
}

async function getDraft(guildId, id) {
    const { rows } = await pool.query(`SELECT * FROM ai_drafts WHERE id = $1 AND guild_id = $2`, [id, guildId]);
    if (!rows[0]) throw new UserError('That draft is gone.');
    return rows[0];
}

/** Makes a draft (calls the AI). Returns the saved row. */
async function createDraft(guildId, { kind, voice = kind === 'news' ? 'news' : 'gm', facts, ref = null, createdBy = 'auto' }) {
    const body = await generate(guildId, voice, kind, facts, createdBy === 'auto' ? null : createdBy);
    const { rows } = await pool.query(
        `INSERT INTO ai_drafts (guild_id, kind, voice, facts, ref, body, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
        [guildId, kind, voice, facts, ref, body, createdBy]);
    return rows[0];
}

/** Where a voice posts. */
function channelFor(g, voice) {
    return voice === 'news' ? (g.ai_news_channel_id || g.ai_gm_channel_id) : g.ai_gm_channel_id;
}

/** The public post. */
function publicEmbed(d) {
    const v = VOICES[d.voice];
    const e = new EmbedBuilder().setColor(v.color).setDescription(d.body).setTimestamp(new Date());
    if (d.voice === 'news') e.setTitle('🚨 FNLW BREAKING NEWS');
    else e.setAuthor({ name: `${v.emoji} ${v.name} · ${v.title}` });
    return e;
}

/** The staff view of a draft, with its buttons. */
async function staffPayload(d, notice = null) {
    const g = await guild(d.guild_id);
    const v = VOICES[d.voice];
    const ch = channelFor(g, d.voice);
    const embed = new EmbedBuilder().setColor(v.color)
        .setAuthor({ name: `📝 Draft · ${KIND_LABEL[d.kind] || d.kind} · as ${v.emoji} ${v.name}` })
        .setDescription(d.body || '_empty_');
    if (d.status === 'posted') {
        embed.setFooter({ text: 'Posted.' });
        return { content: notice || `✅ Posted${d.decided_by ? ` by <@${d.decided_by}>` : ''}${d.posted_channel_id ? ` in <#${d.posted_channel_id}>` : ''}.`, embeds: [embed], components: [], allowedMentions: NO_MENTIONS };
    }
    if (d.status === 'skipped') {
        return { content: notice || `✖ Skipped${d.decided_by ? ` by <@${d.decided_by}>` : ''}. Nothing was posted.`, embeds: [], components: [], allowedMentions: NO_MENTIONS };
    }
    embed.setFooter({ text: `Nothing is posted until staff press ✅. ${ch ? 'It will post in the channel below.' : 'No channel is set for this yet.'}` });
    const other = d.voice === 'news' ? '👔 Write as Lil Jimmy' : '🚨 Write as Breaking News';
    return {
        content: [notice, ch ? `Posts in <#${ch}>.` : '⚠️ Pick a channel first: 🛠 Admin panel → 🤖 AI & Lil Jimmy.'].filter(Boolean).join('\n'),
        embeds: [embed],
        components: [row(
            btn(`ui:aid:p:${d.id}`, '✅ Post', ButtonStyle.Success, !ch),
            btn(`ui:aid:r:${d.id}`, '🔄 Try again'),
            btn(`ui:aid:v:${d.id}`, other),
            btn(`ui:aid:e:${d.id}`, '✏️ Edit'),
            btn(`ui:aid:x:${d.id}`, '✖ Skip', ButtonStyle.Danger))],
        allowedMentions: NO_MENTIONS
    };
}

/** Sends an automatic draft to the staff channel. Quietly does nothing when AI or the staff channel isn't set up. */
async function sendToStaff(guildId, spec) {
    const client = ai.getClient();
    if (!client || !(await ai.ready(guildId))) return null;
    const g = await guild(guildId);
    if (!g.admin_channel_id) return null;
    if (spec.ref) {
        const { rows } = await pool.query(`SELECT 1 FROM ai_drafts WHERE guild_id = $1 AND ref = $2 AND created_at > now() - interval '12 hours'`, [guildId, spec.ref]);
        if (rows.length) return null;
    }
    const ch = await client.channels.fetch(g.admin_channel_id).catch(() => null);
    if (!ch?.send) return null;
    const d = await createDraft(guildId, spec);
    const msg = await ch.send(await staffPayload(d, `🤖 **New AI draft.** Check it before it goes out.`));
    await pool.query(`UPDATE ai_drafts SET staff_channel_id = $2, staff_message_id = $3 WHERE id = $1`, [d.id, ch.id, msg.id]);
    return d;
}

/** Fire-and-forget wrapper for automatic drafts: never breaks the thing that triggered it. */
function later(fn) {
    setImmediate(() => { Promise.resolve().then(fn).catch((e) => console.error('AI draft failed:', e.message)); });
}

// --------------------------------------------------------------------------- staff actions

async function postDraft(client, guildId, id, userId) {
    const d = await getDraft(guildId, id);
    if (d.status !== 'pending') throw new UserError(d.status === 'posted' ? 'That one was already posted.' : 'That draft was skipped.');
    const g = await guild(guildId);
    const chId = channelFor(g, d.voice);
    if (!chId) throw new UserError('Pick a channel first: 🛠 Admin panel → 🤖 AI & Lil Jimmy.');
    const ch = await client.channels.fetch(chId).catch(() => null);
    if (!ch?.send) throw new UserError(`I can't post in <#${chId}>. Check I can see it and send messages there.`);
    const { rowCount } = await pool.query(`UPDATE ai_drafts SET status = 'posted', decided_by = $3, decided_at = now(), posted_channel_id = $4 WHERE id = $1 AND guild_id = $2 AND status = 'pending'`, [id, guildId, userId, chId]);
    if (!rowCount) throw new UserError('Someone else already handled that draft.');
    const msg = await ch.send({ embeds: [publicEmbed(d)], allowedMentions: NO_MENTIONS });
    await pool.query(`UPDATE ai_drafts SET posted_message_id = $2 WHERE id = $1`, [id, msg.id]);
    return getDraft(guildId, id);
}

async function retryDraft(guildId, id, userId, { switchVoice = false } = {}) {
    const d = await getDraft(guildId, id);
    if (d.status !== 'pending') throw new UserError('That draft is already done.');
    const voice = switchVoice ? (d.voice === 'news' ? 'gm' : 'news') : d.voice;
    // a manual announcement switched to news (or back) keeps the same facts; the ask follows the voice
    const kind = switchVoice && ['announce', 'news'].includes(d.kind) ? (voice === 'news' ? 'news' : 'announce') : d.kind;
    const body = await generate(guildId, voice, kind, d.facts, userId);
    await pool.query(`UPDATE ai_drafts SET body = $2, voice = $3, kind = $4 WHERE id = $1`, [id, body, voice, kind]);
    return getDraft(guildId, id);
}

async function editDraft(guildId, id, text) {
    const d = await getDraft(guildId, id);
    if (d.status !== 'pending') throw new UserError('That draft is already done.');
    if (!text.trim()) throw new UserError('The text can\'t be empty. Press ✖ Skip to drop it.');
    await pool.query(`UPDATE ai_drafts SET body = $2 WHERE id = $1`, [id, text.trim().slice(0, 3900)]);
    return getDraft(guildId, id);
}

async function skipDraft(guildId, id, userId) {
    await pool.query(`UPDATE ai_drafts SET status = 'skipped', decided_by = $3, decided_at = now() WHERE id = $1 AND guild_id = $2 AND status = 'pending'`, [id, guildId, userId]);
    return getDraft(guildId, id);
}

// --------------------------------------------------------------------------- automatic moments

/** After a match is logged: title changes and big upsets. */
function afterMatch(guildId, result) {
    if (!ai.configured()) return;
    later(async () => {
        const g = await guild(guildId);
        if (!g.ai_auto_titles || result.resultType !== 'decisive') return;
        const winners = result.characters.filter((_, i) => result.winnerIdx.includes(i));
        const losers = result.characters.filter((_, i) => !result.winnerIdx.includes(i));
        const D = require('./leagueDigest');
        const line = (await D.matchLines(guildId, { ids: [result.matchId], limit: 1 }))[0] || '';
        const type = result.effect?.type;
        if (type === 'title_change' || type === 'new_reign') {
            const prev = type === 'title_change' && result.effect?.dethroned?.name ? `Previous champion: ${result.effect.dethroned.name}.` : '';
            return sendToStaff(guildId, { kind: 'title', ref: `match:${result.matchId}`, facts: `The match: ${line}\nNew champion: ${winners.map((c) => c.name).join(' & ')} won the ${result.title?.name}. ${prev}\nThey beat: ${losers.map((c) => c.name).join(', ')}.` });
        }
        if (result.teamMode || winners.length !== 1) return;
        const rec = async (id) => {
            const { rows } = await pool.query(
                `SELECT COUNT(*) FILTER (WHERE mp.is_winner)::int AS w, COUNT(*) FILTER (WHERE mp.is_winner = false)::int AS l
                 FROM match_participants mp JOIN matches m ON m.id = mp.match_id
                 WHERE mp.character_id = $1 AND m.result_type = 'decisive' AND m.id <> $2`, [id, result.matchId]);
            return rows[0];
        };
        const w = await rec(winners[0].id);
        const pct = (r) => (r.w + r.l ? (r.w * 100) / (r.w + r.l) : 0);
        for (const l of losers) {
            const lr = await rec(l.id);
            if (w.w + w.l >= 5 && lr.w + lr.l >= 5 && pct(lr) - pct(w) >= 25) {
                return sendToStaff(guildId, { kind: 'upset', ref: `match:${result.matchId}`, facts: `The match: ${line}\nWinner's record before tonight: ${winners[0].name} ${w.w}-${w.l}.\nLoser's record before tonight: ${l.name} ${lr.w}-${lr.l}.` });
            }
        }
    });
}

/** A card was posted for a brand. */
function cardPosted(guildId, brand) {
    if (!ai.configured()) return;
    later(async () => {
        const g = await guild(guildId);
        if (!g.ai_auto_card) return;
        const svc = require('./cardService');
        const drafts = (await svc.brandDrafts(guildId, brand)).filter((d) => d.n > 0);
        if (!drafts.length) return;
        const parts = [];
        for (const d of drafts) parts.push(`${svc.cardLabel(d)}:\n${(await svc.describeCard(d)).replace(/<@!?\d+>/g, '')}`);
        const show = await svc.getShow(guildId, brand).catch(() => null);
        const facts = `Show: ${svc.brandLabel(brand)}${show?.name ? ` "${show.name}"` : ''}${show?.show_date ? ` on ${new Date(show.show_date).toDateString()}` : ''}\n\n${parts.join('\n\n')}`;
        await sendToStaff(guildId, { kind: 'card', ref: `card:${brand}:${drafts.map((d) => d.updated_at && new Date(d.updated_at).getTime()).join(',')}`, facts });
    });
}

/** Every match on a brand's card has been logged. */
function showFinished(guildId, brand) {
    if (!ai.configured()) return;
    later(async () => {
        const g = await guild(guildId);
        if (!g.ai_auto_question) return;
        const { rows } = await pool.query(
            `SELECT cdm.match_id FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id
             WHERE cd.guild_id = $1 AND cd.brand = $2 AND cdm.match_id IS NOT NULL`, [guildId, brand]);
        if (!rows.length) return;
        const lines = await require('./leagueDigest').matchLines(guildId, { ids: rows.map((r) => r.match_id), limit: 40 });
        const svc = require('./cardService');
        await sendToStaff(guildId, { kind: 'question', ref: `show:${brand}:${rows.map((r) => r.match_id).sort().join(',')}`, facts: `Show: ${svc.brandLabel(brand)}\nResults:\n${lines.join('\n')}` });
    });
}

/** Mondays: Lil Jimmy's Wrestler of the Week (called by the hourly scheduler). */
async function weeklyWotw(g, key) {
    if (!g.ai_auto_wotw) return null;
    const D = require('./leagueDigest');
    const end = new Date();
    const start = new Date(end.getTime() - 7 * D.DAY);
    const best = await D.bestInWindow(g.guild_id, start, end, 4);
    if (!best.length) return null;
    const { DIVISION_LABELS } = require('./discordHelpers');
    const facts = `This past week's best records:\n${best.map((b) => `${b.name} (${DIVISION_LABELS[b.division] || b.division}): ${b.w}-${b.l}${b.tw ? `, ${b.tw} title match win${b.tw === 1 ? '' : 's'}` : ''}`).join('\n')}`;
    return sendToStaff(g.guild_id, { kind: 'wotw', ref: `wotw:${key}`, facts });
}

module.exports = {
    KIND_LABEL, createDraft, getDraft, staffPayload, publicEmbed, sendToStaff, postDraft, retryDraft, editDraft, skipDraft,
    afterMatch, cardPosted, showFinished, weeklyWotw, channelFor
};
