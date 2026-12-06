// 4.4: #ANDNEW / #ANDSTILL / #1 CONTENDER posts in the news channel, the Grand Slam, and bounty prompts.
//   New champion          → #ANDNEW posts by itself (and says so when it completes someone's Grand Slam)
//   Successful defense    → staff get a "Post #ANDSTILL?" prompt in the staff channel (they choose each time)
//   #1 contender match    → #1 CONTENDER posts by itself (an eliminator says so)
//   Beat a bounty target  → staff get an "Award the bounty?" prompt
const { pool } = require('../db/pool');
const { NO_MENTIONS } = require('./discordHelpers');
const S = require('./storyUtils');
const { btn, row, ButtonStyle } = require('./panelKit');

const names = (cs) => cs.map((c) => c.name);
const { announceGraphic } = require('./announceGraphic');
/** 4.6: an embed + its graphic (if the graphic could be drawn). */
async function withGraphic(embed, opts) {
    const g = await announceGraphic(opts);
    if (!g) return { embeds: [embed] };
    embed.setImage(g.image);
    return { embeds: [embed], files: [g.file] };
}
function teamOf(out) {
    return out.teamMode && out.winnerSubject?.type === 'team'
        ? Object.values(out.sideTeams || {}).find((t) => t && String(t.id) === String(out.winnerSubject.id)) : null;
}
function winnersOf(out) {
    const w = out.characters.filter((_, i) => out.winnerIdx.includes(i));
    const l = out.characters.filter((_, i) => !out.winnerIdx.includes(i));
    const team = teamOf(out);
    return { w, l, label: team ? `${team.name} (${names(w).join(' & ')})` : names(w).join(' & ') };
}

/** Everyone in `characterIds` who has now held every Grand Slam title. */
async function grandSlamNow(guildId, characterIds) {
    const g = await S.guildRow(guildId);
    const need = (g.grand_slam_title_ids || []).map(String);
    if (!need.length) return [];
    const out = [];
    for (const id of characterIds) {
        const { rows } = await pool.query(
            `SELECT DISTINCT tr.title_id FROM title_reigns tr
             WHERE tr.guild_id = $1 AND (tr.character_id = $2 OR EXISTS (SELECT 1 FROM title_reign_members m WHERE m.reign_id = tr.id AND m.character_id = $2))`, [guildId, id]);
        const held = new Set(rows.map((r) => String(r.title_id)));
        if (need.every((t) => held.has(t))) out.push(String(id));
    }
    return out;
}
/** Grand Slam titles (names) and whether a wrestler has completed it. */
async function grandSlamStatus(guildId, characterId) {
    const g = await S.guildRow(guildId);
    if (!(g.grand_slam_title_ids || []).length) return null;
    return (await grandSlamNow(guildId, [characterId])).length > 0;
}

async function staffChannel(client, guildId) {
    const g = await S.guildRow(guildId);
    if (!g.admin_channel_id || !client?.channels) return null;
    const ch = await client.channels.fetch(g.admin_channel_id).catch(() => null);
    return ch?.send ? ch : null;
}

async function andNew(client, out) {
    const guildId = out.characters[0]?.guild_id || out.guildId;
    const { w, l, label } = winnersOf(out);
    const slam = out.title && (await S.guildRow(guildId)).grand_slam_title_ids?.map(String).includes(String(out.title.id))
        ? await grandSlamNow(guildId, w.map((c) => c.id)) : [];
    const lines = [`🏆 **${label}** ${w.length > 1 ? 'are' : 'is'} the NEW **${out.title.name}** champion${w.length > 1 ? 's' : ''}!`];
    if (l.length) lines.push(`${out.effect?.type === 'title_change' ? 'Dethroned' : 'Beat'}: ${names(l).join(', ')}${out.stipulation ? ` in a ${out.stipulation}` : ''}.`);
    const slammed = w.filter((c) => slam.includes(String(c.id)));
    if (slammed.length) lines.push('', `🏆🏆🏆 **${names(slammed).join(' & ')}** ${slammed.length > 1 ? 'have' : 'has'} completed the **GRAND SLAM!**`);
    const team = teamOf(out);
    return S.postNews(client, guildId, await withGraphic(S.newsEmbed('#ANDNEW', lines.join('\n'), S.COLORS.gold), {
        guildId, kind: 'new', titleId: out.title.id, titleName: out.title.name, characterIds: w.map((c) => c.id), names: team ? [team.name] : names(w), matchId: out.matchId }));
}

/** The #ANDSTILL post for a logged defense (staff pressed 📣 Post). */
async function postAndStill(client, guildId, matchId) {
    const { rows: [m] } = await pool.query(
        `SELECT m.id, m.stipulation, m.title_id, t.name AS title, (m.title_effect->>'reign_id')::bigint AS reign_id FROM matches m JOIN titles t ON t.id = m.title_id
         WHERE m.id = $1 AND m.guild_id = $2 AND m.title_effect->>'type' = 'defense'`, [matchId, guildId]);
    if (!m) return null;
    const { rows: ps } = await pool.query(
        `SELECT c.id, c.name, mp.is_winner, tm.name AS team FROM match_participants mp JOIN characters c ON c.id = mp.character_id LEFT JOIN teams tm ON tm.id = mp.team_id
         WHERE mp.match_id = $1 ORDER BY mp.id`, [m.id]);
    const { rows: [reign] } = await pool.query(`SELECT defenses FROM title_reigns WHERE id = $1`, [m.reign_id]);
    const w = ps.filter((p) => p.is_winner);
    const l = ps.filter((p) => p.is_winner === false);
    const label = w[0]?.team && w.length > 1 ? `${w[0].team} (${w.map((p) => p.name).join(' & ')})` : w.map((p) => p.name).join(' & ');
    const lines = [`🏆 **${label}** retained the **${m.title}**!`, l.length ? `Beat: ${l.map((p) => p.name).join(', ')}${m.stipulation ? ` in a ${m.stipulation}` : ''}.` : null,
        reign?.defenses ? `That's defense #${reign.defenses} of this reign.` : null].filter(Boolean);
    return S.postNews(client, guildId, await withGraphic(S.newsEmbed('#ANDSTILL', lines.join('\n'), S.COLORS.gold), {
        guildId, kind: 'still', titleId: m.title_id, titleName: m.title, characterIds: w.map((p) => p.id), names: w[0]?.team && w.length > 1 ? [w[0].team] : w.map((p) => p.name), matchId: m.id }));
}

async function contender(client, out) {
    const guildId = out.characters[0]?.guild_id || out.guildId;
    const { label } = winnersOf(out);
    const { rows } = await pool.query(`SELECT extras FROM card_draft_matches WHERE match_id = $1`, [out.matchId]);
    const elim = require('./cardExtras').read(rows[0]?.extras).elim;
    const title = out.contenderTitle?.name || 'the title';
    const { w } = winnersOf(out);
    const team = teamOf(out);
    return S.postNews(client, guildId, await withGraphic(S.newsEmbed('🎯 #1 CONTENDER', `**${label}** ${elim ? `won the **${title} Eliminator**` : 'won the #1 contender match'} and ${out.winnerIdx.length > 1 ? 'are' : 'is'} now **#1 contender for the ${title}**!`, S.COLORS.gold), {
        guildId, kind: 'contender', titleId: out.contenderTitle?.id, titleName: out.contenderTitle?.name, characterIds: w.map((c) => c.id), names: team ? [team.name] : names(w), matchId: out.matchId }));
}

async function andStillPrompt(client, out) {
    const guildId = out.characters[0]?.guild_id || out.guildId;
    const ch = await staffChannel(client, guildId);
    if (!ch) return null;
    const { label } = winnersOf(out);
    return ch.send({
        content: `🏆 **${label}** retained the **${out.title.name}**${out.defenseNumber ? ` (defense #${out.defenseNumber})` : ''}. Post an **#ANDSTILL** in the news channel?`,
        components: [row(btn(`ui:sy:as:${out.matchId}`, '📣 Post #ANDSTILL', ButtonStyle.Success), btn(`ui:sy:ax:${out.matchId}`, '✖ Skip'))],
        allowedMentions: NO_MENTIONS
    });
}

async function bountyPrompts(client, out) {
    if (out.resultType !== 'decisive') return;
    const guildId = out.characters[0]?.guild_id || out.guildId;
    const { w, l } = winnersOf(out);
    if (!w.length || !l.length) return;
    const { rows } = await pool.query(
        `SELECT b.id, b.reward_kind, c.name FROM bounties b JOIN characters c ON c.id = b.target_id WHERE b.guild_id = $1 AND b.status = 'open' AND b.target_id = ANY($2::bigint[])`,
        [guildId, l.map((c) => String(c.id))]);
    if (!rows.length) return;
    const ch = await staffChannel(client, guildId);
    if (!ch) return;
    for (const b of rows) {
        await ch.send({
            content: `💰 **${names(w).join(' & ')}** just beat **${b.name}**, who has a bounty on them (${S.REWARDS[b.reward_kind]?.label || b.reward_kind}). Award it?`,
            components: [row(...w.slice(0, 4).map((c) => btn(`ui:sy:bw:${b.id}:${c.id}`, `🏆 Award to ${c.name}`.slice(0, 80), ButtonStyle.Success)))],
            allowedMentions: NO_MENTIONS
        }).catch(() => {});
    }
}

/** Called after every logged match (never breaks the match being logged). */
function afterMatch(guildId, out) {
    setImmediate(() => {
        Promise.resolve().then(async () => {
            const client = require('./ai').getClient();
            if (!client) return;
            const o = { ...out, guildId };
            const type = out.effect?.type;
            if (out.title && (type === 'title_change' || type === 'new_reign')) await andNew(client, o);
            else if (out.title && type === 'defense') await andStillPrompt(client, o);
            else if (out.effect?.kind === 'contender') await contender(client, o);
            await bountyPrompts(client, o);
        }).catch((e) => console.error('Title / bounty post failed:', e.message));
    });
}

module.exports = { afterMatch, postAndStill, grandSlamNow, grandSlamStatus, andNew };
