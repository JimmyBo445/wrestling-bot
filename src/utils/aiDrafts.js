// 3.22: everything the AI writes starts as a draft that staff check first.
// ✅ Post · 🔄 Try again · 🔁 Other voice · ✏️ Edit · ✖ Skip. Nothing reaches the server until staff press ✅.

const { EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { UserError } = require('./errors');
const ai = require('./ai');
const { VOICES, systemFor } = require('./aiVoices');
const { btn, row, clip, ButtonStyle } = require('./panelKit');
const { NO_MENTIONS } = require('./discordHelpers');

const KIND_LABEL = {
    announce: 'Lil Jimmy announcement', news: 'Breaking News', card: 'Lil Jimmy announces the card',
    title: 'Title change', upset: 'Big upset', question: 'After-show discussion question', wotw: 'Wrestler of the Week',
    dirt: 'The Dirtsheets', mailbag: 'Mailbag answer', segment: 'Backstage segment', weekly: 'FNLW Weekly', reaction: 'Lil Jimmy reacts', hype: 'Lil Jimmy hypes a rivalry',
    commentary: 'Commentary recap', previously: 'Previously on… hype package', // 4.4
    presser: 'PLE press conference' // 4.5
};

// What the AI is asked to do for each kind. The facts follow.
const ASK = {
    announce: 'Staff want you to announce the following. Announce it in your own voice. Do not add any details staff did not give.',
    news: 'Write a breaking news alert about the following. Do not add details that are not given.',
    card: 'The match card below was just posted. Hype up the show: mention two or three of the matches that stand out (title matches first). Keep it short.',
    title: 'A championship just changed hands. React to it.',
    upset: 'There was a big upset. React to it. The records show why it was a surprise.',
    question: 'The show below just finished. Ask the locker room ONE fun discussion question about what happened, the kind of hot take people will argue about. 1 to 3 sentences. End with the question.',
    dirt: 'Write today\'s edition of The Dirtsheets from the facts below.',
    hype: 'These two have a heated rivalry (facts below). Hype it up as the GM and tease that something big is coming. Do NOT announce a match or decision.',
    segment: 'Write this backstage segment. Staff\'s idea for what happens is first; the wrestlers in it follow.',
    weekly: 'Write this week\'s FNLW Weekly from the facts below.',
    reaction: 'Two wrestlers are going back and forth on social media (their posts are below). React to it as the GM: hype it up, maybe tease that you\'re watching. Do NOT announce a match or decision.',
    mailbag: 'A member sent this question to your mailbag. Answer it in your voice in 2 to 4 sentences. Never promise a match, title shot or decision; if it needs one, say you\'ll look into it in a fun way.',
    commentary: 'The show below just finished. Recap it as your commentary team (facts below).',
    previously: 'Write the "Previously on FNLW..." hype package for this rivalry from the facts below.',
    presser: 'Write the press conference for this PLE as a scene: you host it and ask the wrestlers on the card pointed questions; they answer in character (match their alignment and bios, 1 or 2 lines each). Format each line as **Name:** what they say. 12 to 20 lines. Never say who will win.',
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
async function createDraft(guildId, { kind, voice = ({ news: 'news', dirt: 'dirt', segment: 'scene', weekly: 'weekly' })[kind] || 'gm', facts, ref = null, createdBy = 'auto', extra = null }) {
    const body = await generate(guildId, voice, kind, facts, createdBy === 'auto' ? null : createdBy);
    const { rows } = await pool.query(
        `INSERT INTO ai_drafts (guild_id, kind, voice, facts, ref, body, created_by, extra) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
        [guildId, kind, voice, facts, ref, body, createdBy, extra ? JSON.stringify(extra) : null]);
    return rows[0];
}

/** 3.25: a Dirtsheets draft split into its rumors (paragraphs, or lines when it's one block). */
function itemsOf(body) {
    const text = String(body || '').trim();
    const paras = text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean);
    if (paras.length > 1) return { items: paras, sep: '\n\n' };
    return { items: text.split('\n').map((x) => x.trim()).filter(Boolean), sep: '\n' };
}

/** 3.25: 🗑 cuts the picked rumors out of a draft; the rest stays word for word. */
async function cutItems(guildId, id, picks) {
    const d = await getDraft(guildId, id);
    if (d.status !== 'pending') throw new UserError('That draft is already done.');
    const { items, sep } = itemsOf(d.body);
    const drop = new Set((picks || []).map(Number));
    const keep = items.filter((_, i) => !drop.has(i));
    if (!drop.size) throw new UserError('Pick at least one rumor to cut.');
    if (!keep.length) throw new UserError('That would cut everything. Press ✖ Skip to drop the whole column.');
    await pool.query(`UPDATE ai_drafts SET body = $2 WHERE id = $1`, [id, keep.join(sep)]);
    return getDraft(guildId, id);
}

/** Where a voice posts. */
function channelFor(g, voice) {
    if (String(voice).startsWith('booth_')) return g.commentary_channel_id; // 4.4
    if (voice === 'previously') return g.ai_news_channel_id || g.ai_gm_channel_id;
    if (voice === 'jj') return g.ai_promo_channel_id || g.ai_gm_channel_id; // 4.5: press conferences
    if (voice === 'dirt') return g.ai_dirt_channel_id;
    if (voice === 'scene') return g.ai_promo_channel_id || g.ai_gm_channel_id;
    if (voice === 'weekly') return g.ai_weekly_channel_id || g.ai_gm_channel_id;
    return voice === 'news' ? (g.ai_news_channel_id || g.ai_gm_channel_id) : g.ai_gm_channel_id;
}

/** The public post. */
function publicEmbed(d) {
    const v = VOICES[d.voice];
    const e = new EmbedBuilder().setColor(v.color).setDescription(d.body).setTimestamp(new Date());
    if (d.voice === 'news') e.setTitle('🚨 FNLW BREAKING NEWS');
    else if (d.voice === 'dirt') e.setTitle('📰 THE DIRTSHEETS').setFooter({ text: 'Rumors. Unconfirmed. Probably.' });
    else if (d.voice === 'scene') e.setTitle('🎬 Backstage…');
    else if (d.voice === 'weekly') e.setTitle('📺 FNLW WEEKLY').setFooter({ text: 'This week in FNLW' });
    else if (String(d.voice).startsWith('booth_')) e.setTitle(`🎙 ${v.name}${d.extra?.venue ? ` · Live from ${d.extra.venue}` : ''}`).setFooter({ text: v.title }); // 4.4
    else if (d.voice === 'previously') e.setTitle('🎞 PREVIOUSLY ON FNLW…');
    else if (d.kind === 'presser') e.setTitle('🎤 PRESS CONFERENCE').setFooter({ text: 'Hosted by Jimmy Jefferson' });
    else e.setAuthor({ name: `${v.emoji} ${v.name} · ${v.title}` });
    if (d.kind === 'mailbag') {
        e.setTitle(`📬 Lil Jimmy's Mailbag${d.official ? ' · ✅ OFFICIAL' : ''}`);
        if (d.extra?.question) e.setDescription(`**<@${d.extra.asker}> asks:** ${d.extra.question}\n\n${d.body}`);
        if (d.official) e.setFooter({ text: '✅ This answer is official.' });
    }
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
        return {
            content: notice || `✅ Posted${d.decided_by ? ` by <@${d.decided_by}>` : ''}${d.posted_channel_id ? ` in <#${d.posted_channel_id}>` : ''}.`, embeds: [embed],
            components: d.posted_message_id ? [row(btn(`ui:aid:del:${d.id}`, '🗑 Take it down', ButtonStyle.Danger))] : [], allowedMentions: NO_MENTIONS
        };
    }
    if (d.status === 'removed') {
        return { content: notice || `🗑 Taken down${d.decided_by ? ` by <@${d.decided_by}>` : ''}.`, embeds: [embed], components: [], allowedMentions: NO_MENTIONS };
    }
    if (d.status === 'skipped') {
        return { content: notice || `✖ Skipped${d.decided_by ? ` by <@${d.decided_by}>` : ''}. Nothing was posted.`, embeds: [], components: [], allowedMentions: NO_MENTIONS };
    }
    embed.setFooter({ text: `Nothing is posted until staff press ✅. ${ch ? 'It will post in the channel below.' : 'No channel is set for this yet.'}` });
    const other = d.voice === 'news' ? '👔 Write as Lil Jimmy' : '🚨 Write as Breaking News';
    const canSwitch = !['dirt', 'mailbag', 'segment', 'weekly', 'commentary', 'previously', 'presser'].includes(d.kind);
    if (d.kind === 'mailbag' && d.extra?.question) embed.setDescription(`**Question:** ${d.extra.question}\n\n${d.body || '_empty_'}`);
    return {
        content: [notice, ch ? `Posts in <#${ch}>.` : '⚠️ Pick a channel first: 🛠 Staff → 🤖 AI & Lil Jimmy.'].filter(Boolean).join('\n'),
        embeds: [embed],
        components: [row(
            btn(`ui:aid:p:${d.id}`, '✅ Post', ButtonStyle.Success, !ch),
            btn(`ui:aid:r:${d.id}`, '🔄 Try again'),
            ...(canSwitch ? [btn(`ui:aid:v:${d.id}`, other)] : []),
            ...(d.kind === 'mailbag' ? [btn(`ui:aid:o:${d.id}`, d.official ? '⭐ Official: on' : '⭐ Make it official', d.official ? ButtonStyle.Primary : ButtonStyle.Secondary)] : []),
            btn(`ui:aid:e:${d.id}`, '✏️ Edit'),
            btn(`ui:aid:x:${d.id}`, '✖ Skip', ButtonStyle.Danger)),
        // 3.25: The Dirtsheets: cut single rumors
        ...(d.kind === 'dirt' && itemsOf(d.body).items.length > 1 ? [new ActionRowBuilder().addComponents(new StringSelectMenuBuilder().setCustomId(`ui:aid:cut:${d.id}`)
            .setPlaceholder('🗑 Cut rumors from this column…').setMinValues(1).setMaxValues(Math.min(25, itemsOf(d.body).items.length - 1))
            .addOptions(itemsOf(d.body).items.slice(0, 25).map((x, i) => ({ label: clip(`${i + 1}. ${x.replace(/\*\*/g, '')}`, 100), value: String(i) }))))] : [])],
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
    if (!chId) throw new UserError('Pick a channel first: 🛠 Staff → 🤖 AI & Lil Jimmy.');
    const ch = await client.channels.fetch(chId).catch(() => null);
    if (!ch?.send) throw new UserError(`I can't post in <#${chId}>. Check I can see it and send messages there.`);
    const { rowCount } = await pool.query(`UPDATE ai_drafts SET status = 'posted', decided_by = $3, decided_at = now(), posted_channel_id = $4 WHERE id = $1 AND guild_id = $2 AND status = 'pending'`, [id, guildId, userId, chId]);
    if (!rowCount) throw new UserError('Someone else already handled that draft.');
    const asker = d.kind === 'mailbag' ? d.extra?.asker : null;
    const msg = await ch.send({ content: asker ? `📬 <@${asker}>, Lil Jimmy answered your question!` : null, embeds: [publicEmbed(d)], allowedMentions: asker ? { users: [asker] } : NO_MENTIONS });
    await pool.query(`UPDATE ai_drafts SET posted_message_id = $2 WHERE id = $1`, [id, msg.id]);
    if (d.kind === 'dirt') await pool.query(`UPDATE ai_dirt_tips SET used_draft_id = $2 WHERE guild_id = $1 AND used_draft_id IS NULL AND id = ANY($3::bigint[])`, [guildId, id, d.extra?.tipIds || []]);
    if (d.kind === 'mailbag' && d.extra?.mailId) await pool.query(`UPDATE ai_mailbag SET status = 'answered' WHERE id = $1`, [d.extra.mailId]);
    return getDraft(guildId, id);
}

/** 3.24: 🗑 Take it down: deletes a posted AI message. */
async function takeDown(client, guildId, id, userId) {
    const d = await getDraft(guildId, id);
    if (d.status !== 'posted') throw new UserError('That one isn\'t posted.');
    try {
        const ch = await client.channels.fetch(d.posted_channel_id);
        const m = await ch.messages.fetch(d.posted_message_id);
        await m.delete();
    } catch (_) { /* already gone */ }
    await pool.query(`UPDATE ai_drafts SET status = 'removed', decided_by = $2, decided_at = now() WHERE id = $1`, [id, userId]);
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
    const d = await getDraft(guildId, id);
    if (d.kind === 'mailbag' && d.extra?.mailId) await pool.query(`UPDATE ai_mailbag SET status = 'skipped' WHERE id = $1`, [d.extra.mailId]);
    return d;
}

/** Mailbag: ⭐ marks Lil Jimmy's answer as official (or not). */
async function toggleOfficial(guildId, id) {
    const d = await getDraft(guildId, id);
    if (d.status !== 'pending') throw new UserError('That draft is already done.');
    await pool.query(`UPDATE ai_drafts SET official = NOT official WHERE id = $1`, [id]);
    return getDraft(guildId, id);
}

/** Daily at 7pm: The Dirtsheets draft for staff (skipped when nothing new happened). */
async function dailyDirt(g, key) {
    if (!g.ai_auto_dirt || !g.ai_dirt_channel_id) return null;
    const f = await require('./aiStudio').dirtFacts(g.guild_id);
    if (!f) return null;
    return sendToStaff(g.guild_id, { kind: 'dirt', ref: `dirt:${key}`, facts: f.text, extra: { tipIds: f.tipIds } });
}

/** 4.0 📺 FNLW Weekly: the facts for the last 7 days (null when nothing happened). */
async function weeklyFacts(guildId) {
    const D = require('./leagueDigest');
    const end = new Date();
    const start = new Date(end.getTime() - 7 * D.DAY);
    const matches = await D.matchLines(guildId, { start, end, limit: 60 });
    const drama = await D.dramaLines(guildId, start, end, 25);
    if (!matches.length && !drama.length) return null;
    const parts = [`Results this week:\n${matches.join('\n') || 'None.'}`];
    const best = await D.bestInWindow(guildId, start, end, 5);
    if (best.length) parts.push(`Best records this week:\n${best.map((b) => `${b.name}: ${b.w}-${b.l}`).join('\n')}`);
    const champs = await D.championLines(guildId);
    if (champs.length) parts.push(`Champions:\n${champs.join('\n')}`);
    if (drama.length) parts.push(`Social media, callouts and interviews:\n${drama.join('\n')}`);
    const { rows: dirt } = await pool.query(`SELECT body FROM ai_drafts WHERE guild_id = $1 AND kind = 'dirt' AND status = 'posted' AND created_at >= $2 ORDER BY id DESC LIMIT 3`, [guildId, start]);
    if (dirt.length) parts.push(`This week's Dirtsheets rumors:\n${dirt.map((d) => d.body).join('\n---\n').slice(0, 2500)}`);
    return parts.join('\n\n');
}

/** Sundays 5pm: FNLW Weekly draft for staff. */
async function weeklyShow(g, key) {
    if (!g.ai_auto_weekly) return null;
    const facts = await weeklyFacts(g.guild_id);
    if (!facts) return null;
    return sendToStaff(g.guild_id, { kind: 'weekly', ref: `weekly:${key}`, facts });
}

/** Staff press 📰 Write the Dirtsheets now. */
async function dirtNow(guildId, userId) {
    const f = await require('./aiStudio').dirtFacts(guildId);
    if (!f) throw new UserError('Nothing new to gossip about: no matches in the last day and no planted rumors. Plant one with 🗣 Plant a rumor.');
    return createDraft(guildId, { kind: 'dirt', facts: f.text, extra: { tipIds: f.tipIds }, createdBy: userId });
}

/** Staff pick a mailbag question: Lil Jimmy drafts an answer. */
async function mailbagDraft(guildId, mailId, userId) {
    const { rows } = await pool.query(`SELECT * FROM ai_mailbag WHERE id = $1 AND guild_id = $2`, [mailId, guildId]);
    const m = rows[0];
    if (!m || m.status === 'answered') throw new UserError('That question is gone or already answered.');
    const d = await createDraft(guildId, { kind: 'mailbag', facts: `Question: ${m.question}`, createdBy: userId, extra: { question: m.question, asker: m.user_discord_id, mailId: m.id } });
    await pool.query(`UPDATE ai_mailbag SET status = 'drafted', draft_id = $2 WHERE id = $1`, [m.id, d.id]);
    return d;
}

// --------------------------------------------------------------------------- automatic moments

/** After a match is logged: title changes and big upsets → a draft and/or an interview suggestion for staff. */
function afterMatch(guildId, result) {
    if (!ai.configured()) return;
    later(async () => {
        const g = await guild(guildId);
        if ((!g.ai_auto_titles && !g.ai_auto_interviews) || result.resultType !== 'decisive') return;
        const winners = result.characters.filter((_, i) => result.winnerIdx.includes(i));
        const losers = result.characters.filter((_, i) => !result.winnerIdx.includes(i));
        const D = require('./leagueDigest');
        const line = (await D.matchLines(guildId, { ids: [result.matchId], limit: 1 }))[0] || '';
        const type = result.effect?.type;
        let moment = null;
        if (type === 'title_change' || type === 'new_reign') {
            const prev = type === 'title_change' && result.effect?.dethroned?.name ? `Previous champion: ${result.effect.dethroned.name}.` : '';
            moment = {
                kind: 'title', loser: losers.length === 1 ? losers[0] : null, reason: `**${winners.map((c) => c.name).join(' & ')}** just won the **${result.title?.name}**`,
                facts: `The match: ${line}\nNew champion: ${winners.map((c) => c.name).join(' & ')} won the ${result.title?.name}. ${prev}\nThey beat: ${losers.map((c) => c.name).join(', ')}.`
            };
        } else if (!result.teamMode && winners.length === 1) {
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
                    moment = {
                        kind: 'upset', loser: l, reason: `**${winners[0].name}** (${w.w}-${w.l}) upset **${l.name}** (${lr.w}-${lr.l})`,
                        facts: `The match: ${line}\nWinner's record before tonight: ${winners[0].name} ${w.w}-${w.l}.\nLoser's record before tonight: ${l.name} ${lr.w}-${lr.l}.`
                    };
                    break;
                }
            }
        }
        if (!moment) return;
        if (g.ai_auto_interviews && !result.teamMode && winners.length === 1) {
            await require('./aiStudio').suggestInterview(ai.getClient(), guildId, { matchId: result.matchId, winner: winners[0], loser: moment.loser, reason: moment.reason }).catch((e) => console.error('Interview suggestion failed:', e.message));
        }
        if (g.ai_auto_titles) await sendToStaff(guildId, { kind: moment.kind, ref: `match:${result.matchId}`, facts: moment.facts });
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
        if (!g.ai_auto_question && !(g.ai_auto_commentary && g.commentary_channel_id)) return;
        const { rows } = await pool.query(
            `SELECT cdm.match_id FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id
             WHERE cd.guild_id = $1 AND cd.brand = $2 AND cdm.match_id IS NOT NULL`, [guildId, brand]);
        if (!rows.length) return;
        if (g.ai_auto_commentary && g.commentary_channel_id) { // 4.4: the commentary booth recaps the show
            await require('./commentary').autoDraft(guildId, brand).catch((e) => console.error('Commentary draft failed:', e.message));
        }
        if (!g.ai_auto_question) return;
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
    afterMatch, cardPosted, showFinished, weeklyWotw, channelFor, toggleOfficial, dailyDirt, dirtNow, mailbagDraft, takeDown, cutItems, itemsOf, weeklyFacts, weeklyShow, later
};
