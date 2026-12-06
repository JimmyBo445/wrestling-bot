// 3.1 panels: one place to LOOK at everything, with edit buttons only for the people allowed to use them.
// Everyone can browse. Staff (admins + the staff role) also see Add / Remove / Rename / Undo... buttons,
// and every edit runs through the normal command, so all its usual checks still apply.
// Wrestlers' owners get Edit buttons for their own wrestlers (My Wrestlers / whois).
//
//   ui:pk / ui:pg   pick a wrestler (dropdown, pages, divisions) for any of the panels below
//   ui:sx           stats for one wrestler          ui:sd   standings (leaderboards, rankings, power, season, rivalries)
//   ui:lx           Legacy honor roll + votes       ui:tf   teams & factions
//   ui:tn           tournaments + bracket buttons   ui:m    buttons under a match result (rate / staff)
//   ui:k            contracts                       ui:mw   edit my wrestler (owner or staff)
//   ui:fd           feuds                           ui:ch   bot channels (staff)
//   ui:hi           Hall of Fame + injuries         ui:md   pop-up forms (modals) sent back
const {
    StringSelectMenuBuilder, EmbedBuilder, ModalBuilder, TextInputBuilder, TextInputStyle, ChannelSelectMenuBuilder, ChannelType, ActionRowBuilder, AttachmentBuilder, UserSelectMenuBuilder
} = require('discord.js');
const { pool } = require('../db/pool');
const { isAdmin, requireAdmin, respond, EPHEMERAL, DIVISION_LABELS } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { NOPING, btn, row, clip, homeRow, onPrivateMessage, show, capture, open, withNotice, ButtonStyle } = require('../utils/panelKit');

const SECTIONS = ['stand', 'stats', 'legacy', 'teams', 'feuds', 'tourn', 'contract'];
const KINDS = ['pk', 'pg', 'sx', 'sd', 'lx', 'tf', 'tn', 'm', 'k', 'mw', 'fd', 'ch', 'hi', 'md', 'uf', 'ws', 'vx'];
const P = ButtonStyle.Primary, S = ButtonStyle.Secondary, G = ButtonStyle.Success, D = ButtonStyle.Danger;
const tab = (id, label, active) => btn(id, label, active ? P : S);
const thisYear = () => new Date().getFullYear();
const select = (id, placeholder, options) => row(new StringSelectMenuBuilder().setCustomId(id).setPlaceholder(placeholder).addOptions(options.slice(0, 25)));
const asError = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { if (e instanceof UserError) return { content: `⚠️ ${e.message}` }; throw e; } };

/** Rows plus a Home button (unless one is already there), at most 5 rows. */
function withHome(rows) {
    const has = rows.some((r) => (r.components || []).some((c) => c.data?.custom_id === 'ui:h:home'));
    return (has ? rows : [...rows, homeRow()]).slice(0, 5);
}

function modal(id, title, inputs) {
    const m = new ModalBuilder().setCustomId(id).setTitle(clip(title, 45));
    m.addComponents(...inputs.slice(0, 5).map((i) => {
        const t = new TextInputBuilder().setCustomId(i.id).setLabel(clip(i.label, 45))
            .setStyle(i.long ? TextInputStyle.Paragraph : TextInputStyle.Short).setRequired(Boolean(i.required)).setMaxLength(i.max || 100);
        if (i.placeholder) t.setPlaceholder(clip(i.placeholder, 100));
        if (i.value !== undefined && i.value !== null && String(i.value) !== '') t.setValue(String(i.value).slice(0, i.max || 100));
        return new ActionRowBuilder().addComponents(t);
    }));
    return m;
}
const field = (interaction, k) => { try { return String(interaction.fields.getTextInputValue(k) ?? '').trim(); } catch (_) { return ''; } };

/** Posts a copy of a command's answer in the channel (for things everyone should see: offers, inductions, brackets). */
async function postPublic(interaction, payload) {
    const files = (payload.files || []).map((f) => (f.attachment ? new AttachmentBuilder(f.attachment, { name: f.name }) : f));
    const { flags, ...rest } = payload; // eslint-disable-line no-unused-vars
    const ch = interaction.channel;
    if (!ch?.send) throw new UserError('I can\'t post in this channel.');
    try { await ch.send({ ...rest, files }); } catch (_) { throw new UserError('I couldn\'t post in this channel. Check I\'m allowed to send messages here.'); }
    return ch.id;
}

// ================================================================== pick a wrestler

const ALL = ['approved', 'retired'];
const PURPOSES = {
    st: { title: '📊 Stats: pick a wrestler', statuses: ALL, back: () => 'ui:h:home' },
    hh: { title: '🥊 Head-to-head: pick the other wrestler', statuses: ALL, back: (a) => `ui:sx:${a}:ov` },
    tp: { title: '📐 Tale of the tape: pick the other wrestler', statuses: ALL, back: (a) => `ui:sx:${a}:ov` },
    lg: { title: '🎖 Whose Legacy?', statuses: ALL, back: () => 'ui:lx:r:all:all' },
    lga: { title: '🎖 Give an accolade: pick the winner', statuses: ALL, staff: true, back: () => 'ui:lx:r:all:all' },
    'tm+': { title: '➕ Add a wrestler to the team', statuses: ['approved'], staff: true, lock: true, back: (a) => `ui:tf:v:t:${a}` },
    'fc+': { title: '➕ Add a wrestler to the faction', statuses: ['approved'], staff: true, lock: true, back: (a) => `ui:tf:v:f:${a}` },
    'tn+': { title: '➕ Add a wrestler to the tournament', statuses: ['approved'], staff: true, lock: true, back: (a) => `ui:tn:v:${a}` },
    fd1: { title: '🔥 New feud: pick the first wrestler', statuses: ['approved'], staff: true, back: () => 'ui:fd:l' },
    fd2: { title: '🔥 New feud: pick their rival', statuses: ['approved'], staff: true, back: () => 'ui:fd:l' },
    hof: { title: '🏛 Induct into the Hall of Fame', statuses: ALL, staff: true, back: () => 'ui:hi:h' },
    inj: { title: '🤕 Who is injured?', statuses: ['approved'], staff: true, back: () => 'ui:hi:i' },
    ko: { title: '📨 Offer a contract to…', statuses: ['approved'], staff: true, back: () => 'ui:k:h' },
    sga: { title: '➕ Sign a wrestler up', statuses: ['approved'], staff: true, back: () => 'ui:bk:h' },
    sug: { title: '🔎 Suggest opponents for…', statuses: ['approved'], back: () => 'ui:bk:h' },
    // 3.9
    nom: { title: '🙋 Who are you nominating?', statuses: ALL, back: () => 'ui:lx:v' },
    nom2: { title: '🙋 Pick the other wrestler (rivalry / match)', statuses: ALL, back: (a) => `ui:pg:nom:${String(a).split('.')[0]}:all:0` },
    tin: { title: '🩹 Who is the interim champion?', statuses: ['approved'], staff: true, lock: true, back: (a) => `ui:tt:t:${a}` },
    tun: { title: '🔗 Who is the undisputed champion?', statuses: ['approved'], staff: true, lock: true, back: (a) => `ui:tt:t:${a}` },
    // 4.5.1: who holds a reign (picked, not typed)
    trs: { title: '👤 Who is the champion?', statuses: ['approved', 'retired'], staff: true, back: (a) => `ui:tt:rc:${String(a).split('.')[0]}` },
    trc: { title: '🤼 Pick the first wrestler of the team', statuses: ['approved', 'retired'], staff: true, back: (a) => `ui:tt:rc:${String(a).split('.')[0]}` },
    trp: { title: '🤼 Now pick their tag partner', statuses: ['approved', 'retired'], staff: true, back: (a) => `ui:tt:rc:${String(a).split('.')[0]}` },
    // 4.4: story tools (angles, turns, fines, bounties, injury storylines, special guests on the card)
    ...Object.fromEntries(Object.entries(require('./story').PICK_PURPOSES).map(([k, x]) => [k, { ...x, statuses: ['approved'], staff: true }])),
    // 4.5: momentum and PLE qualifiers
    ...Object.fromEntries(Object.entries(require('./league').PICK_PURPOSES).map(([k, x]) => [k, { ...x, statuses: ['approved'], staff: true }]))
};

async function pickerPayload(interaction, purpose, arg = '0', div = 'all', page = 0) {
    const cfg = PURPOSES[purpose];
    if (!cfg) throw new UserError('That button is from an older version. Run `/fnlw` again.');
    if (cfg.staff) requireAdmin(interaction, 'do that');
    const division = div === 'all' ? null : div;
    const params = [interaction.guildId, cfg.statuses, division];
    const { rows: cnt } = await pool.query(`SELECT COUNT(*)::int AS n FROM characters WHERE guild_id = $1 AND status = ANY($2::text[]) AND ($3::text IS NULL OR division = $3)`, params);
    const total = cnt[0].n;
    const pages = Math.max(1, Math.ceil(total / 25));
    const p = Math.min(Math.max(0, Number(page) || 0), pages - 1);
    const { rows } = await pool.query(
        `SELECT c.id, c.name, c.division, c.status FROM characters c
         WHERE c.guild_id = $1 AND c.status = ANY($2::text[]) AND ($3::text IS NULL OR c.division = $3)
         ORDER BY regexp_replace(lower(c.name), '^the +', ''), c.id LIMIT 25 OFFSET $4`, [...params, p * 25]);
    const embed = new EmbedBuilder().setColor(0xC0392B).setTitle(cfg.title)
        .setDescription(total ? `${total} wrestler${total === 1 ? '' : 's'}${division ? ` in ${DIVISION_LABELS[division]}` : ''}. Pick one from the list${pages > 1 ? ' (◀ ▶ for more)' : ''}.` : 'There are no wrestlers to pick here.');
    const components = [];
    if (!cfg.lock) components.push(...require('../utils/panelKit').rows5([['all', 'All'], ...Object.entries(DIVISION_LABELS)].map(([d, l]) => tab(`ui:pg:${purpose}:${arg}:${d}:t`, l, d === div))));
    if (rows.length) {
        components.push(select(`ui:pk:${purpose}:${arg}`, 'Pick a wrestler', rows.map((c) => ({ label: clip(c.name, 100), value: String(c.id),
            description: clip(`${DIVISION_LABELS[c.division] || c.division}${c.status === 'retired' ? ' · retired' : ''}`, 100) }))));
    }
    const nav = [];
    if (pages > 1) {
        nav.push(btn(`ui:pg:${purpose}:${arg}:${div}:${p - 1}`, '◀', S, p === 0), btn(`ui:x:pg`, `${p + 1} / ${pages}`, S, true), btn(`ui:pg:${purpose}:${arg}:${div}:${p + 1}`, '▶', S, p >= pages - 1));
    }
    const back = cfg.back(arg);
    if (back !== 'ui:h:home') nav.push(btn(back, '◀ Back'));
    if (nav.length) components.push(row(...nav));
    return { embeds: [embed], components: withHome(components) };
}

async function onPick(interaction, purpose, arg, id) {
    const cfg = PURPOSES[purpose];
    if (!cfg) throw new UserError('That button is from an older version. Run `/fnlw` again.');
    if (cfg.staff) requireAdmin(interaction, 'do that');
    if (purpose === 'st') return statsPanel(interaction, id, 'ov');
    if (purpose === 'hh' || purpose === 'tp') return statsPanel(interaction, arg, purpose, id);
    if (purpose === 'lg') return require('./screens').legacyWrestler(interaction, id);
    if (purpose === 'lga') return open(interaction, () => accoladePick(interaction, id), { backRows: [row(btn('ui:lx:r:all:all', '◀ Honor roll'))] });
    if (purpose === 'tm+' || purpose === 'fc+') {
        const t = purpose === 'tm+' ? 't' : 'f';
        return groupAction(interaction, t, arg, () => capture(interaction, t === 't' ? 'tagteam' : 'faction', 'add-member', { [t === 't' ? 'team' : 'faction']: arg, character: id }));
    }
    if (purpose === 'tn+') return tournamentAction(interaction, arg, () => capture(interaction, 'tournament', 'add', { tournament: arg, wrestler1: id }));
    if (purpose === 'fd1') return show(interaction, await pickerPayload(interaction, 'fd2', id));
    if (purpose === 'fd2') {
        if (String(arg) === String(id)) throw new UserError('Pick two different wrestlers.');
        return interaction.showModal(modal(`ui:md:fds:${arg}:${id}`, 'Start a feud', [
            { id: 'name', label: 'Feud name (empty = their two names)', max: 60 },
            { id: 'story', label: 'What started it? (optional)', long: true, max: 300 }]));
    }
    if (purpose === 'hof') {
        return interaction.showModal(modal(`ui:md:hof:${id}`, 'Hall of Fame induction', [{ id: 'blurb', label: 'A line about their legacy (optional)', long: true, max: 180 }]));
    }
    if (purpose === 'inj') {
        return interaction.showModal(modal(`ui:md:inj:${id}`, 'Injury', [
            { id: 'days', label: 'How many days are they out? (1-365)', required: true, max: 3, placeholder: '14' },
            { id: 'reason', label: 'Reason (optional)', max: 60, placeholder: 'Torn ACL, kayfabe injury…' }]));
    }
    if (purpose === 'ko') return interaction.showModal(contractModal(`ui:md:ko:${id}`, 'Offer a contract'));
    if (purpose === 'sga') return require('./staffPanels').signupAdd(interaction, arg, id);
    if (purpose === 'sug') return require('./staffPanels').suggestFor(interaction, id);
    if (purpose === 'nom') return require('./screens').nominatePick(interaction, arg, id);
    if (purpose === 'nom2') { const [poll, first] = String(arg).split('.'); if (first === String(id)) throw new UserError('Pick two different wrestlers.'); return require('./screens').nominate(interaction, poll, first, id); }
    if (purpose === 'tin' || purpose === 'tun') return require('./screens').crownFromPicker(interaction, purpose, arg, id);
    if (['trs', 'trc', 'trp'].includes(purpose)) return require('./screens').reignFromPicker(interaction, purpose, arg, id); // 4.5.1
    if (require('./story').PICK_PURPOSES[purpose]) return require('./story').onPick(interaction, purpose, arg, id); // 4.4
    if (require('./league').PICK_PURPOSES[purpose]) return require('./league').onPick(interaction, purpose, arg, id); // 4.5
    throw new UserError('That button is from an older version. Run `/fnlw` again.');
}

// ================================================================== stats for one wrestler

const STAT_VIEWS = [['ov', '📊 Overview'], ['hi', '📜 Recent'], ['op', '🆚 Opponents'], ['bd', '🏅 Badges'], ['tl', '🕰 Timeline'],
    ['ti', '🏆 Titles'], ['lg', '🎖 Legacy'], ['pc', '🖼 Card'], ['hh', '🥊 Head-to-head'], ['tp', '📐 Tale of the tape']];

function statsRows(charId, view) {
    const b = ([k, label]) => tab(`ui:sx:${charId}:${k}`, label, k === view);
    return [row(...STAT_VIEWS.slice(0, 5).map(b)), row(...STAT_VIEWS.slice(5).map(b)), row(btn(`ui:tc:${charId}`, '🃏 Trading card'), btn('ui:pg:st:0:all:0', '🔄 Another wrestler'), homeRow().components[0])];
}

async function statsPanel(interaction, charId, view = 'ov', other = null) {
    if ((view === 'hh' || view === 'tp') && !other) return open(interaction, () => pickerPayload(interaction, view, charId));
    const rows = statsRows(charId, view);
    return open(interaction, async () => {
        const { requireCharacter } = require('../utils/characterUtils');
        const c = await requireCharacter(interaction.guildId, charId, { statuses: ALL });
        let p;
        if (view === 'ov') p = await capture(interaction, 'stats', 'character', { character: c.id });
        else if (view === 'hi') p = await capture(interaction, 'stats', 'history', { character: c.id, count: 10 });
        else if (view === 'op') p = await capture(interaction, 'stats', 'opponents', { character: c.id });
        else if (view === 'bd') p = await capture(interaction, 'stats', 'badges', { character: c.id });
        else if (view === 'tl') p = await capture(interaction, 'stats', 'timeline', { character: c.id });
        else if (view === 'ti') p = await require('./menus').titleHistoryPayload(interaction.guildId, c.id);
        else if (view === 'lg') p = await capture(interaction, 'legacy', 'view', { character: c.id });
        else if (view === 'pc') p = await capture(interaction, 'character', 'profile', { character: c.id });
        else if (view === 'hh') p = await capture(interaction, 'stats', 'head-to-head', { character1: c.id, character2: other });
        else if (view === 'tp') p = await capture(interaction, 'stats', 'tape', { character1: c.id, character2: other });
        else throw new UserError('That button is from an older version. Run `/fnlw` again.');
        return { ...p, components: rows };
    }, { backRows: rows });
}

// ================================================================== standings

const STAND_TABS = [['lb', '📊 Leaderboards'], ['rk', '📈 Rankings'], ['pw', '⚡ Power'], ['ss', '📅 Season'], ['rv', '🔥 Rivalries']];
const divButtons = (prefix, current, withAll) => require('../utils/panelKit').rows5([...(withAll ? [['all', 'All']] : []), ...Object.entries(DIVISION_LABELS)].map(([d, l]) => tab(`${prefix}:${d}`, l, d === current))); // 3.15: rows of 5

async function standingsPanel(interaction, view = 'pw', a = null, b = null) {
    const tabs = row(...STAND_TABS.map(([k, l]) => tab(`ui:sd:${k}`, l, k === view || (view === 'sr' && k === 'ss') || (view === 'ch' && k === 'lb'))));
    return open(interaction, async () => {
        const guildId = interaction.guildId;
        if (view === 'lb' || view === 'ch') {
            const { buildLeaderboardEmbed, CATEGORY_LABELS } = require('../utils/leaderboardQueries');
            const { PERIOD_LABELS } = require('../utils/statsQueries');
            const cat = CATEGORY_LABELS[a] ? a : 'win_pct';
            const period = PERIOD_LABELS[b] ? b : 'all';
            const p = view === 'ch' ? await capture(interaction, 'stats', 'champions') : { embeds: [await buildLeaderboardEmbed(guildId, cat, period)] };
            return { ...p, components: [tabs,
                select(`ui:sd:lc:${period}`, 'Leaderboard category', Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ label, value, default: view === 'lb' && value === cat }))),
                select(`ui:sd:lp:${cat}`, 'Time period', Object.entries(PERIOD_LABELS).map(([value, label]) => ({ label, value, default: value === period }))),
                row(tab('ui:sd:ch', '👑 Most decorated players', view === 'ch'), homeRow().components[0])] };
        }
        if (view === 'rk') {
            const div = DIVISION_LABELS[a] ? a : 'mens';
            const p = await require('./rankings').rankingsPayload(interaction.guild, div);
            return { ...p, components: withHome([tabs, ...divButtons('ui:sd:rk', div, false)]) };
        }
        if (view === 'pw') {
            const div = DIVISION_LABELS[a] ? a : 'all';
            const { powerEmbed } = require('../utils/powerRankings');
            const { weekKey } = require('../utils/newsletter');
            const embeds = [];
            for (const d of div === 'all' ? Object.keys(DIVISION_LABELS) : [div]) embeds.push((await powerEmbed(guildId, d, weekKey())).embed);
            return { embeds, components: withHome([tabs, ...divButtons('ui:sd:pw', div, true)]) };
        }
        if (view === 'ss' || view === 'sr') {
            const y = Number(a) || thisYear();
            const years = [thisYear(), thisYear() - 1, thisYear() - 2];
            const yrRow = row(...years.map((x) => tab(`ui:sd:ss:${x}`, String(x), view === 'ss' && x === y)), tab(`ui:sd:sr:${y}`, `🖼 ${y} recap picture`, view === 'sr'));
            const p = await asError(() => capture(interaction, 'standings', view === 'ss' ? 'season-standings' : 'season-recap', { year: y }))();
            return { ...p, components: withHome([tabs, yrRow]) };
        }
        if (view === 'rv') {
            const period = ['all', '30d', '90d', '365d'].includes(a) ? a : 'all';
            const p = await asError(() => capture(interaction, 'stats', 'rivalries', { period }))();
            const { PERIOD_LABELS } = require('../utils/statsQueries');
            return { ...p, components: withHome([tabs, row(...Object.entries(PERIOD_LABELS).map(([k, l]) => tab(`ui:sd:rv:${k}`, l, k === period)))]) };
        }
        throw new UserError('That button is from an older version. Run `/fnlw` again.');
    }, { backRows: [tabs] });
}

// ================================================================== Legacy

async function legacyPanel(interaction, kind = 'all', year = 'all', notice = null) {
    return open(interaction, async () => {
        const L = require('../utils/legacy');
        const k = L.KINDS[kind] ? kind : null;
        const y = /^\d{4}$/.test(String(year)) ? Number(year) : null;
        const p = await require('../commands/legacy').honorRoll(interaction.guildId, { kind: k, year: y });
        const { rows: yrs } = await pool.query(`SELECT DISTINCT year FROM legacy WHERE guild_id = $1 ORDER BY year DESC LIMIT 4`, [interaction.guildId]);
        const { rows: polls } = await pool.query(`SELECT COUNT(*)::int AS n FROM award_polls WHERE guild_id = $1 AND status IN ('nominating','voting')`, [interaction.guildId]);
        const kindOpts = [{ label: 'All accolades', value: 'all', default: !k }, ...Object.entries(L.KINDS).map(([v, x]) => ({ label: x.label, value: v, default: v === k }))];
        const components = [select(`ui:lx:k:${y || 'all'}`, 'Show one accolade', kindOpts)];
        if (yrs.length) components.push(row(tab(`ui:lx:r:${k || 'all'}:all`, 'All years', !y), ...yrs.map((r) => tab(`ui:lx:r:${k || 'all'}:${r.year}`, String(r.year), r.year === y))));
        const actions = [btn('ui:pg:lg:0:all:0', '🔎 Look up a wrestler'), btn('ui:lx:v', `🗳 Votes (${polls[0].n} open)`)];
        if (isAdmin(interaction)) actions.push(btn('ui:pg:lga:0:all:0', '🎖 Give accolade', G));
        components.push(row(...actions));
        if (isAdmin(interaction)) components.push(row(btn('ui:lz:vo', '🗳 Open a vote'), btn('ui:lz:an', '🏷 Award names')));
        return withNotice({ ...p, components: withHome(components) }, notice);
    });
}

async function votesPanel(interaction) {
    return open(interaction, async () => {
        const AV = require('../utils/awardVotes');
        const { rows } = await pool.query(`SELECT * FROM award_polls WHERE guild_id = $1 AND status IN ('nominating','voting') ORDER BY id DESC LIMIT 20`, [interaction.guildId]);
        const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle('🗳 Award votes')
            .setDescription(rows.length ? rows.map((p) => `**${AV.pollName(p)}**: ${p.status === 'voting' ? 'voting is open' : 'taking nominations'}`).join('\n')
                : 'No votes are open right now.')
            .setFooter({ text: 'Votes are secret. Only the winner is announced.' });
        const components = [];
        if (rows.length) components.push(select('ui:lx:vp', 'Open a vote', rows.map((p) => ({ label: clip(AV.pollName(p), 100), value: String(p.id), description: p.status === 'voting' ? 'Vote now' : 'Nominations' }))));
        components.push(row(btn('ui:lx:r:all:all', '◀ Honor roll')));
        return { embeds: [embed], components: withHome(components) };
    });
}

async function votePanel(interaction, pollId) {
    return open(interaction, async () => {
        const AV = require('../utils/awardVotes');
        const p = await AV.getPoll(interaction.guildId, pollId);
        const payload = p.status === 'voting' ? await AV.votingPayload(p) : await AV.nominationsPayload(p);
        return { ...payload, components: withHome([...(payload.components || []), row(btn('ui:lx:v', '◀ All votes'))]) };
    });
}

/** Staff: which accolade did this wrestler win? */
async function accoladePick(interaction, charId) {
    requireAdmin(interaction, 'give accolades');
    const L = require('../utils/legacy');
    const { requireCharacter } = require('../utils/characterUtils');
    const c = await requireCharacter(interaction.guildId, charId, { statuses: ALL });
    const names = await L.awardNames(interaction.guildId);
    const opts = [['mitb', 'Money in the Bank'], ['rumble', 'Royal Rumble'], ['mvp', 'Face of FNLW MVP'], ...names.slice(0, 22).map((n, i) => [`a${i}`, n])];
    return {
        embeds: [new EmbedBuilder().setColor(0xE8BF4A).setTitle(`🎖 Give ${c.name} an accolade`).setDescription('Pick the accolade. Next you pick the year and whether to announce it.')],
        components: withHome([select(`ui:lx:ga:${c.id}`, 'Which accolade?', opts.map(([value, label]) => ({ label: clip(label, 100), value }))), row(btn('ui:pg:lga:0:all:0', '◀ Another wrestler'))])
    };
}

// ================================================================== teams & factions

const GROUP = { t: { cmd: 'tagteam', opt: 'team', label: 'Tag Teams', one: 'team', table: 'teams' }, f: { cmd: 'faction', opt: 'faction', label: 'Factions', one: 'faction', table: 'factions' } };

async function groupList(interaction, t = 't', notice = null) {
    const g = GROUP[t] || GROUP.t;
    return open(interaction, async () => {
        const p = await capture(interaction, g.cmd, 'list');
        const { rows } = await pool.query(`SELECT id, name, division FROM ${g.table} WHERE guild_id = $1 AND status = 'active' ORDER BY lower(name) LIMIT 25`, [interaction.guildId]);
        const components = [row(tab('ui:tf:l:t', '👥 Tag Teams', t === 't'), tab('ui:tf:l:f', '🛡 Factions', t === 'f'))];
        if (rows.length) components.push(select(`ui:tf:o:${t}`, `Open a ${g.one}`, rows.map((r) => ({ label: clip(r.name, 100), value: String(r.id), description: DIVISION_LABELS[r.division] }))));
        if (isAdmin(interaction)) components.push(row(btn('ui:tf:new:t', '➕ New tag team', G), btn('ui:tf:new:f', '➕ New faction', G))); // 4.3
        p.content = [`💡 _${isAdmin(interaction) ? `Pick a ${g.one} to see its card. Staff: ➕ make a new one, or open one to change it._` : `Pick a ${g.one} to see its card and who's in it._`}`, p.content].filter(Boolean).join('\n');
        return withNotice({ ...p, components: withHome(components) }, notice);
    });
}

/** Wrestler names typed one per line → approved wrestlers (exact name first, then a unique partial match). */
async function wrestlersByName(guildId, text) {
    const names = String(text || '').split(/\n|,/).map((x) => x.trim()).filter(Boolean);
    const out = [];
    const problems = [];
    for (const n of names) {
        const { rows } = await pool.query(
            `SELECT id, name, division FROM characters WHERE guild_id = $1 AND status = 'approved' AND (lower(name) = lower($2) OR name ILIKE $3)
             ORDER BY (lower(name) = lower($2)) DESC, name LIMIT 6`, [guildId, n, `%${n.replace(/[\\%_]/g, (m) => `\\${m}`)}%`]);
        const exact = rows.filter((r) => r.name.toLowerCase() === n.toLowerCase());
        const pick = exact.length === 1 ? exact[0] : rows.length === 1 ? rows[0] : null;
        if (pick) out.push(pick);
        else problems.push(rows.length ? `"${n}" could be ${rows.map((r) => r.name).join(', ')}` : `no wrestler called "${n}"`);
    }
    return { wrestlers: out, problems };
}

/** ➕ New tag team / faction form sent back. */
async function newGroup(interaction, t) {
    requireAdmin(interaction, 'make teams and factions');
    const tag = t === 't';
    const name = field(interaction, 'name');
    const { wrestlers, problems } = await wrestlersByName(interaction.guildId, field(interaction, 'members'));
    if (problems.length) return groupList(interaction, t, `⚠️ Nothing was made: ${problems.join('; ')}. Use each wrestler's exact name.`);
    let notice;
    try {
        const vals = { name };
        wrestlers.forEach((w, i) => { vals[`member${i + 1}`] = String(w.id); });
        if (tag) {
            if (wrestlers.length < 2 || wrestlers.length > 4) throw new UserError('A tag team needs 2 to 4 wrestlers. For a bigger group, make a faction.');
            notice = (await capture(interaction, 'tagteam', 'create', vals)).content || `✅ **${name}** is a tag team now.`;
        } else {
            if (wrestlers.length < 3 || wrestlers.length > 8) throw new UserError('A faction needs 3 to 8 wrestlers. For 2, make a tag team.');
            for (let n = wrestlers.length + 1; n <= 8; n++) vals[`member${n}`] = null;
            notice = (await capture(interaction, 'faction', 'create', { ...vals, division: wrestlers[0].division })).content || `✅ **${name}** is a faction now.`;
        }
        const story = field(interaction, 'storyline');
        if (story) await require('../commands/team').setStoryline(interaction.guildId, tag ? 'tag' : 'faction', name, story);
        if (!/^⚠️/.test(notice)) notice = `✅ Made **${name}**: ${wrestlers.map((w) => w.name).join(', ')}.${story ? ' 📖 Storyline saved.' : ''}`;
    } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; }
    return groupList(interaction, t, notice);
}

/** ➖ Remove member: if the team holds a tag title, staff choose: vacate, or keep the belts with a replacement. */
async function removeMember(interaction, t, id, charId) {
    requireAdmin(interaction, 'change teams and factions');
    if (t === 't') {
        const { rows: held } = await pool.query(
            `SELECT ti.name FROM title_reigns tr JOIN titles ti ON ti.id = tr.title_id WHERE tr.team_id = $1 AND tr.lost_date IS NULL`, [id]);
        if (held.length) {
            const { rows: c } = await pool.query(`SELECT name FROM characters WHERE id = $1`, [charId]);
            return show(interaction, {
                content: `🏆 **This team holds the ${held.map((h) => h.name).join(' and the ')}.** What happens to ${held.length > 1 ? 'the belts' : 'the belt'} when **${c[0]?.name || 'they'}** leave${c[0] ? 's' : ''}?`,
                embeds: [],
                components: withHome([row(btn(`ui:tf:rk:t:${id}:${charId}`, '🔁 Keep the belts: pick a replacement', G), btn(`ui:tf:rv:t:${id}:${charId}`, '🚫 Vacate the belts', D), btn(`ui:tf:v:t:${id}`, 'Cancel'))])
            });
        }
    }
    return groupAction(interaction, t, id, () => capture(interaction, GROUP[t].cmd, 'remove-member', { [GROUP[t].opt]: id, character: charId }));
}

/** Pick who takes the leaving member's place (same division, not already on the team). */
async function replacePick(interaction, teamId, outId) {
    requireAdmin(interaction, 'change teams');
    const { rows: tm } = await pool.query(`SELECT division, name FROM teams WHERE id = $1 AND guild_id = $2`, [teamId, interaction.guildId]);
    if (!tm[0]) throw new UserError('That team doesn\'t exist anymore.');
    const { rows } = await pool.query(
        `SELECT c.id, c.name FROM characters c JOIN users u ON u.id = c.owner_id
         WHERE c.guild_id = $1 AND c.division = $2 AND c.status = 'approved' AND NOT u.is_placeholder
           AND c.id NOT IN (SELECT character_id FROM team_members WHERE team_id = $3 AND left_at IS NULL)
         ORDER BY regexp_replace(lower(c.name), '^the +', '') LIMIT 25`, [interaction.guildId, tm[0].division, teamId]);
    if (!rows.length) return show(interaction, { content: '⚠️ Nobody else in that division can join. Vacate the belts instead.', embeds: [], components: withHome([row(btn(`ui:tf:v:t:${teamId}`, '◀ Back'))]) });
    return show(interaction, {
        content: `🔁 Who takes their place on **${tm[0].name}**? The team keeps the belts and the new member is added to this title reign.`,
        embeds: [],
        components: withHome([select(`ui:tf:rp:t:${teamId}:${outId}`, 'Pick the replacement', rows.map((r) => ({ label: clip(r.name, 100), value: String(r.id) }))), row(btn(`ui:tf:v:t:${teamId}`, 'Cancel'))])
    });
}

/** Swaps a member out and keeps the team's titles: the newcomer is added to the current reigns. */
async function replaceMember(interaction, teamId, outId, inId) {
    const { requireCharacter } = require('../utils/characterUtils');
    const out = await requireCharacter(interaction.guildId, outId);
    const inn = await requireCharacter(interaction.guildId, inId, { statuses: ['approved'] });
    const { rows: tm } = await pool.query(`SELECT * FROM teams WHERE id = $1 AND guild_id = $2 AND status = 'active'`, [teamId, interaction.guildId]);
    if (!tm[0]) throw new UserError('That team isn\'t active anymore.');
    if (inn.division !== tm[0].division) throw new UserError(`**${inn.name}** is in a different division.`);
    const held = await require('../db/pool').withTransaction(async (client) => {
        const { rows: on } = await client.query(`SELECT 1 FROM team_members WHERE team_id = $1 AND character_id = $2 AND left_at IS NULL`, [teamId, inn.id]);
        if (on.length) throw new UserError(`**${inn.name}** is already on the team.`);
        const { rows: gone } = await client.query(`UPDATE team_members SET left_at = now() WHERE team_id = $1 AND character_id = $2 AND left_at IS NULL RETURNING 1`, [teamId, out.id]);
        if (!gone.length) throw new UserError(`**${out.name}** isn't on the team anymore.`);
        await client.query(`INSERT INTO team_members (team_id, character_id) VALUES ($1, $2)`, [teamId, inn.id]);
        const { rows: reigns } = await client.query(
            `SELECT tr.id, ti.name FROM title_reigns tr JOIN titles ti ON ti.id = tr.title_id WHERE tr.team_id = $1 AND tr.lost_date IS NULL`, [teamId]);
        for (const r of reigns) {
            const { rows: has } = await client.query(`SELECT 1 FROM title_reign_members WHERE reign_id = $1 AND character_id = $2`, [r.id, inn.id]);
            if (!has.length) await client.query(`INSERT INTO title_reign_members (reign_id, character_id) VALUES ($1, $2)`, [r.id, inn.id]);
        }
        return reigns.map((r) => r.name);
    });
    await require('../utils/audit').logAudit(interaction.guildId, interaction.user.id, 'team_member_replaced', { team: tm[0].name, out: out.name, in: inn.name, titles: held });
    return { content: `🔁 **${inn.name}** replaced **${out.name}** on **${tm[0].name}**.${held.length ? ` They keep the ${held.join(' and the ')}.` : ''}` };
}

async function groupMembers(t, id) {
    if (t === 't') return require('../utils/teamUtils').getTeamMembers(id);
    return require('../utils/factionUtils').getFactionMembers(id);
}

async function groupView(interaction, t, id, notice = null) {
    const g = GROUP[t] || GROUP.t;
    const back = row(btn(`ui:tf:l:${t}`, `◀ All ${g.label.toLowerCase()}`));
    return open(interaction, async () => {
        const p = await capture(interaction, g.cmd, 'profile', { [g.opt]: id });
        const { rows } = await pool.query(`SELECT * FROM ${g.table} WHERE id = $1 AND guild_id = $2`, [id, interaction.guildId]);
        const grp = rows[0];
        const components = [];
        if (isAdmin(interaction) && grp?.status === 'active') {
            const staff = [btn(`ui:pg:${t === 't' ? 'tm+' : 'fc+'}:${id}:${grp.division}:0`, '➕ Add member', G), btn(`ui:tf:rm:${t}:${id}`, '➖ Remove member')];
            if (t === 't') staff.push(btn(`ui:tf:rn:${id}`, '✏️ Rename'));
            staff.push(btn(`ui:tf:sl:${t}:${id}`, '📖 Storyline')); // 4.3
            staff.push(btn(`ui:tf:dq:${t}:${id}`, '💔 Disband', D));
            components.push(row(...staff));
        }
        components.push(back);
        return withNotice({ ...p, components: withHome(components) }, notice);
    }, { backRows: [back] });
}

/** Runs a staff change, then shows the team/faction again with what happened on top. */
async function groupAction(interaction, t, id, run) {
    requireAdmin(interaction, 'change teams and factions');
    let notice;
    try { notice = (await run()).content || '✅ Done.'; } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; }
    const { rows } = await pool.query(`SELECT status FROM ${GROUP[t].table} WHERE id = $1`, [id]);
    if (rows[0]?.status !== 'active') return groupList(interaction, t, notice);
    return groupView(interaction, t, id, notice);
}

// ================================================================== tournaments

async function tournamentList(interaction, notice = null) {
    return open(interaction, async () => {
        const p = await asError(() => capture(interaction, 'tournament', 'list'))();
        const { rows } = await pool.query(`SELECT id, name, status FROM tournaments WHERE guild_id = $1 AND status <> 'cancelled' ORDER BY id DESC LIMIT 25`, [interaction.guildId]);
        const components = [];
        if (rows.length) components.push(select('ui:tn:o', 'Open a tournament', rows.map((r) => ({ label: clip(r.name, 100), value: String(r.id), description: r.status === 'signup' ? 'Not started' : r.status === 'active' ? 'In progress' : 'Finished' }))));
        if (isAdmin(interaction)) p.content = [p.content, '_New tournaments: `/tournament create`_'].filter(Boolean).join('\n');
        return withNotice({ ...p, components: withHome(components) }, notice);
    });
}

async function tournamentView(interaction, id, notice = null) {
    const back = row(btn('ui:tn:l', '◀ All tournaments'));
    return open(interaction, async () => {
        const T = require('../utils/tournamentUtils');
        const tour = await T.requireTournament(interaction.guildId, id);
        const p = await capture(interaction, 'tournament', 'bracket', { tournament: tour.id });
        const components = [];
        if (isAdmin(interaction)) {
            if (tour.status === 'signup') {
                components.push(row(btn(`ui:pg:tn+:${tour.id}:${tour.division}:0`, '➕ Add wrestler', G), btn(`ui:tn:rm:${tour.id}`, '➖ Remove wrestler'),
                    ...(T.isTriple(tour) ? [btn(`ui:tn:g:${tour.id}`, '🎯 Pick first-round matches', P)] : []),
                    ...(require('../utils/roundRobin').isRR(tour) ? [btn(`ui:tn:g:${tour.id}`, '🎯 Pick blocks', P)] : []),
                    btn(`ui:tn:sq:${tour.id}`, '▶️ Start (draw the bracket)', P), btn(`ui:tn:cq:${tour.id}`, '✖ Cancel', D)));
                if (T.isTriple(tour)) p.content = [p.content, '_First round is **triple threats**; the winners then go one-on-one. 🎯 lets you choose who is in which match._'].filter(Boolean).join('\n');
                if (require('../utils/roundRobin').isRR(tour)) p.content = [p.content, `_**Round robin** in ${tour.blocks} blocks: win 2, draw 1, loss 0. 🎯 lets you choose the number of blocks and who is in each._`].filter(Boolean).join('\n');
            } else if (tour.status === 'active') {
                const rr = require('../utils/roundRobin').isRR(tour); // 4.5: block matches are fixed, so no ✏️ Edit bracket (undo a result instead)
                components.push(row(btn(`ui:tn:d:${tour.id}:0`, '🏁 Decide a match', P), ...(rr ? [] : [btn(`ui:tn:e:${tour.id}`, '✏️ Edit bracket')]), btn(`ui:tn:post:${tour.id}`, '📣 Post bracket here'), btn(`ui:tn:cq:${tour.id}`, '✖ Cancel', D)));
            } else if (tour.status === 'finished') {
                components.push(row(btn(`ui:tn:post:${tour.id}`, '📣 Post bracket here'), ...(require('../utils/roundRobin').isRR(tour) ? [] : [btn(`ui:tn:e:${tour.id}`, '✏️ Edit bracket')])));
            } else {
                components.push(row(btn(`ui:tn:post:${tour.id}`, '📣 Post bracket here')));
            }
        }
        if (tour.status === 'active') p.content = [p.content, '_Matches logged with `/match log` or your card move the bracket by themselves._'].filter(Boolean).join('\n');
        components.push(back);
        return withNotice({ ...p, components: withHome(components) }, notice);
    }, { backRows: [back] });
}

async function tournamentAction(interaction, id, run) {
    requireAdmin(interaction, 'run tournaments');
    let notice;
    try { notice = (await run()).content || '✅ Done.'; } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; }
    return tournamentView(interaction, id, notice);
}

/** Staff: the undecided bracket matches, each with a button per wrestler. */
async function decidePanel(interaction, id, page = 0) {
    requireAdmin(interaction, 'decide bracket matches');
    return open(interaction, async () => {
        const T = require('../utils/tournamentUtils');
        const tour = await T.requireTournament(interaction.guildId, id, { statuses: ['active'] });
        const { rows } = await pool.query(
            `SELECT tm.id, tm.round, tm.slot, tm.block, a.name AS a, b.name AS b, c.name AS c FROM tournament_matches tm
             JOIN characters a ON a.id = tm.a_id JOIN characters b ON b.id = tm.b_id LEFT JOIN characters c ON c.id = tm.c_id
             WHERE tm.tournament_id = $1 AND tm.winner_id IS NULL AND NOT tm.is_draw ORDER BY tm.round, tm.slot`, [tour.id]);
        const L = require('../utils/roundRobin').letter;
        const where = (m) => (m.round === 0 ? `Block ${L(m.block)}` : `Round ${m.round}, match ${m.slot}`); // 4.5
        const per = 3;
        const pages = Math.max(1, Math.ceil(rows.length / per));
        const pg = Math.min(Math.max(0, Number(page) || 0), pages - 1);
        const list = rows.slice(pg * per, pg * per + per);
        const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle(`🏁 ${tour.name}: decide a match`)
            .setDescription(rows.length ? `Tap who **advances**. Use this for forfeits and walkovers, or results you didn't log as a match.\n\n${list.map((m) => `**${where(m)}:** ${[m.a, m.b, m.c].filter(Boolean).join(' vs ')}`).join('\n')}`
                : 'No bracket matches are waiting right now. The next round fills in as matches are decided.');
        const components = list.map((m) => row(btn(`ui:tn:w:${tour.id}:${m.id}:1`, clip(m.round === 0 ? `${L(m.block)}: ${m.a} wins` : `R${m.round} M${m.slot}: ${m.a} advances`, 80), G), btn(`ui:tn:w:${tour.id}:${m.id}:2`, clip(m.round === 0 ? `${m.b} wins` : `${m.b} advances`, 80), G),
            ...(m.c ? [btn(`ui:tn:w:${tour.id}:${m.id}:3`, clip(`${m.c} advances`, 80), G)] : []),
            ...(m.round === 0 ? [btn(`ui:tn:w:${tour.id}:${m.id}:0`, 'Draw (1 point each)')] : [])));
        const nav = [btn(`ui:tn:v:${tour.id}`, '◀ Bracket')];
        if (pages > 1) nav.push(btn(`ui:tn:d:${tour.id}:${pg - 1}`, '◀', S, pg === 0), btn(`ui:tn:d:${tour.id}:${pg + 1}`, '▶', S, pg >= pages - 1));
        components.push(row(...nav));
        return { embeds: [embed], components: withHome(components) };
    });
}

/** 3.20 staff: fix a running bracket with buttons (replace, swap, undo, change who advanced). */
async function bracketEditPanel(interaction, id, notice = null) {
    requireAdmin(interaction, 'edit brackets');
    const back = row(btn(`ui:tn:v:${id}`, '◀ Bracket'));
    return open(interaction, async () => {
        const T = require('../utils/tournamentUtils');
        const tour = await T.requireTournament(interaction.guildId, id, { statuses: ['active', 'finished'] });
        const all = await T.bracketRows(tour.id);
        const rounds = Math.max(0, ...all.map((m) => m.round));
        const lines = [];
        for (let r = 1; r <= rounds; r++) {
            lines.push(`**${T.roundName(r, rounds, T.isTriple(tour))}**`);
            for (const m of all.filter((x) => x.round === r)) {
                const names = [m.a_name, m.b_name, m.c_name].filter(Boolean);
                lines.push(`${m.winner_id ? '✅' : '▫️'} M${m.slot}: ${names.length ? names.join(' vs ') : '_waiting_'}${m.winner_id ? ` → **${m.w_name}**` : ''}`);
            }
        }
        const spots = (await T.openSpots(tour.id)).length;
        const decided = all.some((m) => m.winner_id);
        const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle(`✏️ ${tour.name}: edit the bracket`)
            .setDescription(clip(`${lines.join('\n')}\n\n🔁 **Replace** someone in a match that isn't decided yet · ↔️ **Swap** two wrestlers · ↩️ **Undo or change** a result.`, 4000));
        const components = [row(btn(`ui:tn:er:${tour.id}`, '🔁 Replace a wrestler', S, !spots), btn(`ui:tn:es:${tour.id}`, '↔️ Swap two spots', S, spots < 2),
            btn(`ui:tn:eu:${tour.id}`, '↩️ Undo or change a result', S, !decided)), back];
        return withNotice({ content: null, embeds: [embed], files: [], attachments: [], components: withHome(components) }, notice);
    }, { backRows: [back] });
}

/** Runs a bracket edit and goes back to the edit screen with what happened (or the problem). */
async function bracketEdit(interaction, id, run) {
    requireAdmin(interaction, 'edit brackets');
    let notice;
    try { notice = await run(); } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; }
    return bracketEditPanel(interaction, id, notice);
}

/** 3.18 staff: who is in which first-round match of a triple-threat tournament (before it starts). */
async function groupsPanel(interaction, id, notice = null) {
    requireAdmin(interaction, 'set up tournaments');
    return open(interaction, async () => {
        const T = require('../utils/tournamentUtils');
        const tour = await T.requireTournament(interaction.guildId, id, { statuses: ['signup'] });
        if (require('../utils/roundRobin').isRR(tour)) return withNotice(await blocksPayload(tour), notice); // 4.5
        const { rows } = await pool.query(`SELECT c.id, c.name, te.grp FROM tournament_entrants te JOIN characters c ON c.id = te.character_id WHERE te.tournament_id = $1 ORDER BY regexp_replace(lower(c.name), '^the +', '')`, [tour.id]);
        const G = T.groupCount(rows.length);
        const inG = (n) => rows.filter((r) => r.grp === n);
        const loose = rows.filter((r) => !(r.grp >= 1 && r.grp <= G));
        const kind = (k) => (k === 3 ? 'triple threat' : k === 2 ? 'singles match unless you add a third' : k === 1 ? 'needs more wrestlers' : 'empty');
        const lines = Array.from({ length: G }, (_, i) => { const g = inG(i + 1); return `**Match ${i + 1}** (${kind(g.length)}): ${g.length ? g.map((r) => r.name).join(' vs ') : '_nobody yet_'}`; });
        const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle(`🎯 ${tour.name}: first-round matches`)
            .setDescription(rows.length < T.minFor(tour)
                ? `Add at least ${T.minFor(tour)} wrestlers first (${rows.length} so far).`
                : `${rows.length} wrestlers → **${G} first-round matches**. Press a match and pick up to 3 wrestlers for it.\n\n${lines.join('\n')}\n\n**Not placed yet (${loose.length}):** ${loose.length ? loose.map((r) => r.name).join(', ') : '_everyone is placed_'}\n-# Anyone not placed when you press Start is drawn at random, filling the matches in order. If the numbers don't divide by 3, the last match is a singles match (2 wrestlers) or a bye (1 wrestler).`);
        const comps = rows.length < T.minFor(tour) ? [] : require('../utils/panelKit').rows5(Array.from({ length: G }, (_, i) => btn(`ui:tn:gm:${tour.id}:${i + 1}`, `Match ${i + 1} (${inG(i + 1).length}/3)`, inG(i + 1).length === 3 ? G_ : P)));
        comps.push(row(btn(`ui:tn:gc:${tour.id}`, '🔀 Clear my picks', S, !rows.some((r) => r.grp)), btn(`ui:tn:v:${tour.id}`, '◀ Back to the tournament')));
        return withNotice({ embeds: [embed], files: [], attachments: [], components: withHome(comps) }, notice);
    });
}
const G_ = ButtonStyle.Success;

/** 4.5 staff: a round robin's blocks before it starts: how many (2 or 4) and who is in each. */
async function blocksPayload(tour) {
    const RR = require('../utils/roundRobin');
    const B = RR.blocksOf(tour);
    const { rows } = await pool.query(`SELECT c.id, c.name, te.grp FROM tournament_entrants te JOIN characters c ON c.id = te.character_id WHERE te.tournament_id = $1 ORDER BY regexp_replace(lower(c.name), '^the +', '')`, [tour.id]);
    const inB = (n) => rows.filter((r) => r.grp === n);
    const loose = rows.filter((r) => !(r.grp >= 1 && r.grp <= B));
    const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle(`🎯 ${tour.name}: blocks`)
        .setDescription([`**${B} blocks.** Everyone in a block wrestles everyone else once (win 2, draw 1, loss 0). Each block winner goes to the ${B === 2 ? 'final' : 'semi-finals'}.`, '',
            ...Array.from({ length: B }, (_, i) => `**Block ${RR.letter(i + 1)}** (${inB(i + 1).length}): ${inB(i + 1).map((r) => r.name).join(', ') || '_nobody yet_'}`), '',
            `**Not placed yet (${loose.length}):** ${loose.length ? loose.map((r) => r.name).join(', ') : '_everyone is placed_'}`,
            '-# Anyone not placed when you press Start is drawn at random into the smallest block.'].join('\n'));
    return {
        embeds: [embed], files: [], attachments: [],
        components: withHome([
            row(...Array.from({ length: B }, (_, i) => btn(`ui:tn:gm:${tour.id}:${i + 1}`, `Block ${RR.letter(i + 1)} (${inB(i + 1).length})`, P))),
            row(btn(`ui:tn:gb:${tour.id}:2`, '2 blocks → final', B === 2 ? G_ : S, B === 2), btn(`ui:tn:gb:${tour.id}:4`, '4 blocks → semis', B === 4 ? G_ : S, B === 4),
                btn(`ui:tn:gc:${tour.id}`, '🔀 Clear my picks', S, !rows.some((r) => r.grp)), btn(`ui:tn:v:${tour.id}`, '◀ Back to the tournament'))])
    };
}

// ================================================================== match result buttons

async function ratePanel(interaction, matchId, notice = null) {
    const FR = require('../utils/fanRatings');
    const [avg, mine] = [(await FR.averages([matchId])).get(String(matchId)), await FR.mine(matchId, interaction.user.id)];
    const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle(`⭐ Rate match #${matchId}`)
        .setDescription([avg ? `Fans: **⭐ ${avg.avg}** from ${avg.votes} rating${avg.votes === 1 ? '' : 's'}` : 'Nobody has rated it yet.',
            mine ? `Your rating: ${'⭐'.repeat(mine)}. Tap again to change it.` : 'Tap how many stars you give it. Only the average is shown.'].join('\n'));
    const payload = withNotice({ embeds: [embed], components: [row(...[1, 2, 3, 4, 5].map((n) => btn(`ui:m:rv:${matchId}:${n}`, '⭐'.repeat(n), n === mine ? P : S)))] }, notice);
    return show(interaction, payload);
}

async function matchStaffPanel(interaction, matchId, msgId, notice = null) {
    requireAdmin(interaction, 'edit or undo matches');
    const { rows } = await pool.query(`SELECT id, notes, stipulation, score FROM matches WHERE id = $1 AND guild_id = $2`, [matchId, interaction.guildId]);
    if (!rows[0]) return show(interaction, { content: `${notice ? `${notice}\n` : ''}Match #${matchId} isn't on record anymore (it was undone).`, components: [] });
    const m = rows[0];
    const embed = new EmbedBuilder().setColor(0x2ECC71).setTitle(`🛠 Match #${matchId}`)
        .setDescription([m.stipulation ? `Stipulation: ${m.stipulation}` : null, m.score ? `Score: ${m.score}` : null, m.notes ? `Notes: ${m.notes}` : null,
            '', 'To change the winner or the finish use the buttons under the result. Title matches can only be undone and logged again.'].filter((x) => x !== null).join('\n'));
    return show(interaction, withNotice({ embeds: [embed], components: [row(btn(`ui:m:e:${matchId}`, '✏️ Edit notes / stipulation / score'), btn(`ui:m:u:${matchId}:${msgId || '0'}`, '↩️ Undo match', D))] }, notice));
}

// ================================================================== contracts

function contractModal(id, title, k = null) {
    return modal(id, title, [
        { id: 'months', label: 'Length in months (1-36)', required: true, max: 2, value: k?.months, placeholder: '12' },
        { id: 'salary', label: 'Pay per month in dollars', required: true, max: 10, value: k?.salary, placeholder: '50000' },
        { id: 'clauses', label: 'Special terms (optional)', max: 150, value: k?.clauses, placeholder: 'Main event guarantee' }]);
}
const contractValues = (interaction) => {
    const months = Number(field(interaction, 'months')), salary = Number(field(interaction, 'salary').replace(/[$,\s]/g, ''));
    if (!Number.isInteger(months) || months < 1 || months > 36) throw new UserError('Months must be a whole number from 1 to 36.');
    if (!Number.isInteger(salary) || salary < 0 || salary > 1000000000) throw new UserError('Pay must be a whole number of dollars (no cents).');
    return { months, salary, clauses: field(interaction, 'clauses') || null };
};

async function contractHome(interaction, view = 'h', notice = null) {
    return open(interaction, async () => {
        const cu = require('../utils/contractUtils');
        const tabs = row(tab('ui:k:h', '🙋 Mine', view === 'h'), tab('ui:k:t:list', '📝 Under contract', view === 'list'), tab('ui:k:t:free-agents', '🆓 Free agents', view === 'free-agents'), tab('ui:k:t:earnings', '💰 Earnings', view === 'earnings'));
        const components = [tabs];
        let p;
        if (view === 'h') {
            const { rows } = await pool.query(
                `SELECT c.id, c.name, c.division FROM characters c JOIN users u ON u.id = c.owner_id
                 WHERE c.guild_id = $1 AND u.discord_id = $2 AND c.status = 'approved' ORDER BY regexp_replace(lower(c.name), '^the +', '') LIMIT 25`, [interaction.guildId, interaction.user.id]);
            const lines = [];
            for (const c of rows) {
                const k = await cu.getActive(c.id);
                const { rows: pend } = await pool.query(`SELECT status FROM contracts WHERE character_id = $1 AND status IN ('offered','requested') LIMIT 1`, [c.id]);
                lines.push(`**${c.name}**: ${k ? `${cu.money(k.salary)}/mo until ${cu.prettyDate(k.end_date)}` : 'free agent'}${pend[0] ? ` · ${pend[0].status === 'offered' ? '📨 offer waiting for you' : '🙋 request waiting for staff'}` : ''}`);
            }
            const { rows: g } = await pool.query(`SELECT contract_win_bonus AS w, contract_title_bonus AS t FROM guilds WHERE guild_id = $1`, [interaction.guildId]);
            const embed = new EmbedBuilder().setColor(0xE8BF4A).setTitle('📝 Contracts')
                .setDescription([lines.length ? lines.join('\n') : 'You don\'t have any approved wrestlers yet.', '',
                    `Bonuses: **${cu.money(g[0].w)}** per win, **${cu.money(g[0].t)}** extra for a title-match win.`, '_Contracts are just for fun. They never affect booking._'].join('\n'));
            p = { embeds: [embed] };
            if (rows.length) components.push(select('ui:k:pick', 'Open one of your wrestlers\' contracts', rows.map((c) => ({ label: clip(c.name, 100), value: String(c.id), description: DIVISION_LABELS[c.division] }))));
        } else {
            p = await asError(() => capture(interaction, 'contract', view))();
        }
        if (isAdmin(interaction)) components.push(row(btn('ui:pg:ko:0:all:0', '📨 Offer a contract', G), btn('ui:kb', '💵 Win bonuses')));
        return withNotice({ ...p, components: withHome(components) }, notice);
    });
}

async function contractView(interaction, charId, notice = null) {
    const back = row(btn('ui:k:h', '◀ Contracts'));
    return open(interaction, async () => {
        const { requireCharacter } = require('../utils/characterUtils');
        const c = await requireCharacter(interaction.guildId, charId, { statuses: ALL });
        const p = await capture(interaction, 'contract', 'view', { character: c.id });
        const acts = [];
        if (c.owner_discord_id === interaction.user.id && c.status === 'approved') acts.push(btn(`ui:k:rq:${c.id}`, '🙋 Ask for a new deal', G));
        if (isAdmin(interaction)) {
            acts.push(btn(`ui:k:of:${c.id}`, '📨 Offer a contract', G));
            const { rows } = await pool.query(`SELECT 1 FROM contracts WHERE character_id = $1 AND status = 'active'`, [c.id]);
            if (rows.length) acts.push(btn(`ui:k:rl:${c.id}`, '✂️ Release', D));
        }
        return withNotice({ ...p, components: withHome([...(acts.length ? [row(...acts)] : []), back]) }, notice);
    }, { backRows: [back] });
}

// ================================================================== my wrestler (owner or staff)

async function requireEditable(interaction, charId) {
    const { requireCharacter } = require('../utils/characterUtils');
    const c = await requireCharacter(interaction.guildId, charId, { statuses: ['approved', 'retired', 'pending'] });
    if (c.owner_discord_id !== interaction.user.id && !isAdmin(interaction)) throw new UserError('Only the wrestler\'s player (or staff) can edit them.');
    return c;
}

async function editModal(interaction, what, charId) {
    const c = await requireEditable(interaction, charId);
    if (what === 'e') {
        return interaction.showModal(modal(`ui:md:ce:${c.id}`, `Edit ${c.name}`, [
            { id: 'name', label: 'Name', required: true, max: 40, value: c.name },
            { id: 'alignment', label: 'Face, heel or neutral', max: 10, value: c.alignment, placeholder: 'face / heel / neutral' },
            { id: 'bio', label: 'One-line bio (empty = none)', max: 120, value: c.bio },
            { id: 'finisher', label: 'Finisher (empty = none)', max: 40, value: c.finisher },
            { id: 'entrance_theme', label: 'Entrance theme: song, YouTube or Spotify link', max: 200, value: c.entrance_theme, placeholder: 'Empty = none' }]));
    }
    if (what === 's') {
        return interaction.showModal(modal(`ui:md:cs:${c.id}`, `${c.name}: story & moves`, [
            { id: 'signatures', label: 'Signature moves, split by commas', max: 160, value: c.signatures },
            { id: 'catchphrase', label: 'Catchphrase or gimmick', max: 80, value: c.catchphrase },
            { id: 'billed_from', label: 'Hometown / billed from (optional)', max: 60, value: c.billed_from }, // 4.5: character sheet
            { id: 'height_weight', label: 'Height & weight (optional)', max: 40, value: c.height_weight, placeholder: '6\'4", 250 lbs' },
            { id: 'story', label: 'Story (shown on the Story page)', long: true, max: 1500, value: c.lore }]));
    }
    // 4.10: upload the picture right in the form (or paste a link)
    const { LabelBuilder, FileUploadBuilder } = require('discord.js');
    const link = new TextInputBuilder().setCustomId('image_url').setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(400).setPlaceholder('https://… (or - to remove the picture)');
    return interaction.showModal(new ModalBuilder().setCustomId(`ui:md:cp:${c.id}`).setTitle(clip(`${c.name}: picture`, 45)).addLabelComponents(
        new LabelBuilder().setLabel('Upload a picture').setDescription('A PNG render with a see-through background looks best.').setFileUploadComponent(new FileUploadBuilder().setCustomId('pic').setRequired(false).setMaxValues(1)),
        new LabelBuilder().setLabel('…or a picture link (optional)').setTextInputComponent(link)));
}

/** Builds the edit options: only what changed; a field emptied by the user becomes "-" (clear). */
function changedValues(interaction, c, map) {
    const out = {};
    for (const [input, col, opt] of map) {
        const v = field(interaction, input);
        const before = c[col] ? String(c[col]) : '';
        if (v === before) continue;
        out[opt || input] = v === '' ? '-' : v;
    }
    return out;
}

async function afterEdit(interaction, charId, notice) {
    return open(interaction, async () => {
        const p = await require('./menus').whoisPayload(interaction, { characterId: charId });
        return withNotice({ ...p, components: withHome(p.components || []) }, notice);
    });
}

// ================================================================== feuds

async function feudList(interaction, notice = null) {
    return open(interaction, async () => {
        const p = await asError(() => capture(interaction, 'feud', 'list'))();
        const { rows } = await pool.query(
            `SELECT f.id, f.name, f.status, a.name AS a, b.name AS b FROM feuds f JOIN characters a ON a.id = f.char_a JOIN characters b ON b.id = f.char_b
             WHERE f.guild_id = $1 ORDER BY (f.status = 'active') DESC, f.id DESC LIMIT 25`, [interaction.guildId]);
        const components = [];
        if (rows.length) components.push(select('ui:fd:o', 'Open a feud', rows.map((f) => ({ label: clip(f.name, 100), value: String(f.id), description: clip(`${f.a} vs ${f.b}${f.status === 'active' ? '' : ' · ended'}`, 100) }))));
        if (isAdmin(interaction)) components.push(row(btn('ui:pg:fd1:0:all:0', '🔥 Start a feud', G)));
        return withNotice({ ...p, components: withHome(components) }, notice);
    });
}

async function feudView(interaction, id, notice = null) {
    const back = row(btn('ui:fd:l', '◀ All feuds'));
    return open(interaction, async () => {
        const p = await capture(interaction, 'feud', 'view', { feud: id });
        const { rows } = await pool.query(`SELECT status FROM feuds WHERE id = $1 AND guild_id = $2`, [id, interaction.guildId]);
        const components = [];
        if (isAdmin(interaction) && rows[0]?.status === 'active') {
            components.push(row(btn(`ui:fd:lg:${id}`, '📖 Add a moment', G), btn(`ui:fd:ht:${id}`, '🌡 Set heat'), btn(`ui:fd:end:${id}`, '🏁 End feud', D)));
        }
        components.push(back);
        return withNotice({ ...p, components: withHome(components) }, notice);
    }, { backRows: [back] });
}

// ================================================================== channels (staff)

const CHANNELS = [
    ['pending', 'Approvals & streak prompts', 'pending_channel_id'], ['staff', 'Staff reminders & bot alerts', 'admin_channel_id'],
    ['matches', 'Match results copy', 'matches_channel_id'], ['monthly', 'Wrestler of the Month', 'monthly_channel_id'],
    ['newsletter', 'Weekly newsletter', 'newsletter_channel_id'], ['legacy', 'Legacy announcements', 'legacy_channel_id'],
    ['power', 'Weekly power rankings', 'power_channel_id'], ['reminders', 'Unfinished match pings (daily)', 'reminders_channel_id'],
    ['history', 'Championship history', 'history_channel_id'], ['champions', 'Live champions board', 'champions_channel_id'], ['roster', 'Live roster: main channel', 'roster_channel_id'],
    ['roster_mens', "Live roster: Men's", 'roster_channel_mens'], ['roster_womens', "Live roster: Women's", 'roster_channel_womens'],
    ['roster_custom', 'Live roster: Custom', 'roster_channel_custom'], ['roster_custom_womens', "Live roster: Custom Women's", 'roster_channel_custom_womens'],
    ['roster_luchaderpy', 'Live roster + standings: 🟣 LuchaDerpy', 'roster_channel_luchaderpy'], ['lucha_card', '🟣 LuchaDerpy show card', 'luchaderpy_card_channel_id'], // 3.15
    // 4.4
    ['news', '📰 News & announcements (#ANDNEW, angles, turns, bounties)', 'ai_news_channel_id'], ['commentary', '🎙 Commentary booth recaps', 'commentary_channel_id'],
    ['welcome', '👋 Welcome new members (Lil Jimmy greets them)', 'welcome_channel_id']]; // 4.10

async function channelsPanel(interaction, notice = null) {
    requireAdmin(interaction, 'change bot channels');
    return open(interaction, async () => {
        const p = await capture(interaction, 'admin', 'channels');
        // 4.4: the two new channels aren't in /admin channels, so say where they are here
        const { rows: [g] } = await pool.query(`SELECT ai_news_channel_id, ai_gm_channel_id, commentary_channel_id, welcome_channel_id FROM guilds WHERE guild_id = $1`, [interaction.guildId]);
        const extra = `**📰 News & announcements:** ${g?.ai_news_channel_id ? `<#${g.ai_news_channel_id}>` : g?.ai_gm_channel_id ? `<#${g.ai_gm_channel_id}> _(Lil Jimmy's channel)_` : '_not set_'}\n**🎙 Commentary:** ${g?.commentary_channel_id ? `<#${g.commentary_channel_id}>` : '_not set_'}\n**👋 Welcome:** ${g?.welcome_channel_id ? `<#${g.welcome_channel_id}>` : '_off_'}`;
        if (p.embeds?.[0]?.data) p.embeds[0] = EmbedBuilder.from(p.embeds[0]).addFields({ name: '4.4 channels', value: extra });
        else p.content = [p.content, extra].filter(Boolean).join('\n');
        return withNotice({ ...p, components: withHome([select('ui:ch:k', 'Change where the bot posts…', CHANNELS.map(([value, label]) => ({ label, value }))), row(btn('ui:ad:h', '◀ Staff'), btn('ui:h:staff', '🛠 Staff'))]) }, notice);
    });
}

async function channelPick(interaction, key) {
    requireAdmin(interaction, 'change bot channels');
    const c = CHANNELS.find((x) => x[0] === key);
    if (!c) throw new UserError('That button is from an older version. Run `/fnlw` again.');
    const menu = new ChannelSelectMenuBuilder().setCustomId(`ui:ch:s:${key}`).setPlaceholder(`Pick the channel for: ${c[1]}`).setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);
    const buttons = [btn('ui:ch:h', '◀ Back')];
    if (!['pending', 'history'].includes(key)) buttons.push(btn(`ui:ch:off:${key}`, '🔕 Turn this off', D));
    return show(interaction, {
        embeds: [new EmbedBuilder().setColor(0x5865F2).setTitle(`📺 ${c[1]}`).setDescription('Pick a channel below. It\'s saved as soon as you pick it.')],
        components: withHome([new ActionRowBuilder().addComponents(menu), row(...buttons)])
    });
}

async function setChannel(interaction, key, channelId) {
    requireAdmin(interaction, 'change bot channels');
    let notice;
    try {
        if (key === 'history') notice = (await capture(interaction, 'admin', 'history', { channel: channelId ? { id: channelId } : null })).content;
        else if (key === 'lucha_card') { // 3.15
            await pool.query(`UPDATE guilds SET luchaderpy_card_channel_id = $2 WHERE guild_id = $1`, [interaction.guildId, channelId || null]);
            notice = channelId ? `📣 Posting the LuchaDerpy card now sends it to <#${channelId}>.` : 'The LuchaDerpy card is posted where you press 📣 Post again.';
        }
        else if (key === 'welcome') { // 4.10
            await pool.query(`UPDATE guilds SET welcome_channel_id = $2 WHERE guild_id = $1`, [interaction.guildId, channelId || null]);
            notice = channelId ? `👋 Lil Jimmy will welcome new members in <#${channelId}>. Questions go to ${require('./welcome').contactsOf((await pool.query(`SELECT welcome_contacts FROM guilds WHERE guild_id = $1`, [interaction.guildId])).rows[0]).map((id) => `<@${id}>`).join(' or ')}.` : '👋 The welcome message is off.';
        }
        else if (key === 'news' || key === 'commentary') { // 4.4
            await pool.query(`UPDATE guilds SET ${key === 'news' ? 'ai_news_channel_id' : 'commentary_channel_id'} = $2 WHERE guild_id = $1`, [interaction.guildId, channelId || null]);
        }
        else if (key.startsWith('roster') || key === 'champions') notice = await require('../utils/rosterBoard').setChannel(interaction.client, interaction.guildId, key, channelId || null); // 3.11 / 3.12 / 3.14
        else if (channelId) await capture(interaction, 'admin', 'channels', { [key]: { id: channelId } });
        else await capture(interaction, 'admin', 'channels', { turn_off: key });
        notice = `✅ Saved.${notice ? ` ${notice}` : ''}`;
    } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; }
    return channelsPanel(interaction, clip(notice, 600));
}

// ================================================================== Hall of Fame & injuries

async function hofPanel(interaction, notice = null) {
    return open(interaction, async () => {
        const p = await asError(() => capture(interaction, 'directory', 'hof-list'))();
        const { rows } = await pool.query(`SELECT c.id, c.name FROM hall_of_fame h JOIN characters c ON c.id = h.character_id WHERE h.guild_id = $1 ORDER BY h.inducted_at DESC LIMIT 25`, [interaction.guildId]);
        const components = [];
        if (rows.length) components.push(select('ui:hi:hv', 'See a legend\'s Hall of Fame graphic', rows.map((r) => ({ label: clip(r.name, 100), value: String(r.id) }))));
        const nav = [btn('ui:h:roster', '◀ Roster'), btn('ui:hi:i', '🤕 Injuries')];
        if (isAdmin(interaction)) nav.push(btn('ui:pg:hof:0:all:0', '🏛 Induct someone', G));
        if (isAdmin(interaction) && rows.length) components.push(select('ui:hi:hx', '🗑 Take someone out of the Hall of Fame (staff)', rows.map((r) => ({ label: clip(r.name, 100), value: String(r.id) }))));
        components.push(row(...nav));
        return withNotice({ ...p, components: withHome(components) }, notice);
    });
}

async function injuryPanel(interaction, notice = null) {
    return open(interaction, async () => {
        const p = await asError(() => capture(interaction, 'directory', 'injury-list'))();
        const components = [];
        const { ACTIVE } = require('../utils/injuryUtils');
        const { rows } = await pool.query(`SELECT c.id, c.name FROM injuries i JOIN characters c ON c.id = i.character_id WHERE c.guild_id = $1 AND ${ACTIVE} ORDER BY c.name LIMIT 25`, [interaction.guildId]);
        if (isAdmin(interaction) && rows.length) components.push(select('ui:hi:ic', '💪 Mark someone healthy again', rows.map((r) => ({ label: clip(r.name, 100), value: String(r.id) }))));
        const nav = [btn('ui:h:roster', '◀ Roster'), btn('ui:hi:h', '🏛 Hall of Fame')];
        if (isAdmin(interaction)) nav.push(btn('ui:pg:inj:0:all:0', '🤕 Add an injury', G));
        components.push(row(...nav));
        return withNotice({ ...p, components: withHome(components) }, notice);
    });
}

// ================================================================== unfinished matches (staff)

async function today(guildId) {
    const { rows } = await pool.query(`SELECT tz FROM guilds WHERE guild_id = $1`, [guildId]);
    return require('../utils/titleWatch').localNow(rows[0]?.tz).date;
}

const CARD_PICK = { all: 'All cards', raw: 'RAW', smackdown: 'SmackDown', luchaderpy: 'LuchaDerpy' };
const late = (n) => `${n} day${n === 1 ? '' : 's'} late`;
/** Unfinished matches, optionally only one card (raw / smackdown). */
async function unfinishedList(guildId, brand = 'all') {
    const list = await require('../utils/unfinished').listUnfinished(guildId, await today(guildId));
    return CARD_PICK[brand] && brand !== 'all' ? list.filter((m) => m.brand === brand) : list;
}

async function unfinishedPanel(interaction, notice = null, brand = 'all') {
    requireAdmin(interaction, 'see unfinished matches');
    if (!CARD_PICK[brand]) brand = 'all';
    return open(interaction, async () => {
        const U = require('../utils/unfinished');
        const list = await unfinishedList(interaction.guildId, brand);
        const { rows } = await pool.query(`SELECT reminders_channel_id FROM guilds WHERE guild_id = $1`, [interaction.guildId]);
        const auto = rows[0]?.reminders_channel_id;
        const secs = U.sections(list);
        const byBrand = (b) => list.filter((m) => m.brand === b).length;
        const summary = list.length
            ? [`**${list.length}** match${list.length === 1 ? '' : 'es'} still to play${brand === 'all' ? ` · 🟥 RAW **${byBrand('raw')}** · 🟦 SmackDown **${byBrand('smackdown')}** · 🟪 LuchaDerpy **${byBrand('luchaderpy')}**` : ''}.`,
                `Oldest: **${late(Math.max(...list.map((m) => m.days_late)))}** · players to ping: **${new Set(list.flatMap((m) => m.players)).size}**`].join('\n')
            : `✅ Nothing unfinished${brand === 'all' ? '. Every match on a past card has a result.' : ` on the ${CARD_PICK[brand]} card.`}`;
        const embed = new EmbedBuilder().setColor(list.length ? 0xE67E22 : 0x2ECC71).setTitle(`⏳ Unfinished matches${brand === 'all' ? '' : `: ${CARD_PICK[brand]}`} (${list.length})`).setDescription(summary)
            .setFooter({ text: `${auto ? `Daily pings: on (around 1 pm, up to ${U.MAX_PINGS} days in a row per match)` : 'Daily pings: off. Turn them on in 📺 Channels → Unfinished match pings.'} · A card with no show date (📅 Schedule in /card view → 🧰 More tools) counts from the day it was made.` });
        // one field per card; a long card continues in the next field
        let fields = 0;
        for (const sec of secs) {
            let chunk = [], part = 0;
            const flush = () => {
                if (!chunk.length || fields >= 24) return;
                embed.addFields({ name: clip(part ? `${sec.title} (continued)` : sec.title, 256), value: chunk.join('\n').slice(0, 1024) });
                fields++; part++; chunk = [];
            };
            for (const l of sec.lines) {
                if ([...chunk, l].join('\n').length > 1000) flush();
                chunk.push(l);
            }
            flush();
        }
        if (fields >= 24) embed.addFields({ name: '…', value: 'More matches than fit here. Pick one card with the buttons below.' });
        const cards = row(...Object.entries(CARD_PICK).map(([k, l]) => tab(`ui:uf:h:${k}`, k === 'raw' ? '🟥 RAW' : k === 'smackdown' ? '🟦 SmackDown' : k === 'luchaderpy' ? '🟪 LuchaDerpy' : 'All cards', k === brand)));
        const pingLabel = brand === 'all' ? '📣 Ping them here now' : `📣 Ping the ${CARD_PICK[brand]} players here`;
        const buttons = [btn(`ui:uf:p:${brand}`, pingLabel, P, !list.some((m) => m.players.length)), btn('ui:h:staff', '◀ Staff')];
        if (!auto) buttons.push(btn('ui:ch:k:reminders', '🔔 Set up daily pings'));
        return withNotice({ embeds: [embed], components: withHome([cards, row(...buttons)]) }, notice);
    });
}

// ================================================================== staff actions for one wrestler (3.5)

async function wrestlerStaffPanel(interaction, charId, notice = null) {
    requireAdmin(interaction, 'manage wrestlers');
    return open(interaction, async () => {
        const { getCharacterById } = require('../utils/characterUtils');
        const c = await getCharacterById(charId);
        if (!c || String(c.guild_id) !== String(interaction.guildId)) {
            return withNotice({ content: 'That wrestler doesn\'t exist anymore.', components: [homeRow()] }, notice);
        }
        const embed = new EmbedBuilder().setColor(0xC0392B).setTitle(`🛠 Staff: ${c.name}`)
            .setDescription([`**Status:** ${c.status}`, `**Division:** ${DIVISION_LABELS[c.division] || c.division}`, `**Player:** ${c.unclaimed ? '_nobody (unclaimed)_' : `<@${c.owner_discord_id}>`}`, `**Overall:** ${c.overall || '_not set_'}`, '',
                'Every button runs the normal `/character` command, so its usual checks apply (titles, teams, the wrestler limit…).'].join('\n'));
        const r1 = [];
        if (c.status === 'approved') r1.push(btn(`ui:ws:ret:${c.id}`, '📦 Retire'));
        if (c.status === 'retired') r1.push(btn(`ui:ws:res:${c.id}`, '♻️ Restore', G));
        if (!c.unclaimed && ['approved', 'retired'].includes(c.status)) r1.push(btn(`ui:ws:unc:${c.id}`, '🙅 Unclaim (take off the player)'));
        r1.push(btn(`ui:ov:${c.id}`, '🔢 Set overall'));
        r1.push(btn(`ui:ws:pop:${c.id}`, `⭐ Popularity${c.popularity ? `: ${c.popularity}` : ''}`)); // 4.5
        r1.push(btn(`ui:ws:delq:${c.id}`, '🗑 Delete', D));
        const give = new UserSelectMenuBuilder().setCustomId(`ui:ws:to:${c.id}`).setPlaceholder(c.unclaimed ? 'Give to a player…' : 'Move to another player…');
        // 3.15: LuchaDerpy is not a division you move a wrestler into: 🟣 versions are tied to their Men's superstar
        const divs = c.division === 'luchaderpy' ? [] : Object.entries(DIVISION_LABELS).filter(([d]) => d !== c.division && d !== 'luchaderpy').map(([d, l]) => btn(`ui:ws:dv:${c.id}:${d}`, `➡️ ${l}`));
        const L = require('../utils/lucha');
        const other = await L.otherHalf(c);
        if (c.division === 'luchaderpy') embed.addFields({ name: '🟣 LuchaDerpy version', value: `of the Men's superstar **${c.name}**${other && !other.unclaimed ? ` (🟢 <@${other.owner_discord_id}>)` : ' (🟢 open)'}. Its record and titles are separate from Men's.` });
        else if (other && !other.unclaimed && other.status === 'approved') embed.addFields({ name: '🟣 LuchaDerpy', value: `<@${other.owner_discord_id}> uses **${c.name}** in LuchaDerpy.` });
        const extra = c.division === 'luchaderpy' && other ? [row(btn(`ui:ws:v:${other.id}`, '🟢 Men\'s version'))] : other ? [row(btn(`ui:ws:v:${other.id}`, '🟣 LuchaDerpy version'))] : [];
        return withNotice({ embeds: [embed], components: withHome([row(...r1), new ActionRowBuilder().addComponents(give), ...(divs.length ? [row(...divs)] : []), ...extra, row(btn(`ui:ws:back:${c.id}`, '◀ Back to wrestler'))]) }, notice);
    });
}

/** Runs a /character staff command for this wrestler; shows its answer (or its own confirm buttons). */
async function wrestlerStaffRun(interaction, charId, sub, values = {}) {
    requireAdmin(interaction, 'manage wrestlers');
    let p;
    try { p = await capture(interaction, 'character', sub, { character: charId, ...values }); } catch (e) { if (!(e instanceof UserError)) throw e; return wrestlerStaffPanel(interaction, charId, `⚠️ ${e.message}`); }
    if (p.components?.length) return show(interaction, { ...p, components: [...p.components, row(btn(`ui:ws:v:${charId}`, '◀ Back'))] }); // a "heads up" confirm
    return wrestlerStaffPanel(interaction, charId, p.content || '✅ Done.');
}

// ================================================================== home sections

// 4.3: a one-line "what is this / what to do" tip on top of each section
const SECTION_TIPS = {
    stand: 'Switch between leaderboards, division ladders and power rankings with the buttons.',
    stats: 'Pick a wrestler to see their record, match history, opponents and head-to-head.',
    legacy: 'The honor roll: Money in the Bank, Royal Rumble, MVP, yearly awards and the Hall of Fame.',
    feuds: 'Pick a feud to see its timeline and how heated it is.',
    tourn: 'Pick a tournament to see its bracket and who\'s still in.',
    contract: 'Contracts are just for fun: who\'s signed, free agents and career earnings.'
};
/** Puts a 💡 tip line on the first real screen this interaction shows. */
function withTip(interaction, text) {
    if (!text) return interaction;
    let done = false;
    const add = (p) => {
        if (done || !p || typeof p !== 'object' || /^⏳/.test(p.content || '')) return p;
        done = true;
        return { ...p, content: [`💡 _${text}_`, p.content].filter(Boolean).join('\n') };
    };
    return new Proxy(interaction, {
        get(t, k) {
            if (k === 'update' || k === 'editReply' || k === 'reply') return (p) => t[k](add(p));
            const v = Reflect.get(t, k, t);
            return typeof v === 'function' ? v.bind(t) : v;
        }
    });
}

function openSection(interaction, key) {
    interaction = withTip(interaction, SECTION_TIPS[key]);
    if (key === 'stand') return standingsPanel(interaction, 'pw');
    if (key === 'stats') return open(interaction, () => pickerPayload(interaction, 'st'));
    if (key === 'legacy') return legacyPanel(interaction);
    if (key === 'teams') return groupList(interaction, 't');
    if (key === 'feuds') return feudList(interaction);
    if (key === 'tourn') return tournamentList(interaction);
    if (key === 'contract') return contractHome(interaction);
    throw new UserError('That button is from an older version. Run `/fnlw` again.');
}

// ================================================================== router

async function handle(interaction, parts) {
    const [, kind, a, b, c, d] = parts;
    const v = interaction.values?.[0];

    if (kind === 'pg') return open(interaction, () => pickerPayload(interaction, a, b, c, d));
    if (kind === 'pk') return onPick(interaction, a, b, v);

    if (kind === 'sx') return statsPanel(interaction, a, b);
    if (kind === 'sd') {
        if (a === 'lc') return standingsPanel(interaction, 'lb', v, b);
        if (a === 'lp') return standingsPanel(interaction, 'lb', b, v);
        return standingsPanel(interaction, a, b);
    }

    if (kind === 'lx') {
        if (a === 'r') return legacyPanel(interaction, b, c);
        if (a === 'k') return legacyPanel(interaction, v, b);
        if (a === 'v') return votesPanel(interaction);
        if (a === 'vp') return votePanel(interaction, v);
        if (a === 'ga') {
            requireAdmin(interaction, 'give accolades');
            return interaction.showModal(modal(`ui:md:lga:${b}:${v}`, 'Give the accolade', [
                { id: 'year', label: 'Year', required: true, max: 4, value: thisYear() },
                { id: 'notes', label: 'Note (optional), e.g. the show', max: 150 },
                { id: 'announce', label: 'Announce it in the Legacy channel? yes/no', required: true, max: 3, value: 'yes' }]));
        }
    }

    if (kind === 'tf') {
        if (a === 'l') return groupList(interaction, b);
        if (a === 'o') return groupView(interaction, b, v);
        if (a === 'v') return groupView(interaction, b, c);
        if (a === 'rm') {
            requireAdmin(interaction, 'change teams and factions');
            const members = await groupMembers(b, c);
            if (!members.length) throw new UserError('Nobody is in it.');
            return show(interaction, { content: 'Who leaves?', embeds: [], components: withHome([select(`ui:tf:rs:${b}:${c}`, 'Pick who to remove', members.map((m) => ({ label: clip(m.name, 100), value: String(m.id) }))), row(btn(`ui:tf:v:${b}:${c}`, '◀ Back'))]) });
        }
        if (a === 'rs') return removeMember(interaction, b, c, v);
        if (a === 'rv') return groupAction(interaction, b, c, () => capture(interaction, GROUP[b].cmd, 'remove-member', { [GROUP[b].opt]: c, character: d }));
        if (a === 'rk') return replacePick(interaction, c, d);
        if (a === 'rp') return groupAction(interaction, 't', c, () => replaceMember(interaction, c, d, v));
        if (a === 'new') {
            requireAdmin(interaction, 'make teams and factions');
            const tag = b === 't';
            return interaction.showModal(modal(`ui:md:tnew:${tag ? 't' : 'f'}`, tag ? 'New tag team' : 'New faction', [
                { id: 'name', label: tag ? 'Team name' : 'Faction name', required: true, max: 40 },
                { id: 'members', label: tag ? 'Wrestlers (2 to 4, one per line)' : 'Wrestlers (3 to 8, one per line)', required: true, long: true, max: 400, placeholder: 'Jey Uso\nJimmy Uso' },
                { id: 'storyline', label: 'How they became a team (optional)', long: true, max: 500 }]));
        }
        if (a === 'sl') {
            requireAdmin(interaction, 'change teams and factions');
            const { rows } = await pool.query(`SELECT storyline FROM ${GROUP[b].table} WHERE id = $1 AND guild_id = $2`, [c, interaction.guildId]);
            return interaction.showModal(modal(`ui:md:tsl:${b}:${c}`, 'How they became a team', [
                { id: 'storyline', label: 'Storyline (leave empty to remove it)', long: true, max: 500, value: rows[0]?.storyline }]));
        }
        if (a === 'rn') {
            requireAdmin(interaction, 'rename teams');
            const { rows } = await pool.query(`SELECT name FROM teams WHERE id = $1 AND guild_id = $2`, [b, interaction.guildId]);
            return interaction.showModal(modal(`ui:md:trn:${b}`, 'Rename the team', [{ id: 'name', label: 'New name', required: true, max: 40, value: rows[0]?.name }]));
        }
        if (a === 'dq') {
            requireAdmin(interaction, 'disband teams and factions');
            return show(interaction, { content: `Disband this ${GROUP[b].one}? Its record is kept${b === 't' ? ', and any tag title it holds becomes vacant' : ''}.`, embeds: [], components: [row(btn(`ui:tf:dy:${b}:${c}`, 'Yes, disband', D), btn(`ui:tf:v:${b}:${c}`, 'Cancel'))] });
        }
        if (a === 'dy') return groupAction(interaction, b, c, () => capture(interaction, GROUP[b].cmd, 'disband', { [GROUP[b].opt]: c }));
    }

    if (kind === 'tn') {
        if (a === 'l') return tournamentList(interaction);
        if (a === 'o') return tournamentView(interaction, v);
        if (a === 'v') return tournamentView(interaction, b);
        if (a === 'd') return decidePanel(interaction, b, c);
        if (a === 'g') return groupsPanel(interaction, b);
        if (a === 'gm' || a === 'gs' || a === 'gc' || a === 'gb') { // 3.18: pick who is in a first-round match (4.5: or a round-robin block)
            requireAdmin(interaction, 'set up tournaments');
            const T = require('../utils/tournamentUtils');
            const RR = require('../utils/roundRobin');
            const tour = await T.requireTournament(interaction.guildId, b, { statuses: ['signup'] });
            const rr = RR.isRR(tour);
            if (a === 'gb') {
                if (!rr || !['2', '4'].includes(c)) throw new UserError('That button is from an older version.');
                await pool.query(`UPDATE tournaments SET blocks = $2 WHERE id = $1`, [tour.id, Number(c)]);
                if (c === '2') await pool.query(`UPDATE tournament_entrants SET grp = NULL WHERE tournament_id = $1 AND grp > 2`, [tour.id]);
                return groupsPanel(interaction, b, `✅ ${c} blocks.`);
            }
            if (a === 'gc') { await pool.query(`UPDATE tournament_entrants SET grp = NULL WHERE tournament_id = $1`, [tour.id]); return groupsPanel(interaction, b, 'Cleared. Everyone is drawn at random unless you place them.'); }
            const n = Number(c);
            const cap = rr ? 8 : 3;
            const word = rr ? `Block ${RR.letter(n)}` : `match ${n}`;
            const { rows } = await pool.query(`SELECT c.id, c.name, te.grp FROM tournament_entrants te JOIN characters c ON c.id = te.character_id WHERE te.tournament_id = $1 ORDER BY regexp_replace(lower(c.name), '^the +', '') LIMIT 25`, [tour.id]);
            if (!(n >= 1 && n <= (rr ? RR.blocksOf(tour) : T.groupCount(rows.length)))) return groupsPanel(interaction, b, `⚠️ That ${rr ? 'block' : 'match'} doesn't exist anymore.`);
            if (!rows.length) return groupsPanel(interaction, b, '⚠️ Add wrestlers first.');
            if (a === 'gm') {
                const menu = new StringSelectMenuBuilder().setCustomId(`ui:tn:gs:${tour.id}:${n}`).setPlaceholder(`Who is in ${word}? (up to ${cap})`).setMinValues(0).setMaxValues(Math.min(cap, rows.length))
                    .addOptions(rows.map((r) => ({ label: clip(r.name, 100), value: String(r.id), default: r.grp === n, description: r.grp && r.grp !== n ? `Now in ${rr ? `Block ${RR.letter(r.grp)}` : `match ${r.grp}`}` : undefined })));
                return show(interaction, { content: `🎯 **${word[0].toUpperCase()}${word.slice(1)}:** pick up to ${cap} wrestlers, then press outside the menu. Picking someone from another ${rr ? 'block' : 'match'} moves them here.`, embeds: [], files: [], attachments: [],
                    components: withHome([new ActionRowBuilder().addComponents(menu), row(btn(`ui:tn:g:${tour.id}`, '◀ Back'))]) });
            }
            const picked = (interaction.values || []).filter((x) => rows.some((r) => String(r.id) === String(x))).slice(0, cap);
            await pool.query(`UPDATE tournament_entrants SET grp = NULL WHERE tournament_id = $1 AND grp = $2`, [tour.id, n]);
            if (picked.length) await pool.query(`UPDATE tournament_entrants SET grp = $2 WHERE tournament_id = $1 AND character_id = ANY($3::bigint[])`, [tour.id, n, picked]);
            return groupsPanel(interaction, b, `${word[0].toUpperCase()}${word.slice(1)}: ${picked.length ? rows.filter((r) => picked.includes(String(r.id))).map((r) => r.name).join(rr ? ', ' : ' vs ') : 'emptied'}.`);
        }
        if (a === 'w' && d === '0') { // 4.5: a round-robin block match ended in a draw
            return tournamentAction(interaction, b, async () => {
                const { withTransaction } = require('../db/pool');
                const res = await withTransaction(async (client) => {
                    const { rows } = await client.query(`SELECT tm.* FROM tournament_matches tm JOIN tournaments t ON t.id = tm.tournament_id WHERE tm.id = $1 AND t.id = $2 AND t.guild_id = $3 AND t.status = 'active' FOR UPDATE OF tm`, [c, b, interaction.guildId]);
                    if (!rows[0] || rows[0].round !== 0 || rows[0].winner_id || rows[0].is_draw) throw new UserError('Pick an undecided block match.');
                    return require('../utils/roundRobin').recordBlock(client, rows[0], null);
                });
                await require('../utils/audit').logAudit(interaction.guildId, interaction.user.id, 'tournament_advanced', { id: b, match: c, draw: true });
                return { content: `➖ Draw recorded in Block ${res.block}.${res.blockDone ? ` Block ${res.block} is finished: **${res.blockWinner}** goes to the knockout!` : ''}` };
            });
        }
        if (a === 'w') return tournamentAction(interaction, b, () => capture(interaction, 'tournament', 'advance', { tournament: b, bracket_match: c, winner: d }));
        // ---- 3.20: ✏️ Edit bracket
        if (a === 'e') return bracketEditPanel(interaction, b);
        if (['er', 'er1', 'erp', 'er2', 'es', 'es2', 'eu', 'eu1', 'eux'].includes(a)) {
            requireAdmin(interaction, 'edit brackets');
            const T = require('../utils/tournamentUtils');
            const tour = await T.requireTournament(interaction.guildId, b, { statuses: ['active', 'finished'] });
            const rounds = Math.max(0, ...(await T.bracketRows(tour.id)).map((m) => m.round));
            const where = (tm) => `${T.roundName(tm.round, rounds, T.isTriple(tour))} M${tm.slot}`;
            const backBtn = row(btn(`ui:tn:e:${tour.id}`, '◀ Back'));
            const screen = (content, rows) => show(interaction, { content, embeds: [], files: [], attachments: [], components: withHome([...rows, backBtn]) });
            if (a === 'er' || a === 'es') {
                const spots = await T.openSpots(tour.id);
                if (!spots.length) return bracketEditPanel(interaction, b, '⚠️ Every match that has wrestlers in it is already decided.');
                const opts = spots.slice(0, 25).map((x) => ({ label: clip(x.name, 100), value: x.key, description: clip(where(x.tm), 100) }));
                if (a === 'er') return screen('🔁 **Who comes out?** Pick the spot to fill with someone new.', [select(`ui:tn:er1:${tour.id}`, 'Pick a wrestler in the bracket', opts)]);
                const menu = new StringSelectMenuBuilder().setCustomId(`ui:tn:es2:${tour.id}`).setPlaceholder('Pick the two wrestlers to swap').setMinValues(2).setMaxValues(2).addOptions(opts);
                return screen('↔️ **Pick two wrestlers** in different matches. They trade places.', [new ActionRowBuilder().addComponents(menu)]);
            }
            if (a === 'es2') {
                const [k1, k2] = interaction.values || [];
                return bracketEdit(interaction, b, async () => { const r = await T.swapInBracket(interaction.guildId, tour.id, k1, k2); return `↔️ Swapped **${r.a}** and **${r.b}**.`; });
            }
            if (a === 'er1' || a === 'erp') { // who comes in (pages of 25)
                const key = a === 'er1' ? v : c;
                const page = a === 'erp' ? Math.max(0, Number(d) || 0) : 0;
                const { rows: cands } = await pool.query(
                    `SELECT c.id, c.name FROM characters c JOIN users u ON u.id = c.owner_id
                     WHERE c.guild_id = $1 AND c.division = $2 AND c.status = 'approved' AND NOT u.is_placeholder
                       AND NOT EXISTS (SELECT 1 FROM tournament_entrants te WHERE te.tournament_id = $3 AND te.character_id = c.id)
                     ORDER BY regexp_replace(lower(c.name), '^the +', '')`, [interaction.guildId, tour.division, tour.id]);
                if (!cands.length) return bracketEditPanel(interaction, b, '⚠️ Everyone in that division is already in the tournament.');
                const pages = Math.ceil(cands.length / 25);
                const pg = Math.min(page, pages - 1);
                const out = (await T.openSpots(tour.id)).find((x) => x.key === key);
                const rows = [select(`ui:tn:er2:${tour.id}:${key}`, 'Who comes in?', cands.slice(pg * 25, pg * 25 + 25).map((x) => ({ label: clip(x.name, 100), value: String(x.id) })))];
                if (pages > 1) rows.push(row(btn(`ui:tn:erp:${tour.id}:${key}:${pg - 1}`, '◀ Previous', S, pg === 0), btn(`ui:tn:erp:${tour.id}:${key}:${pg + 1}`, 'Next ▶', S, pg >= pages - 1)));
                return screen(`🔁 **Who replaces ${out ? `${out.name}` : 'them'}${out ? ` (${where(out.tm)})` : ''}?**${pages > 1 ? ` Page ${pg + 1} of ${pages}.` : ''}`, rows);
            }
            if (a === 'er2') return bracketEdit(interaction, b, async () => { const r = await T.replaceInBracket(interaction.guildId, tour.id, c, v); return `🔁 **${r.in}** replaces **${r.out}** (round ${r.round}, match ${r.slot}).`; });
            if (a === 'eu') {
                const done = (await T.bracketRows(tour.id)).filter((m) => m.winner_id).reverse().slice(0, 25);
                if (!done.length) return bracketEditPanel(interaction, b, '⚠️ No results to undo yet.');
                return screen('↩️ **Which result?** The latest ones are at the top. A result can only be changed while the next round\'s match hasn\'t been decided.',
                    [select(`ui:tn:eu1:${tour.id}`, 'Pick a decided match', done.map((m) => ({ label: clip(`${where(m)}: ${m.w_name} advanced`, 100), value: String(m.id), description: clip([m.a_name, m.b_name, m.c_name].filter(Boolean).join(' vs '), 100) })))]);
            }
            if (a === 'eu1') {
                const m = (await T.bracketRows(tour.id)).find((x) => String(x.id) === String(v));
                if (!m || !m.winner_id) return bracketEditPanel(interaction, b, '⚠️ That match isn\'t decided anymore.');
                const others = [['a', m.a_id, m.a_name], ['b', m.b_id, m.b_name], ['c', m.c_id, m.c_name]].filter(([, x]) => x && String(x) !== String(m.winner_id));
                return screen(`**${where(m)}:** ${[m.a_name, m.b_name, m.c_name].filter(Boolean).join(' vs ')}\n**${m.w_name}** advanced.${m.match_id ? `\n_It was logged as match #${m.match_id}. That stays in everyone's records; this only changes the bracket._` : ''}`,
                    [row(btn(`ui:tn:eux:${tour.id}:${m.id}:0`, '↩️ Undo (not decided yet)', D), ...others.map(([, x, n]) => btn(`ui:tn:eux:${tour.id}:${m.id}:${x}`, clip(`🔀 ${n} advances instead`, 80), G)))]);
            }
            if (a === 'eux') {
                return bracketEdit(interaction, b, async () => {
                    const r = await T.redoBracketResult(interaction.guildId, tour.id, c, d && d !== '0' ? d : null);
                    if (!r.placed) return `↩️ Round ${r.round}, match ${r.slot} is back to not decided.`;
                    const { rows: w } = await pool.query(`SELECT name FROM characters WHERE id = $1`, [d]);
                    return `🔀 **${w[0]?.name || 'They'}** advances${r.placed.finished ? ` instead and wins the tournament${r.placed.crowned ? ` (new ${r.placed.crowned} champion)` : ''}` : ` to the ${r.placed.nextRound} instead`}.`;
                });
            }
        }
        if (a === 'rm') {
            requireAdmin(interaction, 'change tournament entrants');
            const { rows } = await pool.query(`SELECT c.id, c.name FROM tournament_entrants te JOIN characters c ON c.id = te.character_id JOIN tournaments t ON t.id = te.tournament_id WHERE t.id = $1 AND t.guild_id = $2 ORDER BY c.name LIMIT 25`, [b, interaction.guildId]);
            if (!rows.length) throw new UserError('Nobody has entered yet.');
            return show(interaction, { content: 'Who comes out of the tournament?', embeds: [], files: [], components: withHome([select(`ui:tn:rs:${b}`, 'Pick a wrestler', rows.map((r) => ({ label: clip(r.name, 100), value: String(r.id) }))), row(btn(`ui:tn:v:${b}`, '◀ Back'))]) });
        }
        if (a === 'rs') return tournamentAction(interaction, b, () => capture(interaction, 'tournament', 'remove', { tournament: b, wrestler: v }));
        if (a === 'sq' || a === 'cq') {
            requireAdmin(interaction, 'run tournaments');
            const start = a === 'sq';
            const triple = start && require('../utils/tournamentUtils').isTriple(await require('../utils/tournamentUtils').requireTournament(interaction.guildId, b));
            return show(interaction, { content: start ? (triple ? 'Start the tournament? The first round uses the matches you picked (🎯); anyone you didn\'t place is drawn at random. Nobody else can join after this.' : 'Start the tournament? The bracket is drawn at random and nobody else can join after this.') : 'Cancel this tournament? This can\'t be undone.', embeds: [], files: [], attachments: [],
                components: [row(btn(`ui:tn:${start ? 'sy' : 'cy'}:${b}`, start ? 'Yes, start it' : 'Yes, cancel it', start ? G : D), btn(`ui:tn:v:${b}`, 'Go back'))] });
        }
        if (a === 'sy') return tournamentAction(interaction, b, () => capture(interaction, 'tournament', 'start', { tournament: b }));
        if (a === 'cy') {
            requireAdmin(interaction, 'run tournaments');
            const r = await asError(() => capture(interaction, 'tournament', 'cancel', { tournament: b }))();
            return tournamentList(interaction, r.content);
        }
        if (a === 'post') {
            requireAdmin(interaction, 'post brackets');
            const p = await capture(interaction, 'tournament', 'bracket', { tournament: b });
            // 3.18.1: under the picture, the matches to play, written like a posted card (players are pinged)
            const TU = require('../utils/tournamentUtils');
            const list = await TU.matchList(await TU.requireTournament(interaction.guildId, b));
            if (list) { p.content = list.content; p.allowedMentions = { users: list.userIds }; }
            const ch = await postPublic(interaction, p); // keeps the staff-only 🏁 button
            return tournamentView(interaction, b, `📣 Posted the bracket in <#${ch}>${list ? ' with the matches to play (players pinged)' : ''}.`);
        }
    }

    if (kind === 'm') {
        if (a === 'r') return ratePanel(interaction, b);
        if (a === 'rv') {
            const n = Number(c);
            if (!(n >= 1 && n <= 5)) throw new UserError('Pick 1 to 5 stars.');
            const avg = await require('../utils/fanRatings').rate(interaction.guildId, b, interaction.user.id, n);
            return ratePanel(interaction, b, `✅ Thanks! You gave it ${'⭐'.repeat(n)}. Fans: ⭐ ${avg.avg} (${avg.votes}).`);
        }
        if (a === 's') return matchStaffPanel(interaction, b, c || (interaction.message?.id && !onPrivateMessage(interaction) ? interaction.message.id : '0'));
        if (a === 'e') {
            requireAdmin(interaction, 'edit matches');
            const { rows } = await pool.query(`SELECT notes, stipulation, score FROM matches WHERE id = $1 AND guild_id = $2`, [b, interaction.guildId]);
            if (!rows[0]) throw new UserError('That match isn\'t on record anymore.');
            return interaction.showModal(modal(`ui:md:me:${b}`, `Edit match #${b}`, [
                { id: 'notes', label: 'Notes (empty = none)', long: true, max: 300, value: rows[0].notes },
                { id: 'stipulation', label: 'Stipulation (empty = none)', max: 60, value: rows[0].stipulation },
                { id: 'score', label: 'Score, e.g. 2-1 (empty = none)', max: 20, value: rows[0].score }]));
        }
        if (a === 'u') {
            requireAdmin(interaction, 'undo matches');
            return show(interaction, { content: `Undo match **#${b}**? It's deleted, and any title or #1 contender change from it is reversed.`, embeds: [], components: [row(btn(`ui:m:uy:${b}:${c}`, 'Yes, undo it', D), btn(`ui:m:s:${b}:${c || '0'}`, 'Keep it'))] });
        }
        if (a === 'uy') {
            requireAdmin(interaction, 'undo matches');
            let notice;
            try { notice = (await capture(interaction, 'match', 'undo', { match_id: b })).content; } catch (e) { if (!(e instanceof UserError)) throw e; return show(interaction, { content: `⚠️ ${e.message}`, embeds: [], components: [] }); }
            if (c && c !== '0') {
                // mark the public result so nobody thinks it still counts
                try {
                    const msg = await interaction.channel.messages.fetch(c);
                    await msg.edit({ content: `${msg.content ? `${msg.content}\n` : ''}↩️ **This match was undone by staff.** It no longer counts.`, components: [], allowedMentions: NOPING });
                } catch (_) { /* gone or not mine */ }
            }
            return show(interaction, { content: notice || `↩️ Match #${b} was undone.`, embeds: [], components: [] });
        }
    }

    if (kind === 'k') {
        if (a === 'h') return contractHome(interaction, 'h');
        if (a === 't') return contractHome(interaction, b);
        if (a === 'pick') return contractView(interaction, v);
        if (a === 'v') return contractView(interaction, b);
        if (a === 'rq') return interaction.showModal(contractModal(`ui:md:kr:${b}`, 'Ask for a new deal'));
        if (a === 'of') { requireAdmin(interaction, 'offer contracts'); return interaction.showModal(contractModal(`ui:md:ko:${b}`, 'Offer a contract')); }
        if (a === 'rl') {
            requireAdmin(interaction, 'release contracts');
            return show(interaction, { content: 'Release this wrestler from their contract now? Their earnings so far are kept.', embeds: [], files: [], attachments: [], components: [row(btn(`ui:k:rly:${b}`, 'Yes, release', D), btn(`ui:k:v:${b}`, 'Cancel'))] });
        }
        if (a === 'rly') {
            requireAdmin(interaction, 'release contracts');
            const r = await asError(() => capture(interaction, 'contract', 'release', { character: b }))();
            return contractView(interaction, b, r.content);
        }
    }

    if (kind === 'mw') return editModal(interaction, a, b);

    if (kind === 'fd') {
        if (a === 'l') return feudList(interaction);
        if (a === 'o') return feudView(interaction, v);
        if (a === 'v') return feudView(interaction, b);
        requireAdmin(interaction, 'change feuds');
        if (a === 'lg') return interaction.showModal(modal(`ui:md:fdl:${b}`, 'Add a storyline moment', [{ id: 'text', label: 'What happened?', long: true, required: true, max: 300, placeholder: 'Promo, attack, challenge…' }]));
        if (a === 'ht') return interaction.showModal(modal(`ui:md:fdh:${b}`, 'Set the heat', [{ id: 'boost', label: 'Extra heat from -40 (colder) to 40 (hotter)', required: true, max: 3, placeholder: '10' }]));
        if (a === 'end') return interaction.showModal(modal(`ui:md:fde:${b}`, 'End the feud', [{ id: 'text', label: 'How did it end? (optional)', long: true, max: 300 }]));
    }

    if (kind === 'ch') {
        if (a === 'h') return channelsPanel(interaction);
        if (a === 'k') return channelPick(interaction, v || b);
        if (a === 's') return setChannel(interaction, b, v);
        if (a === 'off') return setChannel(interaction, b, null);
    }

    if (kind === 'hi') {
        if (a === 'h') return hofPanel(interaction);
        if (a === 'i') return injuryPanel(interaction);
        if (a === 'hv') {
            return open(interaction, async () => ({ ...await capture(interaction, 'directory', 'hof-view', { character: v }), components: withHome([row(btn('ui:hi:h', '◀ Hall of Fame'))]) }));
        }
        if (a === 'hx') {
            requireAdmin(interaction, 'change the Hall of Fame');
            const r = await asError(() => capture(interaction, 'directory', 'hof-remove', { character: v }))();
            return hofPanel(interaction, r.content);
        }
        if (a === 'ic') {
            requireAdmin(interaction, 'clear injuries');
            const r = await asError(() => capture(interaction, 'directory', 'injury-clear', { character: v }))();
            return injuryPanel(interaction, r.content);
        }
    }

    if (kind === 'uf') {
        const brand = CARD_PICK[b] ? b : 'all';
        if (a === 'h') return unfinishedPanel(interaction, null, brand);
        if (a === 'p') {
            requireAdmin(interaction, 'ping players');
            const U = require('../utils/unfinished');
            const list = (await unfinishedList(interaction.guildId, brand)).filter((m) => m.players.length);
            if (!list.length) return unfinishedPanel(interaction, 'Nothing to ping: every unfinished match is with unclaimed wrestlers only, or there are none.', brand);
            try { await U.pingNow(interaction.channel, list); } catch (_) { return unfinishedPanel(interaction, '⚠️ I couldn\'t post in this channel. Check I\'m allowed to send messages here.', brand); }
            return unfinishedPanel(interaction, `📣 Pinged the players of ${list.length} ${brand === 'all' ? '' : `${CARD_PICK[brand]} `}match${list.length === 1 ? '' : 'es'} in <#${interaction.channel.id}>.`, brand);
        }
    }

    if (kind === 'ws') {
        requireAdmin(interaction, 'manage wrestlers');
        if (a === 'v') return wrestlerStaffPanel(interaction, b);
        if (a === 'pop' && !interaction.isModalSubmit?.()) { // 4.5: hidden popularity (staff only)
            const { rows } = await pool.query(`SELECT name, popularity FROM characters WHERE id = $1 AND guild_id = $2`, [b, interaction.guildId]);
            if (!rows[0]) throw new UserError('That wrestler doesn\'t exist anymore.');
            return interaction.showModal(modal(`ui:ws:pop:${b}`, `⭐ ${rows[0].name}: popularity`, [{ id: 'pop', label: 'Popularity 1-100 (empty = not set)', max: 3, value: rows[0].popularity, placeholder: '80+ main-eventer, 60 upper mid, 40 midcard' }]));
        }
        if (a === 'pop') {
            const raw = field(interaction, 'pop');
            const n = raw === '' ? null : Number(raw);
            if (n !== null && !(Number.isInteger(n) && n >= 1 && n <= 100)) return wrestlerStaffPanel(interaction, b, '⚠️ Popularity must be a whole number from 1 to 100 (or empty). Nothing was changed.');
            await pool.query(`UPDATE characters SET popularity = $2 WHERE id = $1 AND guild_id = $3`, [b, n, interaction.guildId]);
            await require('../utils/audit').logAudit(interaction.guildId, interaction.user.id, 'popularity_set', { id: b, popularity: n });
            return wrestlerStaffPanel(interaction, b, n ? `✅ Popularity: ${n} (${require('../utils/momentum').starLabel(n)}). Only staff see it; the AI writing and booking hints use it.` : '✅ Popularity cleared.');
        }
        if (a === 'back') return open(interaction, async () => { const p = await require('./menus').whoisPayload(interaction, { characterId: b }); return { ...p, components: withHome(p.components || []) }; });
        if (a === 'ret') return wrestlerStaffRun(interaction, b, 'retire');
        if (a === 'res') return wrestlerStaffRun(interaction, b, 'restore');
        if (a === 'unc') return wrestlerStaffRun(interaction, b, 'unclaim');
        if (a === 'dv') return wrestlerStaffRun(interaction, b, 'swap-division', { division: c });
        if (a === 'to') {
            const uid = v;
            const u = interaction.users?.get?.(uid) || { id: uid, bot: false };
            if (u.bot) return wrestlerStaffPanel(interaction, b, '⚠️ Bots can\'t own characters.');
            // 3.15: a Men's superstar → ask which slot
            const c = await require('../utils/characterUtils').getCharacterById(b);
            if (c && ['mens', 'luchaderpy'].includes(c.division) && String(c.guild_id) === String(interaction.guildId)) {
                const menId = c.division === 'luchaderpy' ? c.base_character_id : c.id;
                return show(interaction, { content: `Give **${c.name}** to <@${uid}> as their…`, embeds: [], allowedMentions: { parse: [] },
                    components: [row(btn(`ui:ws:sl:${menId}:${uid}:n`, '🟢 Normal Men\'s slot', P), btn(`ui:ws:sl:${menId}:${uid}:l`, '🟣 LuchaDerpy slot', P), btn(`ui:ws:v:${b}`, 'Cancel'))] });
            }
            return wrestlerStaffRun(interaction, b, 'transfer', { new_owner: u });
        }
        if (a === 'sl') return wrestlerStaffRun(interaction, b, 'transfer', { new_owner: { id: c, bot: false }, slot: d === 'l' ? 'luchaderpy' : 'normal' });
        if (a === 'delq') {
            return show(interaction, { content: 'Delete this wrestler **for good**? This only works if they have no matches, titles or teams; otherwise retire them instead.', embeds: [],
                components: [row(btn(`ui:ws:dely:${b}`, 'Yes, delete', D), btn(`ui:ws:v:${b}`, 'Cancel'))] });
        }
        if (a === 'dely') {
            try { const p = await capture(interaction, 'character', 'remove', { character: b }); return show(interaction, { content: p.content || '🗑 Deleted.', embeds: [], components: [homeRow()] }); } catch (e) { if (!(e instanceof UserError)) throw e; return wrestlerStaffPanel(interaction, b, `⚠️ ${e.message}`); }
        }
    }

    if (kind === 'vx') {
        // staff buttons on an award vote post (3.5)
        requireAdmin(interaction, 'run award votes');
        const legacyCmd = require('../utils/panelKit').command(interaction, 'legacy');
        const { privately } = require('../utils/panelKit');
        if (a === 's') return legacyCmd.execute(privately(interaction, 'vote-start', { vote: b }));
        if (a === 'c') {
            return show(interaction, { content: 'Close this vote now? The winner is announced and gets it on their Legacy. Only you will see the totals.', embeds: [],
                components: [row(btn(`ui:vx:cy:${b}`, 'Yes, close it', D), btn(`ui:vx:x:${b}`, 'Not yet'))] });
        }
        if (a === 'cy') return legacyCmd.execute(privately(interaction, 'vote-close', { vote: b }));
        if (a === 'x') return show(interaction, { content: 'OK, the vote stays open.', embeds: [], components: [] });
    }

    if (kind === 'md') return onModal(interaction, a, b, c);
    throw new UserError('That button is from an older version of the bot. Run `/fnlw` again.');
}

// ================================================================== pop-up forms sent back

async function onModal(interaction, what, a, b) {
    const run = async (fn) => { try { return (await fn()).content || '✅ Done.'; } catch (e) { if (!(e instanceof UserError)) throw e; return `⚠️ ${e.message}`; } };

    if (what === 'ce' || what === 'cs' || what === 'cp') {
        const c = await requireEditable(interaction, a);
        let values;
        if (what === 'ce') {
            values = changedValues(interaction, c, [['name', 'name'], ['alignment', 'alignment'], ['bio', 'bio'], ['finisher', 'finisher'], ['entrance_theme', 'entrance_theme']]);
            if (values.name === '-') delete values.name;
            if (values.alignment !== undefined) {
                const al = values.alignment.toLowerCase();
                if (al === '-') delete values.alignment;
                else if (!['face', 'heel', 'neutral'].includes(al)) return afterEdit(interaction, c.id, '⚠️ Alignment must be face, heel or neutral. Nothing was changed.');
                else values.alignment = al;
            }
        } else if (what === 'cs') {
            values = changedValues(interaction, c, [['signatures', 'signatures'], ['catchphrase', 'catchphrase'], ['story', 'lore']]);
            // 4.5: hometown and height & weight are saved here (the /character command doesn't have them)
            const sheet = changedValues(interaction, c, [['billed_from', 'billed_from'], ['height_weight', 'height_weight']]);
            if (Object.keys(sheet).length) {
                for (const [k, x] of Object.entries(sheet)) await pool.query(`UPDATE characters SET ${k === 'billed_from' ? 'billed_from' : 'height_weight'} = $2 WHERE id = $1`, [c.id, x === '-' ? null : x]);
                if (!Object.keys(values).length) return afterEdit(interaction, c.id, '✅ Saved.');
            }
        } else {
            let f = null;
            try { const files = interaction.fields.getUploadedFiles('pic'); f = files && [...files.values()][0]; } catch (_) { f = null; }
            if (f) return afterEdit(interaction, c.id, await run(() => capture(interaction, 'character', 'picture', { character: c.id, picture: f })));
            values = field(interaction, 'image_url') ? { image_url: field(interaction, 'image_url') } : {};
        }
        if (!Object.keys(values).length) return afterEdit(interaction, c.id, 'Nothing changed.');
        const notice = await run(() => capture(interaction, 'character', what === 'cs' ? 'story' : 'edit', { character: c.id, ...values }));
        return afterEdit(interaction, c.id, notice);
    }

    if (what === 'me') {
        requireAdmin(interaction, 'edit matches');
        const { rows } = await pool.query(`SELECT notes, stipulation, score FROM matches WHERE id = $1 AND guild_id = $2`, [a, interaction.guildId]);
        if (!rows[0]) throw new UserError('That match isn\'t on record anymore.');
        const vals = changedValues(interaction, rows[0], [['notes', 'notes'], ['stipulation', 'stipulation'], ['score', 'score']]);
        // /match edit clears notes with "-"; stipulation and score are cleared with an empty value
        if (vals.stipulation === '-') vals.stipulation = '';
        if (vals.score === '-') vals.score = '';
        if (!Object.keys(vals).length) return matchStaffPanel(interaction, a, '0', 'Nothing changed.');
        const notice = await run(() => capture(interaction, 'match', 'edit', { match_id: a, ...vals }));
        return matchStaffPanel(interaction, a, '0', notice);
    }

    if (what === 'kr' || what === 'ko') {
        let notice;
        try {
            const vals = contractValues(interaction);
            const p = await capture(interaction, 'contract', what === 'ko' ? 'offer' : 'request', { character: a, ...vals });
            const ch = await postPublic(interaction, p);
            notice = what === 'ko' ? `📨 Offer posted in <#${ch}>. Their player accepts it there.` : `🙋 Your request is posted in <#${ch}> for staff to approve.`;
        } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; }
        return contractView(interaction, a, notice);
    }

    if (what === 'lga') {
        requireAdmin(interaction, 'give accolades');
        const L = require('../utils/legacy');
        let kind = b, awardName = null;
        if (/^a\d+$/.test(b)) { kind = 'award'; awardName = (await L.awardNames(interaction.guildId))[Number(b.slice(1))]; if (!awardName) return legacyPanel(interaction, 'all', 'all', '⚠️ That award name was changed. Try again.'); }
        const year = Number(field(interaction, 'year'));
        if (!Number.isInteger(year) || year < 2000 || year > 2100) return legacyPanel(interaction, 'all', 'all', '⚠️ The year must look like 2025. Nothing was given.');
        const announce = !/^n/i.test(field(interaction, 'announce'));
        const notice = await run(() => capture(interaction, 'legacy', 'award', { accolade: kind, character: a, year, award_name: awardName, notes: field(interaction, 'notes') || null, announce }));
        return legacyPanel(interaction, 'all', 'all', notice);
    }

    if (what === 'trn') return groupAction(interaction, 't', a, () => capture(interaction, 'tagteam', 'rename', { team: a, name: field(interaction, 'name') }));
    if (what === 'tnew') return newGroup(interaction, a);
    if (what === 'tsl') {
        requireAdmin(interaction, 'change teams and factions');
        const story = field(interaction, 'storyline');
        await pool.query(`UPDATE ${GROUP[a].table} SET storyline = $3 WHERE id = $1 AND guild_id = $2`, [b, interaction.guildId, story || null]);
        return groupView(interaction, a, b, story ? '📖 Storyline saved.' : '📖 Storyline removed.');
    }

    if (what === 'fds') {
        requireAdmin(interaction, 'start feuds');
        const notice = await run(() => capture(interaction, 'feud', 'start', { wrestler1: a, wrestler2: b, name: field(interaction, 'name') || null, story: field(interaction, 'story') || null }));
        return feudList(interaction, notice);
    }
    if (what === 'fdl' || what === 'fdh' || what === 'fde') {
        requireAdmin(interaction, 'change feuds');
        let notice;
        if (what === 'fdh') {
            const boost = Number(field(interaction, 'boost'));
            if (!Number.isInteger(boost) || boost < -40 || boost > 40) return feudView(interaction, a, '⚠️ Heat must be a whole number from -40 to 40.');
            notice = await run(() => capture(interaction, 'feud', 'heat', { feud: a, boost }));
        } else {
            notice = await run(() => capture(interaction, 'feud', what === 'fdl' ? 'log' : 'end', { feud: a, text: field(interaction, 'text') || null }));
        }
        return feudView(interaction, a, notice);
    }

    if (what === 'hof') {
        requireAdmin(interaction, 'induct legends');
        let notice;
        try {
            const p = await capture(interaction, 'directory', 'hof-induct', { character: a, blurb: field(interaction, 'blurb') || null });
            const ch = await postPublic(interaction, p);
            notice = `🏛️ Inducted! The announcement is posted in <#${ch}>.`;
        } catch (e) { if (!(e instanceof UserError)) throw e; notice = `⚠️ ${e.message}`; }
        return hofPanel(interaction, notice);
    }
    if (what === 'inj') {
        requireAdmin(interaction, 'mark injuries');
        const days = Number(field(interaction, 'days'));
        if (!Number.isInteger(days) || days < 1 || days > 365) return injuryPanel(interaction, '⚠️ Days must be a whole number from 1 to 365.');
        const notice = await run(() => capture(interaction, 'directory', 'injury-add', { character: a, days, reason: field(interaction, 'reason') || null }));
        return injuryPanel(interaction, notice);
    }
    throw new UserError('That form is from an older version of the bot. Run `/fnlw` again.');
}

module.exports = { wrestlerStaffPanel, SECTIONS, KINDS, handle, openSection, statsPanel, standingsPanel, pickerPayload, unfinishedPanel, legacyPanel, votesPanel, groupList, groupView, tournamentList, tournamentView, feudList, feudView, contractHome, contractView, hofPanel, injuryPanel };
