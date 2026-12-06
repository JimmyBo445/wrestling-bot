// Buttons and dropdowns that make the bot easy to use without remembering commands (2.20).
// Every component id starts with "ui:". Buttons that only SHOW information work for everyone;
// anything that changes data still goes through the normal admin/staff checks.
//
//   ui:h:<section>            home menu sections (/fnlw)
//   ui:l:<div>:<sort>:<page>  text roster (/directory list, home → Roster)
//   ui:w:...                  /whois: c = pick wrestler, o = who plays, p = profile card, s = stats, t = title history
//   ui:belt                   pick a title → belt card with History / Defenses / Lineage
//   ui:help                   /help category dropdown
const { ButtonStyle, StringSelectMenuBuilder, EmbedBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { isAdmin, respond, EPHEMERAL, getDisplayNames, DIVISION_LABELS } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { rosterRows, currentTitles, activeTeams, shortTitle } = require('../utils/rosterInfo');

const { NOPING, btn, row, clip, homeRow, onPrivateMessage, show, privately, command } = require('../utils/panelKit');
const daysSince = (d) => Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 864e5));

// ------------------------------------------------------------------ home menu (/fnlw)

// 4.3: Home = the Big 4 buttons, then one neat "More…" dropdown. Each dropdown option opens the same screen its
// old button did (the value IS that button's id), so nothing behind it changed.
const HOME_MORE = [
    ['ui:h:stats', '📈', 'Stats', 'Look up any wrestler: record, history, head-to-head'],
    ['ui:h:roster', '📋', 'Roster', 'Every wrestler, plus the Hall of Fame and injuries'],
    ['ui:h:stand', '🏅', 'Standings & rankings', 'Leaderboards, division ladders, power rankings'],
    ['ui:h:teams', '👥', 'Teams & factions', 'Every tag team and faction, and who\'s in them'],
    ['ui:h:feuds', '🔥', 'Feuds', 'Rivalries: timeline and heat meter'],
    ['ui:h:tourn', '🏟', 'Tournaments', 'Brackets and who\'s still in'],
    ['ui:h:contract', '📝', 'Contracts', 'Who\'s signed, free agents and earnings (just for fun)'],
    ['ui:h:legacy', '🎖', 'Legacy & Hall of Fame', 'MITB, Rumble, MVP, awards and legends'],
    ['ui:sy:m', '🎭', 'Storylines', 'Open challenges, the bounty board and the latest angles'], // 4.4
    ['ui:cu:h', '🗞', 'Catch me up', 'What happened while you were away'],
    ['ui:mb:o', '🏢', 'Lil Jimmy\'s office', 'Ask the GM a question, or tip the Dirtsheets'],
    ['ui:h:help', '❓', 'Help', 'How do I…? Short answers with a button to go there']
];
const STAFF_MORE = [
    ['ui:sy:h', '🎭', 'Story', 'Angles, turns, fines, bounties, venues, commentary, Grand Slam'], // 4.4
    ['ui:pe:l', '🎪', 'PLE planner', 'Plan PLEs: qualifiers, #1 contenders, champions check, press conference'], // 4.5
    ['ui:mo:s', '📈', 'Momentum', 'Hot list, add or take away momentum, Promo of the Week, title-shot hints'],
    ['ui:ai:h', '🤖', 'AI & Lil Jimmy', 'Posts, interviews, rumors, Dirtsheets, settings'],
    ['ui:ad:nl', '📰', 'Newsletter', 'Add lines, preview and post the weekly newsletter'],
    ['ui:bk:h', '🗳', 'Show signups', 'Open signups and see who\'s available'],
    ['ui:h:watch', '⏱', 'Title watch', 'Champions who haven\'t defended in a while'],
    ['ui:ch:h', '📺', 'Channels', 'Which channel the bot posts what in'],
    ['ui:ad:ru', '📜', 'Rules', 'Booking rules: how often wrestlers can be booked, limits'],
    ['ui:ad:sr', '👮', 'Staff role', 'Which role counts as staff'],
    ['ui:ad:hi', '🏆', 'History channel', 'Where title changes are announced'],
    ['ui:ad:st', '⚙️', 'All settings', 'Every setting in one place'],
    ['ui:mp:h', '📌', 'Start here post', 'The sticky post new players use'],
    ['ui:ad:rp', '📊', 'Staff report', 'Idle wrestlers, thin divisions, stale titles'],
    ['ui:ad:ma', '🏅', 'Monthly awards', 'Wrestler, match and team of the month'],
    ['ui:ad:au', '📒', 'Audit log', 'Who changed what, and when'],
    ['ui:us:7', '📈', 'Bot usage', 'Which buttons and commands people use'],
    ['ui:ad:dt', '💾', 'Backup & import', 'Download a backup, import a spreadsheet']
];
const GO_LISTS = { home: HOME_MORE, staff: STAFF_MORE };

function moreMenu(list, id, placeholder) {
    return row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder)
        .addOptions(list.map(([value, emoji, label, description]) => ({ value, emoji, label, description: clip(description, 100) }))));
}

/** 💡 a short line on top of a screen saying what it's for */
function tip(text) { return `💡 _${text}_`; }

/** 4.5: Home, plus the countdown to the next PLE when one is planned. */
async function homeWithCountdown(interaction) {
    const p = homePayload(interaction, interaction.guild?.name);
    const line = await require('./league').homeLine(interaction.guildId).catch(() => null);
    if (line && p.embeds?.[0]) p.embeds[0].setDescription(`${p.embeds[0].data.description}\n\n${line}`);
    return p;
}

function homePayload(interaction, serverName) {
    const admin = isAdmin(interaction);
    const embed = new EmbedBuilder().setColor(0xC0392B).setTitle(`🏠 ${serverName || 'FNLW'} · Home`)
        .setDescription([
            tip('Only you can see this menu, so tap anything.'),
            '',
            '🏆 **Champions**: who holds every title',
            '📅 **This week\'s card**: what\'s booked next',
            '📊 **Results**: what happened lately',
            '🙋 **My wrestlers**: edit yours, report a result, your matches',
            '',
            '📂 **Everything else** is in the menu under the buttons.',
            admin ? '\n🛠 **Staff**: approvals, cards, titles, teams and settings.' : null
        ].filter((x) => x !== null).join('\n'));
    const P = ButtonStyle.Primary;
    const rows = [
        row(btn('ui:h:champs', '🏆 Champions', P), btn('ui:h:show', '📅 This week\'s card', P), btn('ui:h:results', '📊 Results', P), btn('ui:h:mine', '🙋 My wrestlers', ButtonStyle.Success)),
        moreMenu(HOME_MORE, 'ui:go:home', '📂 More: stats, roster, teams, standings…')
    ];
    if (admin) rows.push(row(btn('ui:h:staff', '🛠 Staff', ButtonStyle.Danger)));
    return { embeds: [embed], components: rows, allowedMentions: NOPING };
}

async function championsPayload(guildId) {
    const { rows } = await pool.query(
        `SELECT t.id, t.name, t.division, tr.won_date, tr.defenses, tr.is_interim,
                COALESCE(tm.name, c.name, tr.reign_char_name) AS holder, tr.id AS reign_id
         FROM titles t
         LEFT JOIN title_reigns tr ON tr.title_id = t.id AND tr.lost_date IS NULL
         LEFT JOIN characters c ON c.id = tr.character_id LEFT JOIN teams tm ON tm.id = tr.team_id
         WHERE t.guild_id = $1 ORDER BY t.division, t.is_tag_title, t.name`, [guildId]);
    const { rows: own } = await pool.query(
        `SELECT ro.reign_id, u.discord_id FROM reign_owners ro JOIN users u ON u.id = ro.user_id
         JOIN title_reigns tr ON tr.id = ro.reign_id WHERE tr.guild_id = $1 AND tr.lost_date IS NULL ORDER BY u.id`, [guildId]);
    const players = new Map();
    for (const o of own) players.set(String(o.reign_id), [...(players.get(String(o.reign_id)) || []), `<@${o.discord_id}>`]);
    const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle('🏆 Champions');
    for (const div of Object.keys(DIVISION_LABELS)) {
        const list = rows.filter((r) => r.division === div);
        if (!list.length) continue;
        const lines = list.map((r) => (r.reign_id
            ? `**${shortTitle(r.name)}**: ${r.holder}${players.get(String(r.reign_id)) ? ` (${players.get(String(r.reign_id)).join(' & ')})` : ''}${r.is_interim ? ' _interim_' : ''} · ${daysSince(r.won_date)}d · ${r.defenses} def.`
            : `**${shortTitle(r.name)}**: _Vacant_`));
        embed.addFields({ name: DIVISION_LABELS[div], value: clip(lines.join('\n'), 1024) });
    }
    if (!rows.length) embed.setDescription('No titles yet.');
    const components = [];
    if (rows.length) {
        components.push(row(new StringSelectMenuBuilder().setCustomId('ui:belt').setPlaceholder('Open a title: belt, history, defenses, lineage')
            .addOptions(rows.slice(0, 25).map((r) => ({ label: clip(r.name, 100), value: String(r.id), description: clip(r.reign_id ? r.holder : 'Vacant', 100) })))));
    }
    return { embeds: [embed], components };
}

async function nextShowPayload(guildId) {
    const svc = require('../utils/cardService');
    const { CARD_BRANDS } = require('../utils/constants');
    const { fmtYmd } = require('../utils/dates');
    const embed = new EmbedBuilder().setColor(0x9B59B6).setTitle('📅 Next Show');
    let any = false;
    for (const brand of Object.keys(CARD_BRANDS)) {
        const drafts = await svc.filledDrafts(guildId, brand);
        if (!drafts.length) continue;
        any = true;
        const s = await svc.getShow(guildId, brand);
        const head = `${svc.brandLabel(brand)}${s?.name ? ` “${s.name}”` : ''}${s?.show_date ? ` · ${fmtYmd(s.show_date)}` : ''}`;
        const body = await svc.describeShow(guildId, brand);
        embed.addFields({ name: clip(head, 256), value: clip(body, 1024) });
    }
    if (!any) embed.setDescription('No show card has been posted yet. Check back soon!');
    else embed.setFooter({ text: '✅ = already happened · 🏆 = title match' });
    return { embeds: [embed] };
}

async function resultsPayload(guildId) {
    const { recentMatches } = require('../utils/statsQueries');
    const { matchLabel } = require('../utils/constants');
    const rows = await recentMatches(guildId, { limit: 10 });
    const embed = new EmbedBuilder().setColor(0x3498DB).setTitle('📰 Latest Results');
    if (!rows.length) return { embeds: [embed.setDescription('No matches logged yet.')] };
    const fans = await require('../utils/fanRatings').averages(rows.map((r) => r.id));
    embed.setFooter({ text: '⭐ = fan rating · rate a match with the ⭐ button under its result' });
    embed.setDescription(rows.map((r) => {
        const when = `<t:${Math.floor(new Date(r.created_at).getTime() / 1000)}:R>`;
        const tag = r.title_name ? ` 🏆 ${r.title_name}` : r.contender_title_name ? ` 🎯 ${r.contender_title_name}` : '';
        const res = r.result_type === 'decisive' ? `**${r.winners}** def. ${r.others}` : `${[r.winners, r.others].filter(Boolean).join(', ')} (${r.result_type === 'draw' ? 'draw' : 'no contest'})`;
        const f = fans.get(String(r.id));
        return `${matchLabel(r.match_type)}${tag}: ${res} ${when}${f ? ` · ⭐ ${f.avg}` : ''}`;
    }).join('\n').slice(0, 4000));
    return { embeds: [embed] };
}

/** 4.1: the one staff hub (Staff Tools and the Admin panel merged). Grouped rows; the first row is what's waiting on you. */
/** How many things wait on staff: { approvals, reported, unfinished, total } */
async function waitingCounts(guildId) {
    const { rows: p } = await pool.query(`SELECT COUNT(*)::int AS n FROM pending_requests WHERE guild_id = $1 AND status = 'pending'`, [guildId]);
    const { rows: g } = await pool.query(`SELECT tz FROM guilds WHERE guild_id = $1`, [guildId]);
    const reported = await require('./reports').pendingCount(guildId);
    const unfinished = (await require('../utils/unfinished').listUnfinished(guildId, require('../utils/titleWatch').localNow(g[0]?.tz).date)).length;
    return { approvals: p[0].n, reported, unfinished, total: p[0].n + reported + unfinished };
}

// 4.3: the Staff hub = 4 big buttons for the everyday jobs, then a dropdown with every other staff tool.
async function staffPayload(interaction) {
    const guildId = interaction.guildId;
    const w = await waitingCounts(guildId);
    const { rows: g } = await pool.query(`SELECT tz, staff_role_id FROM guilds WHERE guild_id = $1`, [guildId]);
    const embed = new EmbedBuilder().setColor(0x2ECC71).setTitle('🛠 Staff').setDescription([
        tip('Only staff see this. The everyday jobs are the buttons; every other tool is in the menu.'),
        '',
        w.total ? `📥 **Waiting on you: ${w.total}** (${w.approvals} approval${w.approvals === 1 ? '' : 's'} · ${w.reported} reported result${w.reported === 1 ? '' : 's'} · ${w.unfinished} unfinished match${w.unfinished === 1 ? '' : 'es'})` : '✅ **Nothing is waiting on you.**',
        '📅 **Build a card**: RAW, SmackDown and LuchaDerpy',
        '🏆 **Titles**: pick a belt to change the champion, fix its history, vacate or set a #1 contender',
        '👥 **Teams**: make, change and break up tag teams and factions',
        '',
        `👮 Staff role: ${g[0]?.staff_role_id ? `<@&${g[0].staff_role_id}>` : 'not set (only Manage Server)'} · 🕒 ${g[0]?.tz || 'UTC'}`
    ].join('\n'));
    return {
        embeds: [embed],
        components: [
            row(btn('ui:h:wait', `📥 Waiting on you${w.total ? ` (${w.total})` : ''}`, w.total ? ButtonStyle.Danger : ButtonStyle.Secondary),
                btn('ui:h:cards', '📅 Build a card', ButtonStyle.Primary), btn('ui:h:titles', '🏆 Titles', ButtonStyle.Primary), btn('ui:h:teams', '👥 Teams', ButtonStyle.Primary)),
            moreMenu(STAFF_MORE, 'ui:go:staff', '📂 More staff tools: AI, newsletter, settings, records…'),
            row(btn('ui:h:home', '🏠 Home'))
        ],
        allowedMentions: NOPING
    };
}

/** 📥 Waiting on you: every queue, red when something's in it. */
async function waitingPayload(interaction) {
    const w = await waitingCounts(interaction.guildId);
    const S = ButtonStyle.Secondary, D = ButtonStyle.Danger;
    const embed = new EmbedBuilder().setColor(w.total ? 0xE74C3C : 0x2ECC71).setTitle('📥 Waiting on you').setDescription([
        tip('Each button opens one list. Red = something is waiting.'),
        '',
        `📥 **Approvals: ${w.approvals}**: new wrestlers, claims, switches, match requests, contender challenges`,
        `📝 **Reported results: ${w.reported}**: results players reported from the card`,
        `⏳ **Unfinished: ${w.unfinished}**: card matches from past shows with no result yet`,
        '',
        '_The same requests are also posted in the approval channel, so you can approve them there too._'
    ].join('\n'));
    return {
        embeds: [embed],
        components: [
            row(btn('ui:h:pending', `📥 Approvals (${w.approvals})`, w.approvals ? D : S), btn('ui:rr:list', `📝 Reported (${w.reported})`, w.reported ? D : S), btn('ui:uf:h', `⏳ Unfinished (${w.unfinished})`, w.unfinished ? D : S)),
            row(btn('ui:h:staff', '◀ Staff'), btn('ui:h:home', '🏠 Home'))
        ]
    };
}

/** 📅 Build a card: pick the show. */
function cardsPayload() {
    const embed = new EmbedBuilder().setColor(0x9B59B6).setTitle('📅 Build a card').setDescription([
        tip('Pick a show. You add matches, post the card, then record results from the same screen.'),
        '',
        '🟥 **RAW** · 🟦 **SmackDown** · 🟣 **LuchaDerpy**',
        '',
        '_Players say who\'s available with 🗳 Show signups._'
    ].join('\n'));
    return {
        embeds: [embed],
        components: [
            row(btn('ui:h:card:raw', '🟥 RAW', ButtonStyle.Primary), btn('ui:h:card:smackdown', '🟦 SmackDown', ButtonStyle.Primary), btn('ui:h:card:luchaderpy', '🟣 LuchaDerpy', ButtonStyle.Primary), btn('ui:bk:h', '🗳 Show signups')),
            row(btn('ui:h:staff', '◀ Staff'), btn('ui:h:home', '🏠 Home'))
        ]
    };
}

async function handleHome(interaction, section, arg) {
    const guildId = interaction.guildId;
    const staffOnly = ['staff', 'pending', 'card', 'watch', 'wait', 'cards', 'titles'];
    if (staffOnly.includes(section) && !isAdmin(interaction)) return respond(interaction, { content: 'Only admins and staff can use that.', flags: EPHEMERAL });
    // these open the normal staff screens privately
    if (section === 'pending') return command(interaction, 'admin').execute(privately(interaction, 'pending'));
    if (section === 'card') return command(interaction, 'card').execute(privately(interaction, 'view', { brand: arg }));
    if (section === 'watch') return command(interaction, 'title').execute(privately(interaction, 'watch'));
    if (section === 'titles') return require('./screens').titleHome(interaction); // 4.3: 🛠 Staff → 🏆 Titles
    // 3.1 sections live in hub.js
    if (require('./hub').SECTIONS.includes(section)) return require('./hub').openSection(interaction, section);

    let payload;
    if (section === 'home') payload = await homeWithCountdown(interaction);
    else if (section === 'champs') payload = await championsPayload(guildId);
    else if (section === 'show') payload = await nextShowPayload(guildId);
    else if (section === 'results') { payload = await resultsPayload(guildId); payload.components = [...(payload.components || []), require('./screens').resultsStaffRow(interaction)]; }
    else if (section === 'roster') payload = await rosterListPayload(guildId, { division: 'all', sort: 'wrestler', page: 0, extras: true });
    else if (section === 'mine') payload = await whoisPayload(interaction, { ownerId: interaction.user.id, mine: true });
    else if (section === 'help') payload = helpPayload(interaction, 'start');
    else if (section === 'staff') payload = await staffPayload(interaction);
    else if (section === 'wait') payload = await waitingPayload(interaction);
    else if (section === 'cards') payload = cardsPayload();
    else throw new UserError('That button is from an older version. Run `/fnlw` again.');
    const TIPS = { // 4.3
        champs: 'Pick a title from the menu to see its belt, history and #1 contender.',
        show: 'What\'s booked on the next shows. ✅ = already happened · 🏆 = title match.',
        results: 'The latest results. Pick one for the full match.',
        roster: 'Every wrestler. Switch division with the buttons, or flip pages.'
    };
    if (TIPS[section]) payload.content = [`💡 _${TIPS[section]}_`, payload.content].filter(Boolean).join('\n');
    if (!['home', 'staff', 'wait', 'cards'].includes(section)) {
        const comps = payload.components || [];
        // 4.1: full screens keep 🏠 Home by tucking it into the last row when there's room
        const last = comps[comps.length - 1];
        const n = last?.components?.length ?? 5;
        const isButtons = last && !(last.components || []).some((c) => (c.data?.type ?? c.type) !== 2);
        if (comps.length >= 5 && isButtons && n < 5) last.addComponents(...homeRow().components);
        else payload.components = [...comps, homeRow()].slice(0, 5);
    }
    return show(interaction, payload);
}

// ------------------------------------------------------------------ text roster with buttons

async function rosterListPayload(guildId, { division = 'all', sort = 'wrestler', page = 0, includeRetired = false, extras = false } = {}) {
    const { buildRosterList, toMessages } = require('./rosterList');
    // 4.10.2: "wrestler.c" / "player.c" = the current roster (only wrestlers someone plays)
    const current = String(sort).endsWith('.c');
    const base = String(sort).replace(/\.c$/, '') === 'player' ? 'player' : 'wrestler';
    const cs = (s) => `${s}${current ? '.c' : ''}`;
    let built;
    try { built = await buildRosterList(guildId, { division: division === 'all' ? null : division, sort: base, includeRetired, currentOnly: current }); } catch (e) {
        if (!(e instanceof UserError) || !current) throw e;
        built = [new EmbedBuilder().setColor(0x95A5A6).setTitle('👥 Current roster').setDescription(e.message)];
    }
    const pages = toMessages(built);
    sort = cs(base);
    const p = Math.min(Math.max(0, page), pages.length - 1);
    // extras = opened from the home menu: also offer the Hall of Fame and the injury report (ids end in :x)
    const id = (d, s, n) => `ui:l:${d}:${s}:${n}${extras ? ':x' : ''}`;
    const divRows = require('../utils/panelKit').rows5([['all', 'All'], ...Object.entries(DIVISION_LABELS)].map(([d, l]) => btn(id(d, sort, 0), l, d === division ? ButtonStyle.Primary : ButtonStyle.Secondary))); // 3.15
    const nav = [btn(id(division, cs(base === 'player' ? 'wrestler' : 'player'), 0), base === 'player' ? '🔤 A to Z' : '👥 By player'),
        btn(id(division, current ? base : `${base}.c`, 0), current ? '📚 Full roster' : '🟢 Current roster', current ? ButtonStyle.Primary : ButtonStyle.Secondary)];
    if (pages.length > 1) {
        nav.push(btn(id(division, sort, p - 1), '◀', ButtonStyle.Secondary, p === 0), btn(`ui:x:${p}`, `${p + 1} / ${pages.length}`, ButtonStyle.Secondary, true), btn(id(division, sort, p + 1), '▶', ButtonStyle.Secondary, p >= pages.length - 1));
    }
    const components = [...divRows, row(...nav)];
    if (extras) components.push(row(btn('ui:dr:p', '🗂 Roster cards'), btn('ui:hi:h', '🏛 Hall of Fame'), btn('ui:hi:i', '🤕 Injuries')));
    return { embeds: pages[p], components, allowedMentions: NOPING };
}

// ------------------------------------------------------------------ /whois

/**
 * 4.3: a wrestler "at a glance": record, titles, teams/factions, recent matches, bio, finisher and picture.
 */
async function addGlance(embed, guildId, c, viewer = null) {
    const { characterSummary } = require('../utils/statsQueries');
    const s = await characterSummary(c.id, null, c.owner_id || null);
    const [titles, teams] = await Promise.all([currentTitles(guildId), activeTeams(guildId)]);
    const { rows: facs } = await pool.query(
        `SELECT f.name FROM faction_members fm JOIN factions f ON f.id = fm.faction_id WHERE fm.character_id = $1 AND fm.left_at IS NULL AND f.status = 'active' ORDER BY f.name`, [c.id]);
    const recent = s.timeline.slice(-3).reverse();
    let recentLines = [];
    if (recent.length) {
        const { rows: opp } = await pool.query(
            `SELECT mp.match_id, string_agg(oc.name, ' & ' ORDER BY oc.name) AS names FROM match_participants mp JOIN characters oc ON oc.id = mp.character_id
             WHERE mp.match_id = ANY($1::bigint[]) AND mp.character_id <> $2 GROUP BY mp.match_id`, [recent.map((r) => r.match_id), c.id]);
        const by = new Map(opp.map((o) => [String(o.match_id), o.names]));
        const icon = { W: '✅ Won', L: '❌ Lost', D: '➖ Draw', NC: '➖ No contest' };
        recentLines = recent.map((r) => `${icon[r.result] || r.result}${by.get(String(r.match_id)) ? ` vs ${by.get(String(r.match_id))}` : ''}${r.is_title_match ? ' 🏆' : ''}`);
    }
    const belts = titles.get(String(c.id));
    const groups = [...(teams.get(String(c.id)) || []), ...facs.map((f) => f.name)];
    const lines = [
        `**Record:** ${s.wins}-${s.losses}${s.draws ? `-${s.draws}` : ''}${s.total ? ` (${Math.round(s.winPct)}% wins)` : ''}`,
        `**Titles:** ${belts ? `🏆 ${belts.join(', ')}` : 'none right now'}`,
        `**Part of:** ${groups.length ? groups.join(', ') : 'no team or faction'}`,
        c.finisher ? `**Finisher:** ${c.finisher}` : null,
        c.alignment ? `**Alignment:** ${c.alignment}` : null,
        c.bio ? `**Bio:** ${clip(c.bio, 300)}` : null
    ].filter(Boolean);
    // 4.5: character sheet and momentum
    if (c.billed_from || c.height_weight) lines.push(`**Billed from:** ${[c.billed_from, c.height_weight].filter(Boolean).join(' · ')}`);
    if (c.signatures) lines.push(`**Signatures:** ${clip(c.signatures, 160)}`);
    const mo = await require('../utils/momentum').standing(guildId, c);
    if (mo.m) lines.push(`**📈 Momentum:** ${mo.m}${mo.rank ? ` (#${mo.rank} in ${DIVISION_LABELS[c.division] || c.division})` : ''}`);
    // 4.4: entrance theme, Grand Slam, bounty on their head
    const S = require('../utils/storyUtils');
    if (c.entrance_theme) lines.push(`**Entrance theme:** ${S.themeText(c.entrance_theme)}`);
    if (await require('../utils/titlePosts').grandSlamStatus(guildId, c.id)) lines.push('🏆 **Grand Slam champion**');
    const { rows: bounty } = await pool.query(`SELECT reward_kind FROM bounties WHERE target_id = $1 AND status = 'open' LIMIT 1`, [c.id]);
    if (bounty[0]) lines.push(`💰 **Bounty on their head:** ${S.REWARDS[bounty[0].reward_kind]?.label || bounty[0].reward_kind}`);
    embed.addFields({ name: '📋 At a glance', value: clip(lines.join('\n'), 1024) });
    if (recentLines.length) embed.addFields({ name: '🕒 Recent matches', value: clip(recentLines.join('\n'), 1024) });
    // 4.4: their story: turns, angles, fines and suspensions
    const story = await S.recentEvents(guildId, { charId: c.id, limit: 3 });
    if (story.length || c.turned_at) {
        const turned = c.turned_at && c.alignment ? `${S.ALIGN[c.alignment]?.emoji || '🔄'} Turned ${c.alignment} on ${new Date(c.turned_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })}` : null;
        const ev = story.filter((e) => !(turned && e.kind === 'turn')).map((e) => S.eventLine(e));
        embed.addFields({ name: '🎭 Story', value: clip([turned, ...ev].filter(Boolean).join('\n'), 1024) });
    }
    // 4.5: only the player and staff see missed matches and switches; only staff see popularity
    const staff = viewer && isAdmin(viewer);
    const own = viewer && String(viewer.user?.id) === String(c.owner_discord_id);
    if (staff || own) {
        const { rows: [miss] } = await pool.query(
            `SELECT COUNT(*)::int AS n FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = $1 AND m.finish = 'walkover' AND mp.is_winner IS NULL`, [c.id]);
        const { rows: [sw] } = await pool.query(
            `SELECT COUNT(*)::int AS n FROM pending_requests WHERE guild_id = $1 AND request_type = 'character_switch' AND status = 'approved' AND requested_by = $2`, [guildId, c.owner_discord_id]);
        const priv = [`🚫 **Missed matches (no-shows):** ${miss.n}`, `🔄 **Character switches** (this player): ${sw.n}`];
        if (staff) priv.push(`⭐ **Popularity:** ${c.popularity ? `${c.popularity} (${require('../utils/momentum').starLabel(c.popularity)})` : '_not set (🛠 Staff → ⭐ Popularity)_'}`);
        embed.addFields({ name: `🔒 Only ${staff ? 'staff' : 'you'} and ${staff ? 'the player' : 'staff'} see this${staff ? ' (⭐ staff only)' : ''}`, value: priv.join('\n') });
    }
    if (/^https?:\/\//.test(c.image_url || '')) embed.setThumbnail(c.image_url);
}

/** The /whois card: who plays a wrestler (or a player's list), with buttons to dig in. */
async function whoisPayload(interaction, { ownerId = null, characterId = null, mine = false, actions = true } = {}) {
    const { requireCharacter } = require('../utils/characterUtils');
    const { characterSummary } = require('../utils/statsQueries');
    const guildId = interaction.guildId;
    let reportable = 0; // 3.7: card matches this player can report
    let picked = null;
    if (characterId) {
        picked = await requireCharacter(guildId, characterId, { statuses: ['approved', 'retired'] });
        // 3.15: a Men's superstar nobody has as 🟢 may still be someone's 🟣 (and the reverse)
        const other = picked.unclaimed ? await require('../utils/lucha').otherHalf(picked) : null;
        if (picked.unclaimed && other && !other.unclaimed && other.status === 'approved') {
            picked = other;
        } else if (picked.unclaimed) {
            return { embeds: [new EmbedBuilder().setColor(0x95A5A6).setTitle(`Who is ${picked.name}?`)
                .setDescription(`**${picked.name}** (${picked.division === 'luchaderpy' ? '🟣 LuchaDerpy' : DIVISION_LABELS[picked.division]}${picked.overall ? `, ${picked.overall} Overall` : ''}) has **no player** right now. They're ⚪ open.`)],
            components: [row(btn(`ui:w:p:${picked.id}`, '🖼 Profile card'), btn(`ui:w:s:${picked.id}`, '📊 Stats'), btn(`ui:w:t:${picked.id}`, '🏆 Title history'),
                // 3.13.1: staff can set the overall (and give / retire) open characters too
                ...(isAdmin(interaction) ? [btn(`ui:ws:v:${picked.id}`, '🛠 Staff', ButtonStyle.Danger)] : []))] };
        }
        ownerId = picked.owner_discord_id;
    }
    const chars = await rosterRows(guildId, { statuses: ['approved', 'retired'], ownerDiscordId: ownerId });
    chars.sort((a, b) => (a.status === 'retired') - (b.status === 'retired'));
    const name = (await getDisplayNames(interaction.guild, [ownerId])).get(ownerId) || 'that player';
    const embed = new EmbedBuilder().setColor(0xC0392B);
    if (picked) {
        embed.setTitle(`${picked.name}`).setDescription(`💡 _Played by <@${ownerId}> (${name}). Buttons below: profile card, full stats, title history._`);
        await addGlance(embed, guildId, picked, interaction);
    }
    else if (mine) embed.setTitle('🙋 My wrestlers').setDescription(chars.length ? `💡 _Pick a wrestler below to edit them, see their card and stats, or report a result._\n\nYou play **${chars.length}** wrestler${chars.length === 1 ? '' : 's'}.` : '💡 _You don\'t have a wrestler yet._ Find the **Start here** post and press 🙋 **Request a character** or 🆕 **Make a custom wrestler**. You can also use `/character submit`.');
    else embed.setTitle(`${name}'s wrestlers`).setDescription(chars.length ? `<@${ownerId}> plays **${chars.length}** wrestler${chars.length === 1 ? '' : 's'}.` : `<@${ownerId}> doesn't have any wrestlers yet.`);

    if (chars.length) {
        const [titles, teams] = await Promise.all([currentTitles(guildId), activeTeams(guildId)]);
        const lines = [];
        for (const c of chars) {
            const s = await characterSummary(c.id, null, c.owner_id);
            const rec = `${s.wins}-${s.losses}${s.draws ? `-${s.draws}` : ''}`;
            const belts = titles.get(String(c.id));
            const team = teams.get(String(c.id));
            const bits = [c.division === 'luchaderpy' ? '🟣 LuchaDerpy' : c.division === 'mens' ? '🟢 Men\'s' : DIVISION_LABELS[c.division] || c.division, c.overall && `${c.overall} Overall`, rec, belts && `🏆 ${belts.map(shortTitle).join(', ')}`, team && `Team: ${team.join(', ')}`].filter(Boolean);
            lines.push(`${String(c.id) === String(picked?.id) ? `**${c.name}** ◀` : `**${c.name}**`}${c.status === 'retired' ? ' _(retired)_' : ''}\n${bits.join(' · ')}`);
        }
        embed.addFields({ name: picked ? `All of ${name}'s wrestlers (${chars.length})` : 'Wrestlers', value: clip(lines.join('\n\n'), 1024) });
    }
    if (mine) {
        // 3.2: matches from past cards this player still owes
        const { rows: tzr } = await pool.query(`SELECT tz FROM guilds WHERE guild_id = $1`, [guildId]);
        const U = require('../utils/unfinished');
        const owed = await U.unfinishedFor(guildId, require('../utils/titleWatch').localNow(tzr[0]?.tz).date, interaction.user.id);
        if (owed.length) embed.addFields({ name: `⏳ You have ${owed.length} unfinished match${owed.length === 1 ? '' : 'es'}`, value: clip(`${owed.map((m) => U.matchLine(m)).join('\n')}\nPlay ${owed.length === 1 ? 'it' : 'them'}, then tap **📝 Report a result** below.`, 1024) });
        reportable = (await require('./reports').reportable(guildId, interaction.user.id)).length;
        // 4.3: My teams
        if (chars.length) {
            const ids = chars.map((c) => String(c.id));
            const { rows: groups } = await pool.query(
                `SELECT '👥' AS icon, t.name, string_agg(c.name, ', ') AS mine FROM team_members tm JOIN teams t ON t.id = tm.team_id JOIN characters c ON c.id = tm.character_id
                 WHERE tm.character_id = ANY($1::bigint[]) AND tm.left_at IS NULL AND t.status = 'active' GROUP BY t.name
                 UNION ALL
                 SELECT '🛡', f.name, string_agg(c.name, ', ') FROM faction_members fm JOIN factions f ON f.id = fm.faction_id JOIN characters c ON c.id = fm.character_id
                 WHERE fm.character_id = ANY($1::bigint[]) AND fm.left_at IS NULL AND f.status = 'active' GROUP BY f.name
                 ORDER BY 2`, [ids]);
            embed.addFields({ name: '👥 My teams', value: clip(groups.length ? groups.map((g) => `${g.icon} **${g.name}** (${g.mine})`).join('\n') + '\n_Open 📂 More → 👥 Teams & factions for their cards. Staff make and change teams._' : '_None yet. Staff make tag teams and factions; ask them if you want one._', 1024) });
        }
    }
    embed.setFooter({ text: 'Record is with this player · pick a wrestler below for their card, stats and titles' });

    const components = [];
    if (chars.length) {
        components.push(row(new StringSelectMenuBuilder().setCustomId('ui:w:c').setPlaceholder('Pick a wrestler')
            .addOptions(chars.slice(0, 25).map((c) => ({ label: clip(c.name, 100), value: String(c.id), description: clip(`${DIVISION_LABELS[c.division]}${c.status === 'retired' ? ' · retired' : ''}`, 100), default: String(c.id) === String(picked?.id) })))));
        const focus = picked || chars[0];
        // 4.1: grouped rows: 👀 look · ✏️ edit (owner/staff) · 📱 do (owner) · 🔄 roster moves (owner)
        const owner = String(ownerId) === String(interaction.user.id);
        const look = [btn(`ui:w:p:${focus.id}`, `🖼 ${clip(focus.name, 30)}'s card`), btn(`ui:w:s:${focus.id}`, '📊 Stats'), btn(`ui:w:t:${focus.id}`, '🏆 Title history')];
        if (actions && (owner || isAdmin(interaction))) look.push(btn(`ui:k:v:${focus.id}`, '📝 Contract'));
        components.push(row(...look));
        // 3.1: the owner (or staff) can edit right here. Nobody else ever sees these buttons.
        if (actions && (owner || isAdmin(interaction))) {
            const acts = [btn(`ui:mw:e:${focus.id}`, '✏️ Edit details'), btn(`ui:mw:s:${focus.id}`, '📖 Story & moves'), btn(`ui:mw:p:${focus.id}`, '🖼 Picture')];
            if (isAdmin(interaction)) acts.push(btn(`ui:ws:v:${focus.id}`, '🛠 Staff', ButtonStyle.Danger)); // 3.5: retire, transfer, division…
            else if (owner && focus.image_url) { // 4.10: a picture with a background → staff can cut it out
                try { if (await require('./pictures').status(focus) === 'background') acts.push(require('./pictures').askButton(focus.id)); } catch (_) { /* no check */ }
            }
            components.push(row(...acts));
        }
        if (owner && focus.status === 'approved') { // 3.23 📱 post · 4.0 📢 team statement · 3.7 report · 3.10 requests
            const doRow = [btn(`ui:so:n:${focus.id}`, `📱 Post as ${clip(focus.name, 40)}`, ButtonStyle.Primary)];
            if ((await require('../utils/aiStudio').groupsOf(focus.id)).length) doRow.push(btn(`ui:so:g:${focus.id}`, '📢 Team statement', ButtonStyle.Primary));
            if (mine) doRow.push(btn('ui:rp:h', `📝 Report a result${reportable ? ` (${reportable})` : ''}`, reportable ? ButtonStyle.Success : ButtonStyle.Secondary), btn('ui:mr:h', '📨 My requests'));
            components.push(row(...doRow));
        } else if (mine) components.push(row(btn('ui:rp:h', `📝 Report a result${reportable ? ` (${reportable})` : ''}`, reportable ? ButtonStyle.Success : ButtonStyle.Secondary), btn('ui:mr:h', '📨 My requests')));
        // 3.13: swap a Men's/Women's character for an open one
        if (owner && focus.status === 'approved' && ['mens', 'womens', 'luchaderpy'].includes(focus.division)) {
            components.push(row(btn(`ui:sw:o:${focus.id}`, `🔄 Switch ${clip(focus.name, 40)} for an open character`), btn('ui:rq:h:mw', '🙋 Request a character')));
        } else if (owner && mine) components.push(row(btn('ui:rq:h:mw', '🙋 Request a character')));
    }
    if (mine && !chars.length) components.push(row(btn('ui:rq:h:mw', '🙋 Request a character', ButtonStyle.Success), btn('ui:mk:h', '🆕 Make a custom wrestler'), btn('ui:mr:h', '📨 My requests')));
    return { embeds: [embed], components, allowedMentions: NOPING };
}

/** Every title reign a wrestler has had (singles, or as part of a tag team). */
async function titleHistoryPayload(guildId, characterId) {
    const { requireCharacter } = require('../utils/characterUtils');
    const c = await requireCharacter(guildId, characterId, { statuses: ['approved', 'retired'] });
    const { rows } = await pool.query(
        `SELECT t.name, tr.won_date, tr.lost_date, tr.defenses, COALESCE(tm.name, tr.reign_char_name) AS team, (SELECT wm.ple FROM matches wm WHERE wm.id = tr.won_match_id) AS won_ple
         FROM title_reigns tr JOIN titles t ON t.id = tr.title_id LEFT JOIN teams tm ON tm.id = tr.team_id
         WHERE (tr.team_id IS NULL AND tr.character_id = $1)
            OR EXISTS (SELECT 1 FROM title_reign_members m WHERE m.reign_id = tr.id AND m.character_id = $1)
            OR EXISTS (SELECT 1 FROM team_members tmm WHERE tmm.team_id = tr.team_id AND tmm.character_id = $1
                       AND tmm.joined_at::date <= COALESCE(tr.lost_date, CURRENT_DATE) AND (tmm.left_at IS NULL OR tmm.left_at::date >= tr.won_date))
         ORDER BY tr.won_date`, [c.id]);
    const { fmtYmd } = require('../utils/dates');
    const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle(`🏆 ${c.name}: title history`);
    if (!rows.length) return { embeds: [embed.setDescription(`${c.name} hasn't held a title yet (or the old reigns aren't linked to them yet).`)] };
    embed.setDescription(rows.map((r) => {
        const days = Math.max(0, Math.round(((r.lost_date ? new Date(r.lost_date) : new Date()) - new Date(r.won_date)) / 864e5));
        const tag = r.team && c.name !== r.team ? ` (with ${r.team})` : '';
        return `${r.lost_date ? '' : '🏆 '}**${r.name}**${tag}\n${fmtYmd(r.won_date)} → ${r.lost_date ? fmtYmd(r.lost_date) : 'now'} · ${days} days · ${r.defenses} def.${r.won_ple ? ` · won at ${r.won_ple}` : ''}`;
    }).join('\n\n').slice(0, 4000));
    return { embeds: [embed] };
}

// ------------------------------------------------------------------ /help categories

const HELP = {
    start: { label: 'Getting started', emoji: '👋', text: [
        '**New here?** Submit a wrestler with `/character submit`. An admin approves it.',
        '**Your card:** `/character profile` shows your wrestler\'s card.',
        '**Everything in one place:** `/fnlw` opens the home menu with buttons. `/fnlw go:` jumps to one section.',
        '**Played your card match?** `/fnlw` → 🙋 My Wrestlers → 📝 Report a result, or `/match report` (add a screenshot there). Staff approve it.',
        '**Your wrestlers:** `/fnlw` → 🙋 My Wrestlers has ✏️ Edit, 📖 Story, 🖼 Picture and 📝 Contract buttons.',
        '**Waiting on staff?** 🙋 My Wrestlers → 📨 My requests shows every request you sent, and lets you cancel one.',
        '**Who plays who:** `/whois` a wrestler, or `/directory` for the whole roster.'] },
    players: { label: 'Wrestlers & stats', emoji: '🤼', text: [
        '`/character submit` a new wrestler · `/character picture` change the picture · `/character profile` the card',
        'Edit your wrestler or their story: `/fnlw` → 🙋 My Wrestlers → ✏️ Edit / 📖 Story',
        '`/stats wrestler:` every stat as tabs (record, recent, opponents, badges, timeline, titles, 🥊 head-to-head, 📐 tape)',
        '`/stats player:` a player\'s card, with 🆚 to compare two players',
        '`/standings` power rankings, leaderboards, division rankings, season and rivalries as tabs',
        '`/booking request` ask for a match · `/booking signups` signups and 🔎 Suggest opponents',
        '`/whois` who plays a wrestler · `/directory` the whole roster',
        'Add `show_everyone:True` to share a screen with the channel (otherwise only you see it).'] },
    titles: { label: 'Titles', emoji: '🏆', text: [
        '`/championship` every title and champion, with 🏅 Grand slam, 🎯 #1 contenders and 🔁 Rematches buttons',
        '`/championship title:` one belt with buttons: 📜 History · 🛡 Defenses · 🕰 Lineage · 📚 Records · 🎯 Contenders',
        '⚔️ **Challenge for it** on a belt asks staff to make you the #1 contender',
        '`/legacy` the honor roll and award votes · `/legacy wrestler:` one wrestler\'s accolades',
        '**Award votes:** press 🙋 Nominate someone on the vote post (when it\'s open to everyone), then pick from the menu to vote'] },
    shows: { label: 'Shows & results', emoji: '📅', text: [
        '`/fnlw` → **Next Show** for the RAW and SmackDown cards',
        '`/fnlw` → **Results** for the latest matches and 🎆 PLEs',
        '`/booking signups` signups: tap the button on a signup post to say you\'re available',
        '`/tournament view` brackets · `/feud` storylines · `/directory page:Injury report` who is hurt · `/contract` contracts',
        '**Rate matches:** tap ⭐ under any result. Only the average is shown.'] },
    staff: { label: 'Staff tools', emoji: '🛠', staff: true, text: [
        '**Shows:** `/card view` shows the card with 📣 Post here and match buttons (edit, move, remove, 🎬 record, 📼 tape). 🧰 **More tools**: 🆕 New card · ⚡ Auto-build · 📨 Match requests · 📅 Schedule · 🧾 Recap · ⭐ MOTN vote · 🗑 Clear',
        '**Signups:** `/booking signups` → open, list, close, add or remove wrestlers',
        '**Results:** `/match log` (pick the type, wrestlers, winner; add `title:` for a title match) · 🛠 under a result = edit or undo · `/fnlw` → Results → 🎟 tags a PLE',
        '**Titles:** `/title manage` → a belt: 🎬 log match, 🎯 contender, 🚫 vacate, 🩹 interim, 🔗 unify, 🔁 rematches, 📜 fix any reign or defense, ➕ add an old reign · `/title belt-image`',
        '**People:** `/character assign` · 🛠 Staff on a wrestler (`/whois`): retire, restore, move division, transfer, unclaim · `/team create` · `/team view`',
        '**Legacy:** `/legacy` → 🎖 Give accolade · 🗳 Open a vote · 🏷 Award names · `/legacy wrestler:` → 🗑 Take back',
        '**Award votes:** `/legacy` → 🗳 Open a vote → 🙋 Nominate on the vote post → ▶️ Start voting → 🔒 Close vote (only the winner is announced)',
        '**Buttons:** every `/fnlw` section shows staff-only edit buttons (add/remove members, decide bracket matches, give accolades, injuries, Hall of Fame, feud moments, contracts). 🛠 under a result = edit or undo it.',
        '**Reported results:** players report their card matches; approve, fix or deny them in the staff room or 🛠 Staff → 📝 Reported results.',
        '**Unfinished matches:** `/admin panel` → ⏳ Unfinished lists matches from past cards with no result, with a 📣 ping button. Daily pings: 📺 Channels.',
        '**Approvals:** `/admin pending`',
        '**Menu post:** `/admin panel` → 📌 Menu post puts a button menu for everyone in a channel (it stays at the bottom). **📈 Bot usage** shows what people use (counts only; also in the Monday staff report).',
        '**Live champions board:** `/admin panel` → 📺 Channels → Live champions board (one post per division, updates itself).',
        '**Live roster channel:** `/admin panel` → 📺 Channels → Live roster (main, or one channel per division). Plain-text lists ("Jey Uso (91 Overall) : @player") that update themselves. Set a wrestler\'s overall with 🛠 Staff on the wrestler (`/whois`) → 🔢 Set overall.',
        '**Everything else:** `/admin panel` → 📺 Channels · 📜 Rules · 👮 Staff role · 🏆 History channel · 📰 Newsletter · 📊 Staff report · 🏅 Monthly awards · 📒 Audit log · 💾 Backups. Spreadsheet import: `/admin data`.'] }
};

// 4.3: Help = "How do I…?" with a short answer each, and a menu that jumps straight to the right screen.
const HOW_MEMBER = [
    ['ui:rq:h:mw', '🙋', 'get a wrestler?', 'Start here post → 🙋 Request a character (one nobody plays) or 🆕 Make a custom wrestler. Staff approve it and you get a DM.'],
    ['ui:rp:h', '📝', 'report my match?', 'Press 📝 Report your match under the card (or here). Pick your match, who won and how. A screenshot and note are optional. Staff approve it.'],
    ['ui:mp:su', '🗳', 'sign up for a show?', 'When signups are open, press ✋ Sign up on the signup post (or here).'],
    ['ui:mo:p', '🎤', 'cut a promo and get momentum?', '📂 More → 🎭 Storylines → 🎤 Cut a promo. Promos, social posts, interviews and wins earn momentum (📈 Hot list). It slowly fades, so stay active.'], // 4.5
    ['ui:oc:h', '📣', 'issue or accept an open challenge?', '📂 More → 🎭 Storylines → 📣 Open challenges. Anyone in the division can accept; staff approve it and it\'s booked on the next card.'], // 4.4
    ['ui:h:mine', '✏️', 'edit my wrestler?', '🙋 My wrestlers → pick them → ✏️ Edit: name, finisher, bio, picture and story.'],
    ['ui:h:show', '📅', 'see this week\'s card?', '🏠 Home → 📅 This week\'s card.'],
    ['ui:h:champs', '🏆', 'see the champions or ask for a title shot?', '🏠 Home → 🏆 Champions → pick a belt → ⚔️ Challenge for it.'],
    ['ui:h:stats', '📈', 'look up stats?', '🏠 Home → 📂 More → 📈 Stats → pick any wrestler.'],
    ['ui:h:teams', '👥', 'see tag teams and factions?', '🏠 Home → 📂 More → 👥 Teams & factions. Staff make the teams.'],
    ['ui:mr:h', '📨', 'check what I asked staff for?', '📨 My requests shows everything still waiting, and you can cancel it.']
];
const HOW_STAFF = [
    ['ui:h:wait', '📥', 'approve wrestlers, results and requests?', 'They post in the approval channel with ✅ / ❌. Missed one? 🛠 Staff → 📥 Waiting on you.'],
    ['ui:h:cards', '📅', 'build and post a card?', '🛠 Staff → 📅 Build a card → pick the show → add matches → post. Record results from the same screen.'],
    ['ui:sy:h', '🎭', 'add an angle, turn, fine or bounty?', '🛠 Staff → 📂 More → 🎭 Story. Each one posts in the news channel. After approving a result you also get 💥 Add an angle.'], // 4.4
    ['ui:pe:l', '🎪', 'plan a PLE?', '🛠 Staff → 📂 More → 🎪 PLE planner: date and brands, qualifiers, #1 contenders, which champions are booked, 📣 build-up posts and a 🎤 press conference.'], // 4.5
    ['ui:sy:cm', '🎙', 'get commentary recaps after a show?', '🛠 Staff → 🎭 Story → 🎙 Commentary: pick the channel. When every match on a show is recorded, the booth\'s recap comes to staff to check first.'],
    ['ui:h:titles', '🏆', 'change a champion or fix title history?', '🛠 Staff → 🏆 Titles → pick a belt: log a title match, vacate, set a #1 contender, or fix/add/delete a reign.'],
    ['ui:h:teams', '👥', 'make or change a team?', '🛠 Staff → 👥 Teams → ➕ New tag team / faction, or open one to add/remove members, rename or add a storyline.'],
    ['ui:ai:h', '🤖', 'use the AI?', '/staffjimmy in its channel can do anything the bot can (you confirm with ✅). More AI tools: 🛠 Staff → 📂 More → 🤖 AI & Lil Jimmy.']
];
GO_LISTS.help = [...HOW_MEMBER, ...HOW_STAFF].map(([v, e, q, a]) => [v, e, q, a]);

function helpPayload(interaction) {
    const admin = isAdmin(interaction);
    const list = admin ? [...HOW_MEMBER, ...HOW_STAFF] : HOW_MEMBER;
    const embed = new EmbedBuilder().setColor(0xC0392B).setTitle('❓ How do I…').setDescription([
        '💡 _Pick a question in the menu to go straight there._',
        '',
        ...HOW_MEMBER.map(([, e, q, a]) => `${e} **…${q}**\n${a}`),
        ...(admin ? ['', '🛠 **Staff**', ...HOW_STAFF.map(([, e, q, a]) => `${e} **…${q}**\n${a}`)] : [])
    ].join('\n').slice(0, 4000))
        .setFooter({ text: 'Everything is in /fnlw. Prefer commands? /help command:<name> explains one.' });
    const seen = new Set(); // Discord refuses a menu with the same value twice (two questions can lead to one screen)
    const menu = new StringSelectMenuBuilder().setCustomId('ui:go:help').setPlaceholder('❓ How do I…?')
        .addOptions(list.filter(([value]) => !seen.has(value) && seen.add(value)).map(([value, emoji, q]) => ({ value, emoji, label: clip(`How do I ${q}`, 100) })));
    return { embeds: [embed], components: [row(menu)] };
}
const helpMenuRow = (interaction) => helpPayload(interaction).components[0];

// ------------------------------------------------------------------ button router

async function handle(interaction) {
    const id = interaction.customId;
    const parts = id.split(':');
    const kind = parts[1];

    if (kind === 'h') return handleHome(interaction, parts[2], parts[3]);
    if (kind === 'tc') return require('../utils/tradingCards').handleButton(interaction, parts[2], parts[3]); // 4.8: 🃏 trading cards
    if (kind === 'gr') return require('./guru').handle(interaction);
    if (kind === 'pc') return require('./pictures').handle(interaction); // 4.10: ✂️ cut-outs and 📥 downloads // 4.9: @FNLW confirmations and staff approvals
    if (kind === 'go') {
        // 4.3: a "More…" dropdown → open the screen that option stands for, exactly like its button
        const list = GO_LISTS[parts[2]];
        const to = interaction.values?.[0];
        if (!list || !list.some(([v]) => v === to)) throw new UserError('That menu is from an older version. Run `/fnlw` again.');
        if (parts[2] === 'staff' && !isAdmin(interaction)) return respond(interaction, { content: 'Only admins and staff can use that.', flags: EPHEMERAL });
        Object.defineProperty(interaction, 'customId', { value: to, configurable: true, writable: true });
        return handle(interaction);
    }

    if (kind === 'l') {
        const [, , division, sort, page, x] = parts;
        const payload = await rosterListPayload(interaction.guildId, { division, sort, page: Number(page) || 0, extras: x === 'x' });
        if (x === 'x') payload.components.push(homeRow());
        return show(interaction, payload);
    }

    if (kind === 'belt') {
        const { requireTitle } = require('../utils/titleLogic');
        const title = await requireTitle(interaction.guildId, interaction.values[0]);
        await interaction.deferReply({ flags: EPHEMERAL });
        return interaction.editReply(await require('./titlePanel').buildPanel(interaction.guild, title, isAdmin(interaction)));
    }

    if (kind === 'help') {
        const payload = helpPayload(interaction, interaction.values?.[0]);
        if (onPrivateMessage(interaction)) {
            // keep the Home button when this help came from the home menu
            const fromHome = (interaction.message?.components || []).some((r) => (r.components || []).some((c) => (c.customId || c.data?.custom_id) === 'ui:h:home'));
            if (fromHome) payload.components.push(homeRow());
        }
        return show(interaction, payload);
    }

    if (kind === 'w') {
        const act = parts[2];
        if (act === 'c' || act === 'o') {
            const characterId = act === 'c' ? interaction.values[0] : parts[3];
            return show(interaction, await whoisPayload(interaction, { characterId }));
        }
        if (act === 'p') return command(interaction, 'character').execute(privately(interaction, 'profile', { character: parts[3] }));
        if (act === 's') return require('./hub').statsPanel(interaction, parts[3], 'ov');
        if (act === 't') {
            const payload = await titleHistoryPayload(interaction.guildId, parts[3]);
            return respond(interaction, { ...payload, flags: EPHEMERAL, allowedMentions: NOPING });
        }
    }
    if (kind === 'av') {
        // award vote: secret, one per person, can be changed until it closes
        const AV = require('../utils/awardVotes');
        const p = await AV.getPoll(interaction.guildId, parts[2]);
        if (p.vote_who === 'admins' && !isAdmin(interaction)) return respond(interaction, { content: 'Only admins and staff vote on this one.', flags: EPHEMERAL });
        const n = await AV.castVote(p, interaction.user.id, interaction.values[0]);
        return respond(interaction, { content: `🗳 Your vote for **${n.label}** is saved. It's secret, and you can change it until voting closes.`, flags: EPHEMERAL, allowedMentions: NOPING });
    }
    if (kind === 'lg') {
        const v = interaction.values?.[0];
        return show(interaction, await require('../commands/legacy').honorRoll(interaction.guildId, { kind: v === 'all' ? null : v }));
    }
    if (kind === 'sp') {
        // /stats user dropdown → that wrestler's profile card
        return command(interaction, 'character').execute(privately(interaction, 'profile', { character: interaction.values[0] }));
    }
    const hub = require('./hub');
    if (hub.KINDS.includes(kind)) return hub.handle(interaction, parts);
    const reports = require('./reports');
    if (reports.KINDS.includes(kind)) return reports.handle(interaction, parts);
    const panels = require('./staffPanels');
    if (panels.KINDS.includes(kind)) return panels.handle(interaction, parts);
    const screens = require('./screens');
    if (screens.KINDS.includes(kind)) return screens.handle(interaction, parts);
    const community = require('./community');
    if (community.KINDS.includes(kind)) return community.handle(interaction, parts);
    const story = require('./story'); // 4.4
    if (story.KINDS.includes(kind)) return story.handle(interaction, parts);
    const league = require('./league'); // 4.5
    if (league.KINDS.includes(kind)) return league.handle(interaction, parts);
    const aiScreens = require('./ai'); // 3.22
    if (aiScreens.KINDS.includes(kind)) return aiScreens.handle(interaction, parts);
    throw new UserError('That button is from an older version of the bot. Run the command again.');
}

module.exports = {
    homeWithCountdown,
    staffPayload, handle, homePayload, whoisPayload, rosterListPayload, helpPayload, helpMenuRow, titleHistoryPayload, privately };
