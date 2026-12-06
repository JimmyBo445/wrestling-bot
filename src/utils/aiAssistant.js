// 4.0: /staffjimmy, the staff AI assistant.
// It looks things up with read-only tools, and it can PROPOSE actions. A proposed action is saved in ai_actions and
// shown with a ✅ Do it button; nothing changes until a staff member presses it.

const { pool } = require('../db/pool');
const { UserError } = require('./errors');
const ai = require('./ai');
const D = require('./leagueDigest');
const { systemFor } = require('./aiVoices');
const { MATCH_CONFIG, CARD_BRANDS, FINISH_LABEL } = require('./constants');
const { DIVISION_LABELS } = require('./discordHelpers');

const MAX_STEPS = 14; // 4.2: more room to look around (command list, options, channels, data)
const MAX_ACTIONS = 5; // one ✅ row each (Discord allows 5 rows)
const HISTORY_MS = 30 * 60 * 1000;
const history = new Map(); // `${guild}:${channel}` → { at, messages }

const divName = (d) => DIVISION_LABELS[d] || d;
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// ----------------------------------------------------------------------------- lookups

async function charByName(guildId, name) {
    return require('./aiStudio').findByName(guildId, name);
}

async function titleByName(guildId, name) {
    const n = String(name || '').trim();
    const { rows } = await pool.query(
        `SELECT * FROM titles WHERE guild_id = $1 AND (lower(name) = lower($2) OR name ILIKE '%' || $2 || '%') ORDER BY (lower(name) = lower($2)) DESC, length(name) LIMIT 5`, [guildId, n]);
    if (!rows.length) throw new UserError(`No title matches "${n}".`);
    if (rows.length > 1 && rows[0].name.toLowerCase() !== n.toLowerCase()) throw new UserError(`"${n}" matches several titles: ${rows.map((r) => r.name).join(', ')}. Use the full name.`);
    return rows[0];
}

async function teamByName(guildId, name) {
    const { rows } = await pool.query(`SELECT * FROM teams WHERE guild_id = $1 AND status = 'active' AND name ILIKE '%' || $2 || '%' ORDER BY length(name) LIMIT 2`, [guildId, String(name || '').trim()]);
    if (!rows.length) throw new UserError(`No active tag team matches "${name}".`);
    return rows[0];
}

const READ_TOOLS = [
    // 4.11: Lil Jimmy's lists (staff only: /staffjimmy). Changing them is small and easy to undo, so it happens right away.
    { name: 'jimmy_lists', description: 'Lil Jimmy\'s personality lists, used when members ping him: GOATs (all-time favorites, can be legends not on the roster), fav (staff-picked current favorites), doghouse (light kayfabe ribbing). action "show" lists them all (plus his favorites from stats this week); "add"/"remove" change one list right away (no confirm needed).', input_schema: { type: 'object', properties: { action: { type: 'string', enum: ['show', 'add', 'remove'] }, list: { type: 'string', enum: ['goat', 'fav', 'doghouse'] }, name: { type: 'string' }, note: { type: 'string', description: 'optional reason, e.g. "for that promo"' } }, required: ['action'] } },
    { name: 'find_wrestlers', description: 'List wrestlers (characters) with division, player, record and status. Filter by part of a name and/or division.', input_schema: { type: 'object', properties: { query: { type: 'string', description: 'part of a name' }, division: { type: 'string', enum: Object.keys(DIVISION_LABELS) }, include_retired: { type: 'boolean' } } } },
    { name: 'wrestler_details', description: 'Everything about one wrestler: record, recent matches, titles, streak, teams, feuds, recent social posts and interviews.', input_schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
    { name: 'head_to_head', description: 'Every match between two wrestlers and who won.', input_schema: { type: 'object', properties: { wrestler1: { type: 'string' }, wrestler2: { type: 'string' } }, required: ['wrestler1', 'wrestler2'] } },
    { name: 'titles_overview', description: 'Every title: champion, days held, defenses, last title match, #1 contender.', input_schema: { type: 'object', properties: {} } },
    { name: 'recent_results', description: 'Match results from the last N days (newest last), optionally for one division.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 60 }, division: { type: 'string', enum: Object.keys(DIVISION_LABELS) } }, required: ['days'] } },
    { name: 'current_cards', description: 'What is booked on the RAW, SmackDown and LuchaDerpy cards right now.', input_schema: { type: 'object', properties: {} } },
    { name: 'storylines', description: 'The hottest rivalries (callouts, comebacks, contract signings, rematches, feuds) and the recent social media / interview talk.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 60 } } } },
    { name: 'inactive_wrestlers', description: 'Approved wrestlers who have not had a match in N days.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 120 } }, required: ['days'] } },
    // 4.2: anything the bot can do
    { name: 'list_commands', description: 'Every bot command and subcommand with what it does. Use it to find how to do something there is no specific tool for.', input_schema: { type: 'object', properties: {} } },
    { name: 'command_options', description: 'The options of one command (all its subcommands): names, which are required, allowed values.', input_schema: { type: 'object', properties: { command: { type: 'string', description: 'e.g. team' } }, required: ['command'] } },
    { name: 'database_tables', description: 'The league database tables and columns, for query_database.', input_schema: { type: 'object', properties: {} } },
    { name: 'query_database', description: 'Run ONE read-only SQL SELECT on the league database (PostgreSQL) for anything the other lookups do not cover. Always filter by guild_id. At most 80 rows are returned.', input_schema: { type: 'object', properties: { sql: { type: 'string' } }, required: ['sql'] } },
    { name: 'list_channels', description: 'The server\'s text channels (that the asking staff member can see).', input_schema: { type: 'object', properties: {} } },
    { name: 'browse_screens', description: `See the bot's buttons and screens, the way staff use them, WITHOUT changing anything (preview mode: any press that would change something stops before it happens). Give a path of presses from a start screen: ${Object.entries(require('./aiScreens').STARTS).map(([k, v]) => `${k} = ${v}`).join(', ')}. Each later step must use an id from the CONTROLS of the screen before it. Use it for anything that has no command (many staff tools are buttons only: team management, character edits, settings, approvals...).`, input_schema: { type: 'object', properties: { steps: { type: 'array', minItems: 1, maxItems: 15, items: { type: 'object', properties: { press: { type: 'string', description: 'a button id' }, choose: { type: 'string', description: 'a menu id' }, values: { type: 'array', items: { type: 'string' } }, submit: { type: 'string', description: 'a form id' }, fields: { type: 'object', additionalProperties: true } } } } }, required: ['steps'] } },
    { name: 'read_channel', description: 'Read the latest messages in a channel (oldest first), with message ids and who wrote them. E.g. to see team names people posted.', input_schema: { type: 'object', properties: { channel: { type: 'string', description: '#name, name, or id' }, limit: { type: 'integer', minimum: 1, maximum: 100 } }, required: ['channel'] } }
];

const ACTION_TOOLS = [
    { name: 'propose_add_match', description: 'Propose adding a match to a show card. Staff confirm before it happens.', input_schema: { type: 'object', properties: {
        brand: { type: 'string', enum: Object.keys(CARD_BRANDS) }, match_type: { type: 'string', enum: Object.keys(MATCH_CONFIG) },
        wrestlers: { type: 'array', items: { type: 'string' }, description: 'names in slot order (tag: team 1 then team 2)' },
        title: { type: 'string', description: 'title name for a title match' }, contender_for: { type: 'string', description: 'title name for a #1 contender match' },
        stipulation: { type: 'string' }, book_twice: { type: 'boolean', description: 'allow someone already on that card' } }, required: ['brand', 'match_type', 'wrestlers'] } },
    { name: 'propose_remove_match', description: 'Propose removing a match from a card by its number in a division.', input_schema: { type: 'object', properties: { brand: { type: 'string', enum: Object.keys(CARD_BRANDS) }, division: { type: 'string', enum: Object.keys(DIVISION_LABELS) }, number: { type: 'integer', minimum: 1 } }, required: ['brand', 'division', 'number'] } },
    { name: 'propose_interview', description: 'Propose sending Jimmy Jefferson to interview a wrestler (their player answers in the promo channel).', input_schema: { type: 'object', properties: { wrestler: { type: 'string' }, topic: { type: 'string' } }, required: ['wrestler'] } },
    { name: 'propose_contract_signing', description: 'Propose a contract signing between two wrestlers.', input_schema: { type: 'object', properties: { wrestler1: { type: 'string' }, wrestler2: { type: 'string' }, stakes: { type: 'string' } }, required: ['wrestler1', 'wrestler2'] } },
    { name: 'propose_post', description: 'Propose posting an announcement as Lil Jimmy (the GM) or as Breaking News. Describe what to say; it is written in that voice.', input_schema: { type: 'object', properties: { voice: { type: 'string', enum: ['lil_jimmy', 'breaking_news'] }, what: { type: 'string' } }, required: ['voice', 'what'] } },
    { name: 'propose_rumor', description: 'Propose planting a rumor for the next Dirtsheets.', input_schema: { type: 'object', properties: { rumor: { type: 'string' }, name_names: { type: 'boolean' } }, required: ['rumor'] } },
    { name: 'propose_contender', description: 'Propose naming the #1 contender for a title (a wrestler, or a tag team for tag titles).', input_schema: { type: 'object', properties: { title: { type: 'string' }, wrestler_or_team: { type: 'string' } }, required: ['title', 'wrestler_or_team'] } },
    // 4.2
    { name: 'propose_commands', description: 'Propose running bot commands, exactly as staff would type them, for ANYTHING the other propose tools do not cover (teams, titles, wrestlers, results, cards, settings, tournaments, ...). Up to 20 steps behind ONE ✅ (e.g. creating several teams). Each step is checked now; fix any error you get back. Options use their exact names from command_options; for wrestlers, teams, titles etc. give the name.', input_schema: { type: 'object', properties: {
        summary: { type: 'string', description: 'short label for the ✅ button, e.g. "Create 6 tag teams from #tag-team-signups"' },
        steps: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { command: { type: 'string' }, group: { type: 'string', description: 'subcommand group, if the command has one' }, subcommand: { type: 'string' }, options: { type: 'object', additionalProperties: true } }, required: ['command'] } } }, required: ['summary', 'steps'] } },
    { name: 'propose_clicks', description: 'Propose doing something through the bot\'s buttons: the full path of presses (from browse_screens) including the press that makes the change and any confirm button/form after it. Pressing ✅ replays it for real as that staff member.', input_schema: { type: 'object', properties: { summary: { type: 'string', description: 'short label for the ✅ button' }, steps: { type: 'array', minItems: 1, maxItems: 15, items: { type: 'object', properties: { press: { type: 'string', description: 'a button id' }, choose: { type: 'string', description: 'a menu id' }, values: { type: 'array', items: { type: 'string' } }, submit: { type: 'string', description: 'a form id' }, fields: { type: 'object', additionalProperties: true } } } } }, required: ['summary', 'steps'] } },
    { name: 'propose_send_message', description: 'Propose posting a plain message as the bot in a channel (your exact text, no voice).', input_schema: { type: 'object', properties: { channel: { type: 'string' }, text: { type: 'string' } }, required: ['channel', 'text'] } },
    { name: 'propose_edit_message', description: 'Propose editing one of the bot\'s own messages (id from read_channel).', input_schema: { type: 'object', properties: { channel: { type: 'string' }, message_id: { type: 'string' }, text: { type: 'string' } }, required: ['channel', 'message_id', 'text'] } },
    { name: 'propose_delete_messages', description: 'Propose deleting messages in a channel (ids from read_channel, up to 50).', input_schema: { type: 'object', properties: { channel: { type: 'string' }, message_ids: { type: 'array', items: { type: 'string' } } }, required: ['channel', 'message_ids'] } }
];

async function readTool(guildId, name, a, ctx = {}) {
    const C = require('./aiCommands');
    const client = ai.getClient();
    if (name === 'jimmy_lists') { // 4.11
        const J = require('./jimmyPersona');
        if (!a.action || a.action === 'show') return J.listsText(guildId);
        const out = await J.manage(guildId, ctx.userId, a);
        await require('./audit').logAudit(guildId, ctx.userId, 'jimmy_lists', { action: a.action, list: a.list, name: a.name }).catch(() => {});
        return `${out}\n\nNow:\n${await J.listsText(guildId)}`;
    }
    if (name === 'list_commands') return C.listCommands(client);
    if (name === 'command_options') return C.commandOptions(client, a.command);
    if (name === 'database_tables') return C.tables(client, guildId, ctx.userId);
    if (name === 'query_database') return C.query(client, guildId, ctx.userId, a.sql);
    if (name === 'list_channels') return C.listChannels(client, guildId, ctx.userId);
    if (name === 'read_channel') return C.readChannel(client, guildId, ctx.userId, a.channel, a.limit);
    if (name === 'browse_screens') return require('./aiScreens').browse(client, guildId, ctx.userId, ctx.channelId, a.steps);
    if (name === 'find_wrestlers') {
        const { rows } = await pool.query(
            `SELECT c.name, c.division, c.status, u.discord_id,
                    (SELECT COUNT(*) FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = c.id AND m.result_type = 'decisive' AND mp.is_winner)::int AS w,
                    (SELECT COUNT(*) FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = c.id AND m.result_type = 'decisive' AND mp.is_winner = false)::int AS l,
                    u.is_placeholder
             FROM characters c JOIN users u ON u.id = c.owner_id
             WHERE c.guild_id = $1 AND ($2::text IS NULL OR c.name ILIKE '%' || $2 || '%') AND ($3::text IS NULL OR c.division = $3)
               AND c.status IN ('approved'${a.include_retired ? ", 'retired'" : ''})
             ORDER BY c.division, c.name LIMIT 40`, [guildId, a.query || null, a.division || null]);
        return rows.length ? rows.map((r) => `${r.name} · ${divName(r.division)} · ${r.is_placeholder ? 'unclaimed' : `player <@${r.discord_id}>`} · ${r.w}-${r.l}${r.status !== 'approved' ? ` · ${r.status}` : ''}`).join('\n') : 'No wrestlers match.';
    }
    if (name === 'wrestler_details') {
        const c = await charByName(guildId, a.name);
        const st = require('./aiStudio');
        const [full] = await st.chars(guildId, [c.id]);
        const recent = await st.recentFor(guildId, c.id, 8);
        const { rows: belts } = await pool.query(`SELECT t.name FROM title_reigns tr JOIN titles t ON t.id = tr.title_id WHERE tr.character_id = $1 AND tr.lost_date IS NULL`, [c.id]);
        const { rows: teams } = await pool.query(`SELECT tm.name FROM team_members m JOIN teams tm ON tm.id = m.team_id WHERE m.character_id = $1 AND m.left_at IS NULL AND tm.status = 'active'`, [c.id]);
        const streak = (await D.streakLines(guildId)).find((s) => s.startsWith(`${full.name}:`));
        const drama = (await D.dramaLines(guildId, new Date(Date.now() - 30 * D.DAY), new Date(), 40)).filter((l) => l.includes(full.name)).slice(-6);
        return [
            `${full.name} · ${divName(full.division)} · ${full.status}${full.alignment ? ` · ${full.alignment}` : ''} · record ${await st.record(c.id)}`,
            full.finisher ? `Finisher: ${full.finisher}` : '', full.bio ? `Bio: ${clip(full.bio, 300)}` : '',
            belts.length ? `Champion: ${belts.map((b) => b.name).join(', ')}` : '', teams.length ? `Teams: ${teams.map((t) => t.name).join(', ')}` : '',
            streak ? `Streak: ${streak.split(': ')[1]}` : '',
            `Recent matches:\n${recent.join('\n') || 'none'}`,
            drama.length ? `Recent talk:\n${drama.join('\n')}` : ''
        ].filter(Boolean).join('\n');
    }
    if (name === 'head_to_head') {
        const x = await charByName(guildId, a.wrestler1);
        const y = await charByName(guildId, a.wrestler2);
        const { rows } = await pool.query(
            `SELECT DISTINCT m.id FROM match_participants a JOIN match_participants b ON b.match_id = a.match_id JOIN matches m ON m.id = a.match_id
             WHERE a.character_id = $1 AND b.character_id = $2 ORDER BY m.id`, [x.id, y.id]);
        if (!rows.length) return `${x.name} and ${y.name} have never been in a match together.`;
        const lines = await D.matchLines(guildId, { ids: rows.map((r) => r.id), limit: 50 });
        return `${x.name} vs ${y.name}, ${rows.length} match(es):\n${lines.join('\n')}`;
    }
    if (name === 'titles_overview') {
        const { rows } = await pool.query(
            `SELECT t.name, t.division, t.is_tag_title, COALESCE(tm.name, c.name) AS holder, tr.won_date, tr.defenses,
                    (SELECT MAX(m.created_at) FROM matches m WHERE m.title_id = t.id) AS last_match,
                    (SELECT COALESCE(t2.name, c2.name) FROM contenders co LEFT JOIN characters c2 ON c2.id = co.character_id LEFT JOIN teams t2 ON t2.id = co.team_id WHERE co.title_id = t.id AND co.status = 'active' LIMIT 1) AS contender
             FROM titles t LEFT JOIN title_reigns tr ON tr.title_id = t.id AND tr.lost_date IS NULL
             LEFT JOIN characters c ON c.id = tr.character_id LEFT JOIN teams tm ON tm.id = tr.team_id
             WHERE t.guild_id = $1 ORDER BY t.division, t.name`, [guildId]);
        const days = (d) => (d ? Math.floor((Date.now() - new Date(d)) / D.DAY) : null);
        return rows.map((r) => `${r.name} (${divName(r.division)}${r.is_tag_title ? ', tag' : ''}): ${r.holder ? `${r.holder}, ${days(r.won_date)} days, ${r.defenses} defenses, last title match ${r.last_match ? `${days(r.last_match)} days ago` : 'never'}` : 'VACANT'}; #1 contender: ${r.contender || 'none'}`).join('\n');
    }
    if (name === 'recent_results') {
        const days = Math.min(60, Math.max(1, Number(a.days) || 7));
        let lines = await D.matchLines(guildId, { start: new Date(Date.now() - days * D.DAY), end: new Date(), limit: 80 });
        if (a.division) lines = lines.filter((l) => l.includes(`· ${divName(a.division)} ·`));
        return lines.length ? lines.join('\n') : `No matches in the last ${days} days${a.division ? ` in ${divName(a.division)}` : ''}.`;
    }
    if (name === 'current_cards') {
        const svc = require('./cardService');
        const out = [];
        for (const brand of Object.keys(CARD_BRANDS)) {
            for (const d of (await svc.brandDrafts(guildId, brand)).filter((x) => x.n > 0)) {
                out.push(`${svc.cardLabel(d)}:\n${(await svc.describeCard(d)).replace(/<@!?\d+>/g, '').trim()}`);
            }
        }
        return out.length ? out.join('\n\n') : 'Nothing is booked on any card right now.';
    }
    if (name === 'storylines') {
        const days = Math.min(60, Math.max(1, Number(a.days) || 14));
        const pairs = await D.hotPairs(guildId, days, 10);
        const drama = await D.dramaLines(guildId, new Date(Date.now() - days * D.DAY), new Date(), 25);
        return [
            pairs.length ? `Hottest rivalries:\n${pairs.map((p) => `${p.aName} vs ${p.bName} (heat ${p.score}: ${p.callouts} callouts, ${p.matches} matches, ${p.signings} signings${p.feud ? ', active feud' : ''})`).join('\n')}` : 'No hot rivalries yet.',
            drama.length ? `Recent talk:\n${drama.join('\n')}` : ''
        ].filter(Boolean).join('\n\n');
    }
    if (name === 'inactive_wrestlers') {
        const days = Math.max(1, Number(a.days) || 14);
        const { rows } = await pool.query(
            `SELECT c.name, c.division, (SELECT MAX(m.created_at) FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = c.id) AS last
             FROM characters c JOIN users u ON u.id = c.owner_id AND NOT u.is_placeholder
             WHERE c.guild_id = $1 AND c.status = 'approved'`, [guildId]);
        const cut = Date.now() - days * D.DAY;
        const idle = rows.filter((r) => !r.last || new Date(r.last).getTime() < cut);
        return idle.length ? idle.map((r) => `${r.name} (${divName(r.division)}): ${r.last ? `last match ${Math.floor((Date.now() - new Date(r.last)) / D.DAY)} days ago` : 'no matches yet'}`).join('\n') : `Everyone has wrestled in the last ${days} days.`;
    }
    throw new UserError(`Unknown tool ${name}.`);
}

// ----------------------------------------------------------------------------- proposals

/** Checks a proposed action now (so the AI can fix mistakes) and saves it. Returns { id, summary }. */
async function propose(guildId, userId, name, a, ctx = {}) {
    let kind, args, summary;
    const C = require('./aiCommands');
    if (name === 'propose_commands') {
        const steps = (a.steps || []).slice(0, C.MAX_STEPS);
        if (!steps.length) throw new UserError('No steps.');
        const ready = [];
        for (const [n, st] of steps.entries()) {
            try { ready.push(await C.prepareStep(ai.getClient(), guildId, userId, ctx.channelId, st)); }
            catch (e) { throw new UserError(`Step ${n + 1} (/${[st.command, st.group, st.subcommand].filter(Boolean).join(' ')}): ${e.message}`); }
        }
        kind = 'commands'; args = { steps: ready };
        summary = clip(a.summary || ready[0].shown, 90) + (ready.length > 1 && !/\d/.test(a.summary || '') ? ` (${ready.length} steps)` : '');
        const { rows } = await pool.query(`INSERT INTO ai_actions (guild_id, kind, args, summary, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [guildId, kind, JSON.stringify(args), summary, userId]);
        return { id: rows[0].id, summary, detail: ready.map((r, i) => `${i + 1}. ${r.shown}`).join('\n') };
    }
    if (name === 'propose_clicks') {
        const steps = (a.steps || []).slice(0, 15);
        const chk = await require('./aiScreens').check(ai.getClient(), guildId, userId, ctx.channelId, steps);
        kind = 'clicks'; args = { steps };
        summary = clip(a.summary || 'Do it through the buttons', 90);
        const { rows } = await pool.query(`INSERT INTO ai_actions (guild_id, kind, args, summary, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [guildId, kind, JSON.stringify(args), summary, userId]);
        return { id: rows[0].id, summary, note: chk.note };
    }
    const MSG = { propose_send_message: 'send', propose_edit_message: 'edit', propose_delete_messages: 'delete' };
    if (MSG[name]) {
        const p = await C.prepareMessage(ai.getClient(), guildId, userId, MSG[name], a);
        kind = `msg_${MSG[name]}`; args = p.args; summary = p.summary;
    } else if (name === 'propose_add_match') {
        const cfg = MATCH_CONFIG[a.match_type];
        if (!cfg) throw new UserError('Unknown match type.');
        const ws = [];
        for (const n of a.wrestlers || []) ws.push(await charByName(guildId, n));
        if (ws.length !== cfg.slots.length) throw new UserError(`A ${cfg.label} match needs ${cfg.slots.length} wrestlers; you gave ${ws.length}.`);
        const title = a.title ? await titleByName(guildId, a.title) : null;
        const cont = a.contender_for ? await titleByName(guildId, a.contender_for) : null;
        kind = 'add_match';
        args = { brand: a.brand, matchType: a.match_type, characterIds: ws.map((w) => String(w.id)), titleId: title?.id || null, contenderTitleId: cont?.id || null, stipulation: a.stipulation || null, allowTwice: Boolean(a.book_twice) };
        summary = `Add to ${CARD_BRANDS[a.brand]?.name}: ${ws.map((w) => w.name).join(cfg.winnerMode === 'team' ? ' & ' : ' vs ')} (${cfg.label}${title ? `, ${title.name}` : ''}${cont ? `, #1 contender for the ${cont.name}` : ''}${a.stipulation ? `, ${a.stipulation}` : ''})`;
        if (cfg.winnerMode === 'team') { const h = ws.length / 2; summary = `Add to ${CARD_BRANDS[a.brand]?.name}: ${ws.slice(0, h).map((w) => w.name).join(' & ')} vs ${ws.slice(h).map((w) => w.name).join(' & ')} (${cfg.label}${title ? `, ${title.name}` : ''})`; }
    } else if (name === 'propose_remove_match') {
        kind = 'remove_match';
        args = { brand: a.brand, division: a.division, number: Number(a.number) };
        summary = `Remove ${divName(a.division)} match ${a.number} from ${CARD_BRANDS[a.brand]?.name}`;
    } else if (name === 'propose_interview') {
        const c = await charByName(guildId, a.wrestler);
        kind = 'interview'; args = { characterId: String(c.id), topic: a.topic || '' };
        summary = `Send Jimmy Jefferson to interview ${c.name}${a.topic ? ` (${clip(a.topic, 60)})` : ''}`;
    } else if (name === 'propose_contract_signing') {
        const x = await charByName(guildId, a.wrestler1);
        const y = await charByName(guildId, a.wrestler2);
        kind = 'contract'; args = { characterIds: [String(x.id), String(y.id)], stakes: a.stakes || '' };
        summary = `Contract signing: ${x.name} and ${y.name}${a.stakes ? ` (${clip(a.stakes, 50)})` : ''}`;
    } else if (name === 'propose_post') {
        kind = 'post'; args = { voice: a.voice === 'breaking_news' ? 'news' : 'gm', what: String(a.what || '').slice(0, 1500) };
        summary = `${args.voice === 'news' ? '🚨 Breaking News' : '👔 Lil Jimmy'}: ${clip(args.what, 80)}`;
    } else if (name === 'propose_rumor') {
        kind = 'rumor'; args = { rumor: String(a.rumor || '').slice(0, 500), named: Boolean(a.name_names) };
        summary = `Plant a rumor${args.named ? '' : ' (hint only)'}: ${clip(args.rumor, 80)}`;
    } else if (name === 'propose_contender') {
        const t = await titleByName(guildId, a.title);
        let subj;
        if (t.is_tag_title) { const tm = await teamByName(guildId, a.wrestler_or_team); subj = { type: 'team', id: String(tm.id), name: tm.name, division: tm.division }; }
        else { const c = await charByName(guildId, a.wrestler_or_team); const { rows } = await pool.query(`SELECT division FROM characters WHERE id = $1`, [c.id]); subj = { type: 'character', id: String(c.id), name: c.name, division: rows[0].division }; }
        if (subj.division !== t.division) throw new UserError(`${subj.name} isn't in the ${divName(t.division)} division.`);
        kind = 'contender'; args = { titleId: String(t.id), subject: subj };
        summary = `Make ${subj.name} the #1 contender for the ${t.name}`;
    } else throw new UserError(`Unknown tool ${name}.`);
    const { rows } = await pool.query(`INSERT INTO ai_actions (guild_id, kind, args, summary, created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`, [guildId, kind, JSON.stringify(args), summary, userId]);
    return { id: rows[0].id, summary };
}

/** ✅ Do it: carries out a proposed action. Returns a short result line. */
async function runAction(client, guildId, id, userId, channelId) {
    const { rows } = await pool.query(`UPDATE ai_actions SET status = 'running', decided_by = $3 WHERE id = $1 AND guild_id = $2 AND status = 'pending' RETURNING *`, [id, guildId, userId]);
    const act = rows[0];
    if (!act) throw new UserError('That was already handled.');
    const a = act.args;
    let result;
    try {
        if (act.kind === 'commands') {
            const C = require('./aiCommands');
            const lines = [];
            const steps = a.steps || [];
            for (const [n, st] of steps.entries()) {
                try { lines.push((await C.runStep(client, guildId, userId, channelId, st, n + 1, steps.length)).line); }
                catch (e) { lines.push(`${n + 1}. ⚠️ ${clip(st.shown, 120)} → ${e instanceof UserError ? e.message : 'something went wrong'}`); if (!(e instanceof UserError)) console.error('AI command step failed:', e); }
            }
            const bad = lines.filter((l) => l.includes('⚠️')).length;
            result = `${bad ? (bad === lines.length ? '⚠️' : '☑️') : '✅'} ${act.summary}${steps.length > 1 ? `: ${steps.length - bad}/${steps.length} worked` : ''}${bad ? `\n${lines.filter((l) => l.includes('⚠️')).join('\n')}` : ''}`;
        } else if (act.kind === 'clicks') {
            const r = await require('./aiScreens').doIt(client, guildId, userId, channelId, a.steps || []);
            result = r.ok ? `✅ ${act.summary}` : `⚠️ ${act.summary}: ${r.line}`;
        } else if (act.kind.startsWith('msg_')) {
            result = await require('./aiCommands').runMessage(client, guildId, userId, act.kind.slice(4), a);
        } else if (act.kind === 'add_match') {
            const svc = require('./cardService');
            const r = await svc.addMatchToCard(guildId, a.brand, { matchType: a.matchType, characterIds: a.characterIds, titleId: a.titleId, contenderTitleId: a.contenderTitleId, stipulation: a.stipulation, createdBy: userId, allowTwice: a.allowTwice });
            result = `✅ Added as ${divName(r.division)} match ${r.number}.${r.warnings?.length ? ` ⚠️ ${r.warnings.join(' ')}` : ''}`;
        } else if (act.kind === 'remove_match') {
            await require('./cardService').removeMatchFromCard(guildId, a.brand, a.division, a.number);
            result = '✅ Removed.';
        } else if (act.kind === 'interview') {
            await require('./aiStudio').startInterview(client, guildId, { characterIds: [a.characterId], topic: a.topic, createdBy: userId });
            result = '✅ Jimmy Jefferson is on his way (pinged in the promo channel).';
        } else if (act.kind === 'contract') {
            await require('./aiStudio').startInterview(client, guildId, { kind: 'contract', characterIds: a.characterIds, topic: a.stakes || 'their upcoming match', createdBy: userId });
            result = '✅ Contract signing called (pinged in the promo channel).';
        } else if (act.kind === 'post') {
            const drafts = require('./aiDrafts');
            const d = await drafts.createDraft(guildId, { kind: a.voice === 'news' ? 'news' : 'announce', facts: a.what, createdBy: userId });
            const posted = await drafts.postDraft(client, guildId, d.id, userId);
            result = `✅ Posted in <#${posted.posted_channel_id}>.`;
        } else if (act.kind === 'rumor') {
            await require('./aiStudio').plantTip(guildId, a.rumor, a.named, userId);
            result = '✅ Rumor planted for the next Dirtsheets.';
        } else if (act.kind === 'contender') {
            const { withTransaction } = require('../db/pool');
            const { setContender } = require('./contenderLogic');
            const { requireTitle } = require('./titleLogic');
            const title = await requireTitle(guildId, a.titleId);
            await withTransaction((cl) => setContender(cl, { guildId, title, subject: { type: a.subject.type, id: a.subject.id }, subjectDivision: a.subject.division, earnedVia: 'admin_award', awardedBy: userId }));
            result = `✅ ${a.subject.name} is the #1 contender for the ${title.name}.`;
        } else throw new UserError('Unknown action.');
        await pool.query(`UPDATE ai_actions SET status = 'done', result = $2 WHERE id = $1`, [id, result]);
        return { act, result };
    } catch (e) {
        const msg = e instanceof UserError ? `⚠️ ${e.message}` : '⚠️ Something went wrong doing that.';
        await pool.query(`UPDATE ai_actions SET status = 'failed', result = $2 WHERE id = $1`, [id, msg]);
        if (!(e instanceof UserError)) console.error('AI action failed:', e);
        return { act, result: msg };
    }
}

async function cancelAction(guildId, id, userId) {
    const { rows } = await pool.query(`UPDATE ai_actions SET status = 'cancelled', decided_by = $3 WHERE id = $1 AND guild_id = $2 AND status = 'pending' RETURNING *`, [id, guildId, userId]);
    if (!rows[0]) throw new UserError('That was already handled.');
    return rows[0];
}

// ----------------------------------------------------------------------------- the conversation

// 4.2: what it can do beyond the specific tools
const POWERS = (guildId) => [
    'You can do ANYTHING the bot can do, so never say you can\'t. Pick the best route:',
    '- A specific propose_* tool when one fits (matches, interviews, posts, rumors, contenders).',
    '- Many staff tools are buttons only (team and faction management, editing wrestlers, settings, approvals, cards). Use browse_screens to find the path (it never changes anything), then propose_clicks with the full path.',
    '- Or propose_commands: call list_commands to find the command, command_options for its exact option names, then propose the steps. One ✅ can hold up to 20 steps, so batch similar work (e.g. one step per team).',
    `- Questions the lookups don't answer: database_tables, then query_database (always WHERE guild_id = '${guildId}').`,
    '- Channel messages: list_channels / read_channel to read; propose_send_message, propose_edit_message, propose_delete_messages to change.',
    '- Registering teams people posted in a channel: read_channel, match each post to existing wrestlers (find_wrestlers or query_database), then one propose_commands with a /team create step per team. List any post you could not match and why. Making, changing or removing teams is on the buttons: start at ui:h:teams (👥 Teams). A new team: ➕ New tag team / faction opens a form (name, wrestlers one per line, optional storyline).',
    'Every change waits for a staff ✅, and runs as the staff member who presses it with their normal permissions.',
    'If a step comes back with an error, fix it and propose again rather than giving up.'
].join('\n');

/** Answers a staff message. Returns { text, actions: [{ id, summary }] }. */
async function ask(guildId, channelId, userId, question) {
    const key = `${guildId}:${channelId}`;
    if (/^\s*(reset|new chat|start over)\s*$/i.test(question)) { history.delete(key); return { text: '🧹 Fresh start. What do you need?', actions: [] }; }
    const h = history.get(key);
    const past = h && Date.now() - h.at < HISTORY_MS ? h.messages : [];
    const { rows } = await pool.query(`SELECT ai_lore FROM guilds WHERE guild_id = $1`, [guildId]);
    const today = new Date().toDateString();
    const system = `${systemFor('assistant', rows[0]?.ai_lore)}\n\nToday is ${today}. Divisions: ${Object.entries(DIVISION_LABELS).map(([k, v]) => `${k} = ${v}`).join(', ')}. Shows: ${Object.entries(CARD_BRANDS).map(([k, v]) => `${k} = ${v.name}`).join(', ')}. Finishes: ${Object.values(FINISH_LABEL).join(', ')}.\n\n${POWERS(guildId)}`;
    const messages = [...past, { role: 'user', content: question }];
    const actions = [];
    let text = '';
    for (let step = 0; step < MAX_STEPS; step++) {
        const res = await ai.chat({ guildId, feature: 'assistant', system, messages: messages.slice(), tools: [...READ_TOOLS, ...ACTION_TOOLS], userId });
        messages.push({ role: 'assistant', content: res.content });
        text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim() || text;
        const uses = res.content.filter((b) => b.type === 'tool_use');
        if (!uses.length || res.stop_reason !== 'tool_use') break;
        const results = [];
        for (const u of uses) {
            let out;
            try {
                if (u.name.startsWith('propose_')) {
                    if (actions.length >= MAX_ACTIONS) out = `Not saved: at most ${MAX_ACTIONS} actions at a time.`;
                    else {
                        const p = await propose(guildId, userId, u.name, u.input || {}, { channelId });
                        actions.push(p);
                        out = `Ready for staff to confirm (not done yet): ${p.summary}${p.detail ? `\n${p.detail}` : ''}${p.note ? `\n(${p.note})` : ''}`;
                    }
                } else out = await readTool(guildId, u.name, u.input || {}, { userId, channelId });
            } catch (e) {
                if (!(e instanceof UserError)) console.error('AI tool failed:', u.name, e);
                out = `Error: ${e instanceof UserError ? e.message : 'that lookup failed'}`;
            }
            results.push({ type: 'tool_result', tool_use_id: u.id, content: clip(out, u.name === 'database_tables' || u.name === 'list_commands' || u.name === 'read_channel' || u.name === 'browse_screens' ? 24000 : 12000) });
        }
        messages.push({ role: 'user', content: results });
    }
    if (!text) text = actions.length ? 'Here\'s what I can do. Press ✅ to confirm.' : 'I couldn\'t come up with an answer for that. Try asking another way.';
    // keep only the plain question/answer for follow-ups (cheap and simple)
    history.set(key, { at: Date.now(), messages: [...past, { role: 'user', content: question }, { role: 'assistant', content: text }].slice(-10) });
    return { text, actions };
}

module.exports = { ask, runAction, cancelAction, propose, readTool, READ_TOOLS, ACTION_TOOLS, history, POWERS };
