// 3.23: the rest of the AI features.
//   🎤 Jimmy Jefferson interviews (and 🎟 contract signings, 💬 responses)
//   📱 wrestler social posts with callouts
//   📰 The Dirtsheets (data for the daily draft, planted rumors)
//   📬 Lil Jimmy's mailbag

const { EmbedBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { UserError } = require('./errors');
const ai = require('./ai');
const { VOICES, systemFor, wrestlerAbout } = require('./aiVoices');
const { btn, row, clip, ButtonStyle } = require('./panelKit');
const D = require('./leagueDigest');

const INTERVIEW_MINUTES = 30;
const SOCIAL_POSTS_PER_DAY = 5;
const SOCIAL_WRITES_PER_DAY = 15; // tries, including 🔄
const MAILBAG_PER_WEEK = 3;

async function guild(guildId) {
    const { rows } = await pool.query(`SELECT * FROM guilds WHERE guild_id = $1`, [guildId]);
    return rows[0] || {};
}

/** Characters with their player's Discord id. */
async function chars(guildId, ids) {
    const { rows } = await pool.query(
        `SELECT c.*, u.discord_id AS owner_discord_id FROM characters c JOIN users u ON u.id = c.owner_id
         WHERE c.guild_id = $1 AND c.id = ANY($2::bigint[])`, [guildId, ids.map(String)]);
    return ids.map((id) => rows.find((r) => String(r.id) === String(id))).filter(Boolean);
}

/** Finds one approved wrestler by name (exact first, then "contains"). */
async function findByName(guildId, name) {
    const n = String(name || '').trim();
    if (!n) throw new UserError('Type a wrestler\'s name.');
    const { rows } = await pool.query(
        `SELECT id, name FROM characters WHERE guild_id = $1 AND status = 'approved' AND (lower(name) = lower($2) OR name ILIKE '%' || $2 || '%')
         ORDER BY (lower(name) = lower($2)) DESC, length(name) LIMIT 8`, [guildId, n]);
    if (!rows.length) throw new UserError(`I couldn't find a wrestler called **${n}**.`);
    const exact = rows.filter((r) => r.name.toLowerCase() === n.toLowerCase());
    if (exact.length === 1 || rows.length === 1) return exact[0] || rows[0];
    throw new UserError(`More than one wrestler matches **${n}**: ${rows.map((r) => `**${r.name}**`).join(', ')}. Type the full name.`);
}

const imgOf = (c) => (c?.image_url && /^https?:\/\//.test(c.image_url) ? c.image_url : null);

async function record(characterId) {
    const { rows } = await pool.query(
        `SELECT COUNT(*) FILTER (WHERE mp.is_winner)::int AS w, COUNT(*) FILTER (WHERE mp.is_winner = false)::int AS l
         FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = $1 AND m.result_type = 'decisive'`, [characterId]);
    return `${rows[0].w}-${rows[0].l}`;
}

async function recentFor(guildId, characterId, n = 3) {
    const { rows } = await pool.query(
        `SELECT m.id FROM matches m JOIN match_participants mp ON mp.match_id = m.id WHERE m.guild_id = $1 AND mp.character_id = $2 ORDER BY m.created_at DESC LIMIT ${Number(n)}`,
        [guildId, characterId]);
    return rows.length ? D.matchLines(guildId, { ids: rows.map((r) => r.id), limit: n }) : [];
}

// ============================================================================ 🎤 interviews

async function getInterview(guildId, id) {
    const { rows } = await pool.query(`SELECT * FROM ai_interviews WHERE id = $1 AND guild_id = $2`, [id, guildId]);
    if (!rows[0]) throw new UserError('That interview is gone.');
    return rows[0];
}

function parseQuestions(text, n = 3) {
    return String(text).split('\n').map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•]|Q\d*[:.])\s*/i, '').replace(/^["“]|["”]$/g, '').trim())
        .filter((l) => l.length > 5 && l.includes('?')).slice(0, n).map((q) => clip(q, 100));
}

/**
 * Sends Jimmy Jefferson after one wrestler (interview / response) or two (contract signing).
 * Pings their players in the promo channel with a 🎤 Answer button. They have 30 minutes.
 */
async function startInterview(client, guildId, { characterIds, kind = 'interview', topic = '', matchId = null, parentId = null, createdBy }) {
    const g = await guild(guildId);
    if (!g.ai_promo_channel_id) throw new UserError('Pick the promo channel first: 🛠 Admin panel → 🤖 AI & Lil Jimmy → ⚙️ Settings.');
    const cs = await chars(guildId, characterIds);
    if (cs.length !== characterIds.length) throw new UserError('I couldn\'t find that wrestler.');
    if (kind === 'contract' && String(cs[0].id) === String(cs[1].id)) throw new UserError('Pick two different wrestlers.');
    const { rows: busy } = await pool.query(`SELECT 1 FROM ai_interviews WHERE guild_id = $1 AND status = 'waiting' AND character_ids && $2::bigint[]`, [guildId, cs.map((c) => String(c.id))]);
    if (busy.length) throw new UserError('Jimmy Jefferson is already waiting on an answer from one of them.');
    const ch = await client.channels.fetch(g.ai_promo_channel_id).catch(() => null);
    if (!ch?.send) throw new UserError(`I can't post in <#${g.ai_promo_channel_id}>. Check I can see it and send messages there.`);

    const who = [];
    for (const c of cs) who.push(`${c.name} (record ${await record(c.id)}${c.alignment ? `, ${c.alignment}` : ''})`);
    const ask = kind === 'contract'
        ? `It's a contract signing between ${who.join(' and ')}. Write exactly 3 short questions to ask BOTH of them at the table, the kind that start a war of words.`
        : kind === 'response'
            ? `Write exactly 3 short questions asking ${who[0]} to respond to what was said about them.`
            : `Write exactly 3 short backstage interview questions for ${who[0]}.`;
    const recent = [];
    for (const c of cs) recent.push(...(await recentFor(guildId, c.id, 2)));
    const prompt = `${ask}\nEach question under 95 characters, one per line, no numbering, nothing else.\n\nWhat this is about: ${topic || 'their recent run'}\n${recent.length ? `Recent matches:\n${[...new Set(recent)].join('\n')}` : ''}`;
    const text = await ai.write({ guildId, feature: `interview:${kind}`, system: systemFor('jj', g.ai_lore), prompt, maxTokens: 300, userId: createdBy });
    let questions = parseQuestions(text);
    if (!questions.length) questions = ['What\'s going through your mind right now?', 'What do you have to say to your next opponent?'];

    const { rows } = await pool.query(
        `INSERT INTO ai_interviews (guild_id, kind, character_ids, topic, questions, deadline, match_id, parent_id, created_by)
         VALUES ($1,$2,$3::bigint[],$4,$5,now() + interval '${INTERVIEW_MINUTES} minutes',$6,$7,$8) RETURNING *`,
        [guildId, kind, cs.map((c) => String(c.id)), topic || null, JSON.stringify(questions), matchId, parentId, createdBy || 'auto']);
    const iv = rows[0];
    const until = Math.floor(new Date(iv.deadline).getTime() / 1000);
    const pings = cs.map((c) => `<@${c.owner_discord_id}> (**${c.name}**)`).join(' and ');
    const head = kind === 'contract' ? `🎟 **Contract signing!** Jimmy Jefferson needs ${pings} at the table!`
        : `🎤 **Jimmy Jefferson** is looking for ${pings}!`;
    const embed = new EmbedBuilder().setColor(VOICES.jj.color).setAuthor({ name: `${VOICES.jj.emoji} Jimmy Jefferson · Backstage Interviewer` })
        .setDescription(`${questions.map((q, i) => `**${i + 1}.** ${q}`).join('\n')}\n\nAnswer by <t:${until}:t> (<t:${until}:R>), or it's *declined to comment*.`);
    const msg = await ch.send({ content: head, embeds: [embed], components: [row(btn(`ui:iv:a:${iv.id}`, '🎤 Answer Jimmy Jefferson', ButtonStyle.Primary))], allowedMentions: { users: cs.map((c) => c.owner_discord_id) } });
    await pool.query(`UPDATE ai_interviews SET ping_channel_id = $2, ping_message_id = $3 WHERE id = $1`, [iv.id, ch.id, msg.id]);
    return { ...iv, ping_channel_id: ch.id, ping_message_id: msg.id, chars: cs };
}

/** Which wrestler in this interview the person plays (or a friendly error). */
async function answererFor(guildId, iv, userId) {
    if (iv.status !== 'waiting') throw new UserError('This interview is already over.');
    if (new Date(iv.deadline) < new Date()) throw new UserError('Time ran out on this one. Jimmy Jefferson already moved on.');
    const cs = await chars(guildId, iv.character_ids);
    const mine = cs.find((c) => c.owner_discord_id === userId);
    if (!mine) throw new UserError('Jimmy Jefferson isn\'t asking you this time. 🎤');
    if (iv.answers[String(mine.id)]) throw new UserError('You already answered. 👍');
    return mine;
}

async function saveAnswers(guildId, id, characterId, answers) {
    const clean = answers.map((a) => String(a || '').trim().slice(0, 1000));
    if (!clean.some(Boolean)) throw new UserError('Type at least one answer.');
    await pool.query(`UPDATE ai_interviews SET answers = answers || jsonb_build_object($2::text, $3::jsonb) WHERE id = $1 AND guild_id = $4 AND status = 'waiting'`,
        [id, String(characterId), JSON.stringify(clean), guildId]);
    return getInterview(guildId, id);
}

/** ✨ Clean it up: fixes spelling and grammar only. */
async function cleanAnswers(guildId, id, characterId, userId) {
    const iv = await getInterview(guildId, id);
    const mine = iv.answers[String(characterId)];
    if (!mine) throw new UserError('Answer first.');
    const sys = 'You fix spelling, grammar and punctuation. Change nothing else: keep every word choice, slang, attitude and meaning. Do not add or remove ideas.';
    const out = await ai.write({ guildId, feature: 'interview:clean', userId, system: sys, prompt: `Fix each answer below. Return them in the same order, separated by a line containing only ===. Return an empty line for an empty answer.\n\n${mine.join('\n===\n')}`, maxTokens: 900 });
    const parts = out.split(/\n\s*===\s*\n/).map((x) => x.trim());
    const fixed = mine.map((orig, i) => (orig ? (parts[i] || orig) : ''));
    await pool.query(`UPDATE ai_interviews SET answers = answers || jsonb_build_object($2::text, $3::jsonb), clean = clean || jsonb_build_object($2::text, true) WHERE id = $1`,
        [id, String(characterId), JSON.stringify(fixed)]);
    return getInterview(guildId, id);
}

/** Everyone answered and picked ✨ Clean it up or 📝 Post as-is. */
const everyoneAnswered = (iv) => iv.character_ids.every((c) => iv.answers[String(c)] && iv.clean[String(c)] !== undefined);

/** Posts the finished interview (or "declined to comment") in the promo channel. */
async function finishInterview(client, guildId, id) {
    const { rows } = await pool.query(`UPDATE ai_interviews SET status = 'posted' WHERE id = $1 AND guild_id = $2 AND status = 'waiting' RETURNING *`, [id, guildId]);
    const iv = rows[0];
    if (!iv) return null;
    const g = await guild(guildId);
    const cs = await chars(guildId, iv.character_ids);
    const names = cs.map((c) => c.name);
    const answered = cs.filter((c) => iv.answers[String(c.id)]);
    let intro = '', outro = '';
    if (answered.length) {
        try {
            const sit = iv.kind === 'contract' ? `a contract signing between ${names.join(' and ')}` : iv.kind === 'response' ? `${names[0]} responding to what was said about them` : `a backstage interview with ${names[0]}`;
            const t = await ai.write({ guildId, feature: 'interview:frame', system: systemFor('jj', g.ai_lore),
                prompt: `Set the scene for ${sit}. What it's about: ${iv.topic || 'their recent run'}.\nWrite ONE or TWO sentences of intro, then a line with only ---, then ONE short sign-off sentence. Do not write any questions or answers.`, maxTokens: 250 });
            [intro, outro] = t.split(/\n\s*---\s*\n/).map((x) => (x || '').trim());
        } catch (_) { intro = ''; }
    }
    const lines = [];
    if (intro) lines.push(`*${intro}*`, '');
    iv.questions.forEach((q, i) => {
        lines.push(`🎤 **${q}**`);
        for (const c of cs) {
            const a = iv.answers[String(c.id)];
            if (!a) continue;
            if (a[i]) lines.push(`**${c.name}:** "${a[i]}"`);
        }
        lines.push('');
    });
    const declined = cs.filter((c) => !iv.answers[String(c.id)]);
    for (const c of declined) lines.push(`*${c.name} declined to comment.*`);
    if (!answered.length) lines.unshift(`*Jimmy Jefferson went looking for ${names.join(' and ')}...*`, '');
    if (outro && answered.length) lines.push('', `*${outro}*`);
    const title = iv.kind === 'contract' ? `🎟 Contract signing: ${names.join(' vs ')}` : iv.kind === 'response' ? `🎤 ${names[0]} responds` : `🎤 Jimmy Jefferson with ${names[0]}`;
    const embed = new EmbedBuilder().setColor(VOICES.jj.color).setAuthor({ name: `${VOICES.jj.emoji} Jimmy Jefferson · Backstage Interviewer` })
        .setTitle(clip(title, 250)).setDescription(clip(lines.join('\n').trim(), 4000));
    const pic = imgOf(cs[0]);
    if (pic && iv.kind !== 'contract') embed.setThumbnail(pic);
    const chId = g.ai_promo_channel_id || iv.ping_channel_id;
    const ch = chId ? await client.channels.fetch(chId).catch(() => null) : null;
    if (!ch?.send) return iv;
    const msg = await ch.send({ embeds: [embed], allowedMentions: { parse: [] } });
    await pool.query(`UPDATE ai_interviews SET posted_channel_id = $2, posted_message_id = $3 WHERE id = $1`, [id, ch.id, msg.id]);
    // the ping loses its button
    try {
        const pc = await client.channels.fetch(iv.ping_channel_id);
        const pm = await pc.messages.fetch(iv.ping_message_id);
        await pm.edit({ components: [], content: `${answered.length ? '✅ The interview is up' : '🤐 No comment'}: https://discord.com/channels/${guildId}/${ch.id}/${msg.id}` });
    } catch (_) { /* the ping may be gone */ }
    // staff can ask the other side to respond
    if (answered.length && iv.kind !== 'contract' && g.admin_channel_id) {
        const others = await opponentsOf(guildId, iv);
        if (others.length) {
            const sc = await client.channels.fetch(g.admin_channel_id).catch(() => null);
            if (sc?.send) {
                await sc.send({
                    content: `🎤 Jimmy Jefferson's interview with **${names[0]}** is up in <#${ch.id}>. Want the other side to respond?`,
                    components: [row(...others.slice(0, 4).map((o) => btn(`ui:iv:r:${iv.id}:${o.id}`, clip(`💬 Ask ${o.name} to respond`, 80))), btn('ui:iv:n', '✖ No'))],
                    allowedMentions: { parse: [] }
                }).catch(() => null);
            }
        }
    }
    return { ...iv, posted_channel_id: ch.id, posted_message_id: msg.id };
}

/** The people on the other side of the match the interview is about. */
async function opponentsOf(guildId, iv) {
    if (!iv.match_id) return [];
    const { rows } = await pool.query(
        `SELECT c.id, c.name FROM match_participants mp JOIN characters c ON c.id = mp.character_id
         WHERE mp.match_id = $1 AND NOT (mp.character_id = ANY($2::bigint[])) ORDER BY mp.id`, [iv.match_id, iv.character_ids]);
    return rows;
}

/** A response interview to an earlier one. */
async function startResponse(client, guildId, parentId, characterId, createdBy) {
    const p = await getInterview(guildId, parentId);
    const cs = await chars(guildId, p.character_ids);
    const said = cs.map((c) => (p.answers[String(c.id)] || []).filter(Boolean).map((a) => `${c.name} said: "${a}"`).join('\n')).join('\n');
    return startInterview(client, guildId, { characterIds: [characterId], kind: 'response', matchId: p.match_id, parentId, createdBy, topic: `${p.topic || ''}\nIn their interview:\n${said}` });
}

/** Every minute: interviews whose 30 minutes are up get posted as they are. */
async function expireInterviews(client) {
    const { rows } = await pool.query(`SELECT id, guild_id FROM ai_interviews WHERE status = 'waiting' AND deadline < now() LIMIT 20`);
    for (const r of rows) await finishInterview(client, r.guild_id, r.id).catch((e) => console.error('Interview post failed:', e.message));
}

/** After a title change or upset: ask staff whether to send Jimmy Jefferson (no AI cost until they press). */
async function suggestInterview(client, guildId, { matchId, winner, loser, reason }) {
    const g = await guild(guildId);
    if (!g.ai_auto_interviews || !g.ai_promo_channel_id || !g.admin_channel_id) return;
    const ch = await client.channels.fetch(g.admin_channel_id).catch(() => null);
    if (!ch?.send) return;
    await ch.send({
        content: `🎤 **Big moment:** ${reason}. Send Jimmy Jefferson for an interview?`,
        components: [row(btn(`ui:iv:s:${matchId}:${winner.id}`, clip(`📨 Interview ${winner.name}`, 80), ButtonStyle.Primary), ...(loser ? [btn(`ui:iv:s:${matchId}:${loser.id}`, clip(`📨 Interview ${loser.name}`, 80))] : []), btn('ui:iv:n', '✖ No'))],
        allowedMentions: { parse: [] }
    });
}

// ============================================================================ 📱 social posts

async function socialLimits(guildId, userId) {
    const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM ai_social_posts WHERE guild_id = $1 AND user_discord_id = $2 AND status = 'posted' AND created_at > now() - interval '1 day'`, [guildId, userId]);
    if (rows[0].n >= SOCIAL_POSTS_PER_DAY) throw new UserError(`You've posted ${SOCIAL_POSTS_PER_DAY} times today. Your fans will wait until tomorrow! 📱`);
    if ((await ai.usedToday(guildId, userId, 'social')) >= SOCIAL_WRITES_PER_DAY) throw new UserError('That\'s a lot of drafts today. Try again tomorrow!');
}

async function requireOwnChar(guildId, characterId, userId) {
    const [c] = await chars(guildId, [characterId]);
    if (!c || c.status !== 'approved') throw new UserError('Only approved wrestlers can post.');
    if (c.owner_discord_id !== userId) throw new UserError(`Only **${c.name}**'s player can post as them.`);
    return c;
}

async function writeSocial(guildId, post, userId) {
    const g = await guild(guildId);
    const [c] = await chars(guildId, [post.character_id]);
    const facts = [`Player's idea: ${post.idea}`];
    const recent = await recentFor(guildId, c.id, 3);
    if (recent.length) facts.push(`Your recent matches:\n${recent.join('\n')}`);
    if (post.target_character_id) {
        const [t] = await chars(guildId, [post.target_character_id]);
        if (t) facts.push(`You are calling out ${t.name} (record ${await record(t.id)}). Mention them by name.`);
    }
    if (post.reply_to) {
        const { rows } = await pool.query(`SELECT p.body, c.name FROM ai_social_posts p JOIN characters c ON c.id = p.character_id WHERE p.id = $1`, [post.reply_to]);
        if (rows[0]) facts.push(`You are replying to this post by ${rows[0].name}: "${rows[0].body}"`);
    }
    const body = await ai.write({ guildId, feature: 'social', userId, system: systemFor('gm', g.ai_lore, wrestlerAbout({ ...c, record: await record(c.id) })), prompt: facts.join('\n\n'), maxTokens: 300 });
    return clip(body.replace(/^["“]|["”]$/g, ''), 900);
}

/** Makes a draft post (private preview first). */
async function draftSocial(guildId, { characterId, userId, idea, targetName = null, replyTo = null }) {
    await requireOwnChar(guildId, characterId, userId);
    await socialLimits(guildId, userId);
    let targetId = null;
    if (replyTo) {
        const { rows } = await pool.query(`SELECT * FROM ai_social_posts WHERE id = $1 AND guild_id = $2 AND status = 'posted'`, [replyTo, guildId]);
        if (!rows[0]) throw new UserError('That post is gone.');
        if (String(rows[0].target_character_id) !== String(characterId)) throw new UserError('Only the wrestler who was called out can respond to this one.');
        targetId = rows[0].character_id;
    } else if (targetName && targetName.trim()) {
        const t = await findByName(guildId, targetName);
        if (String(t.id) === String(characterId)) throw new UserError('You can\'t call yourself out. 😅');
        targetId = t.id;
    }
    const { rows } = await pool.query(
        `INSERT INTO ai_social_posts (guild_id, character_id, user_discord_id, idea, target_character_id, reply_to) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [guildId, characterId, userId, clip(idea, 500), targetId, replyTo]);
    const body = await writeSocial(guildId, rows[0], userId);
    await pool.query(`UPDATE ai_social_posts SET body = $2 WHERE id = $1`, [rows[0].id, body]);
    return getSocial(guildId, rows[0].id);
}

async function getSocial(guildId, id) {
    const { rows } = await pool.query(`SELECT * FROM ai_social_posts WHERE id = $1 AND guild_id = $2`, [id, guildId]);
    if (!rows[0]) throw new UserError('That post is gone.');
    return rows[0];
}

async function socialEmbed(guildId, p) {
    const [c] = await chars(guildId, [p.character_id]);
    const e = new EmbedBuilder().setColor(c?.alignment === 'heel' ? 0xC0392B : c?.alignment === 'face' ? 0x3498DB : 0x95A5A6)
        .setAuthor({ name: `📱 ${c?.name || 'Wrestler'}`, ...(imgOf(c) ? { iconURL: imgOf(c) } : {}) })
        .setDescription(p.body || '…').setFooter({ text: 'FNLW Social' }).setTimestamp(new Date());
    return e;
}

/** The private preview with its buttons. */
async function socialPreview(guildId, p, notice = null) {
    const done = p.status !== 'draft';
    return {
        content: notice || (done ? null : 'Here\'s your post. Nothing is public until you press ✅ Post.'),
        embeds: [await socialEmbed(guildId, p)],
        components: done ? [] : [row(btn(`ui:so:p:${p.id}`, '✅ Post', ButtonStyle.Success), btn(`ui:so:t:${p.id}`, '🔄 Try again'), btn(`ui:so:e:${p.id}`, '✏️ Edit'), btn(`ui:so:x:${p.id}`, '✖ Cancel', ButtonStyle.Danger))],
        allowedMentions: { parse: [] }
    };
}

async function retrySocial(guildId, id, userId) {
    const p = await getSocial(guildId, id);
    if (p.user_discord_id !== userId) throw new UserError('That\'s not your post.');
    if (p.status !== 'draft') throw new UserError('That post is already done.');
    await socialLimits(guildId, userId);
    const body = await writeSocial(guildId, p, userId);
    await pool.query(`UPDATE ai_social_posts SET body = $2 WHERE id = $1`, [id, body]);
    return getSocial(guildId, id);
}

async function editSocial(guildId, id, userId, text) {
    const p = await getSocial(guildId, id);
    if (p.user_discord_id !== userId) throw new UserError('That\'s not your post.');
    if (p.status !== 'draft') throw new UserError('That post is already done.');
    if (!text.trim()) throw new UserError('The post can\'t be empty.');
    await pool.query(`UPDATE ai_social_posts SET body = $2 WHERE id = $1`, [id, clip(text.trim(), 900)]);
    return getSocial(guildId, id);
}

async function cancelSocial(guildId, id, userId) {
    const p = await getSocial(guildId, id);
    if (p.user_discord_id !== userId) throw new UserError('That\'s not your post.');
    await pool.query(`UPDATE ai_social_posts SET status = 'cancelled' WHERE id = $1 AND status = 'draft'`, [id]);
    return getSocial(guildId, id);
}

async function publishSocial(client, guildId, id, userId) {
    const p = await getSocial(guildId, id);
    if (p.user_discord_id !== userId) throw new UserError('That\'s not your post.');
    if (p.status !== 'draft') throw new UserError('That post is already done.');
    const { rows: done } = await pool.query(`SELECT COUNT(*)::int AS n FROM ai_social_posts WHERE guild_id = $1 AND user_discord_id = $2 AND status = 'posted' AND created_at > now() - interval '1 day'`, [guildId, userId]);
    if (done[0].n >= SOCIAL_POSTS_PER_DAY) throw new UserError(`You've posted ${SOCIAL_POSTS_PER_DAY} times today. Try again tomorrow!`);
    const g = await guild(guildId);
    if (!g.ai_social_channel_id) throw new UserError('Staff haven\'t picked a social media channel yet.');
    const ch = await client.channels.fetch(g.ai_social_channel_id).catch(() => null);
    if (!ch?.send) throw new UserError('I can\'t post in the social media channel. Ask staff to check my permissions there.');
    const [c] = await chars(guildId, [p.character_id]);
    let content = null; const ping = [];
    const buttons = [];
    if (p.target_character_id) {
        const [t] = await chars(guildId, [p.target_character_id]);
        if (t) {
            content = `👀 **${c.name}** ${p.reply_to ? 'fired back at' : 'is calling out'} **${t.name}**! <@${t.owner_discord_id}>`;
            ping.push(t.owner_discord_id);
            buttons.push(btn(`ui:so:r:${p.id}`, clip(`💬 Respond as ${t.name}`, 80), ButtonStyle.Primary));
        }
    }
    buttons.push(btn(`ui:so:d:${p.id}`, '🗑 Remove (staff)'));
    const { rowCount } = await pool.query(`UPDATE ai_social_posts SET status = 'posted', channel_id = $2, created_at = now() WHERE id = $1 AND status = 'draft'`, [id, ch.id]);
    if (!rowCount) throw new UserError('That post is already done.');
    const msg = await ch.send({ content, embeds: [await socialEmbed(guildId, p)], components: [row(...buttons)], allowedMentions: { users: ping } });
    await pool.query(`UPDATE ai_social_posts SET message_id = $2 WHERE id = $1`, [id, msg.id]);
    return getSocial(guildId, id);
}

async function removeSocial(client, guildId, id) {
    const p = await getSocial(guildId, id);
    await pool.query(`UPDATE ai_social_posts SET status = 'removed' WHERE id = $1`, [id]);
    try { const ch = await client.channels.fetch(p.channel_id); const m = await ch.messages.fetch(p.message_id); await m.delete(); } catch (_) { /* already gone */ }
}

// ============================================================================ 📰 The Dirtsheets

/** Facts for today's column; null when there's nothing new (no matches in a day and no planted rumors). */
async function dirtFacts(guildId) {
    const end = new Date();
    const day = await D.matchLines(guildId, { start: new Date(end.getTime() - D.DAY), end, limit: 30 });
    const { rows: tips } = await pool.query(`SELECT * FROM ai_dirt_tips WHERE guild_id = $1 AND used_draft_id IS NULL ORDER BY id`, [guildId]);
    if (!day.length && !tips.length) return null;
    const parts = [];
    if (day.length) parts.push(`Results from the last day:\n${day.join('\n')}`);
    const { rows: champs } = await pool.query(
        `SELECT t.name, COALESCE(tm.name, c.name, tr.reign_char_name) AS holder, tr.won_date, tr.defenses,
                (SELECT MAX(m.created_at) FROM matches m WHERE m.title_id = t.id) AS last_title_match
         FROM titles t JOIN title_reigns tr ON tr.title_id = t.id AND tr.lost_date IS NULL
         LEFT JOIN characters c ON c.id = tr.character_id LEFT JOIN teams tm ON tm.id = tr.team_id WHERE t.guild_id = $1`, [guildId]);
    const since = (d) => (d ? Math.floor((Date.now() - new Date(d)) / D.DAY) : null);
    if (champs.length) parts.push(`Champions:\n${champs.map((r) => `${r.name}: ${r.holder}, champion for ${since(r.won_date)} days, ${r.defenses} defenses, last title match ${r.last_title_match ? `${since(r.last_title_match)} days ago` : 'never'}`).join('\n')}`);
    const st = await D.streakLines(guildId);
    if (st.length) parts.push(`Streaks:\n${st.join('\n')}`);
    const fe = await D.feudLines(guildId);
    if (fe.length) parts.push(`Active feuds:\n${fe.join('\n')}`);
    if (tips.length) parts.push(`Planted rumors from management (include each one, in gossip style):\n${tips.map((t) => `- ${t.body} [${t.named ? 'you may name names' : 'do NOT name anyone, only hint'}]`).join('\n')}`);
    parts.push('For rumors you write from the data above, hint at who it is (e.g. "a certain champion") rather than naming them.');
    return { text: parts.join('\n\n'), tipIds: tips.map((t) => t.id) };
}

async function plantTip(guildId, body, named, userId) {
    if (!body.trim()) throw new UserError('Type the rumor.');
    await pool.query(`INSERT INTO ai_dirt_tips (guild_id, body, named, created_by) VALUES ($1,$2,$3,$4)`, [guildId, clip(body.trim(), 500), named, userId]);
    const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM ai_dirt_tips WHERE guild_id = $1 AND used_draft_id IS NULL`, [guildId]);
    return rows[0].n;
}

// ============================================================================ 📬 mailbag

async function askMailbag(guildId, userId, question) {
    if (!question.trim()) throw new UserError('Type your question.');
    const { rows } = await pool.query(`SELECT COUNT(*)::int AS n FROM ai_mailbag WHERE guild_id = $1 AND user_discord_id = $2 AND created_at > now() - interval '7 days'`, [guildId, userId]);
    if (rows[0].n >= MAILBAG_PER_WEEK) throw new UserError(`You've sent Lil Jimmy ${MAILBAG_PER_WEEK} questions this week. He's still reading! 📬`);
    await pool.query(`INSERT INTO ai_mailbag (guild_id, user_discord_id, question) VALUES ($1,$2,$3)`, [guildId, userId, clip(question.trim(), 400)]);
}

async function mailbagList(guildId) {
    const { rows } = await pool.query(`SELECT * FROM ai_mailbag WHERE guild_id = $1 AND status = 'new' ORDER BY id LIMIT 25`, [guildId]);
    return rows;
}

module.exports = {
    INTERVIEW_MINUTES, SOCIAL_POSTS_PER_DAY, MAILBAG_PER_WEEK,
    findByName, chars, getInterview, startInterview, answererFor, saveAnswers, cleanAnswers, everyoneAnswered, finishInterview, startResponse, expireInterviews, suggestInterview, parseQuestions,
    draftSocial, getSocial, socialPreview, retrySocial, editSocial, cancelSocial, publishSocial, removeSocial, requireOwnChar,
    dirtFacts, plantTip, askMailbag, mailbagList
};
