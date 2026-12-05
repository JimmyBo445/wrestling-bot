// 4.0: /liljimmy, the staff AI assistant.
// It looks things up with read-only tools, and it can PROPOSE actions. A proposed action is saved in ai_actions and
// shown with a ✅ Do it button; nothing changes until a staff member presses it.

const { pool } = require('../db/pool');
const { UserError } = require('./errors');
const ai = require('./ai');
const D = require('./leagueDigest');
const { systemFor } = require('./aiVoices');
const { MATCH_CONFIG, CARD_BRANDS, FINISH_LABEL } = require('./constants');
const { DIVISION_LABELS } = require('./discordHelpers');

const MAX_STEPS = 6;
const MAX_ACTIONS = 4;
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
    { name: 'find_wrestlers', description: 'List wrestlers (characters) with division, player, record and status. Filter by part of a name and/or division.', input_schema: { type: 'object', properties: { query: { type: 'string', description: 'part of a name' }, division: { type: 'string', enum: Object.keys(DIVISION_LABELS) }, include_retired: { type: 'boolean' } } } },
    { name: 'wrestler_details', description: 'Everything about one wrestler: record, recent matches, titles, streak, teams, feuds, recent social posts and interviews.', input_schema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
    { name: 'head_to_head', description: 'Every match between two wrestlers and who won.', input_schema: { type: 'object', properties: { wrestler1: { type: 'string' }, wrestler2: { type: 'string' } }, required: ['wrestler1', 'wrestler2'] } },
    { name: 'titles_overview', description: 'Every title: champion, days held, defenses, last title match, #1 contender.', input_schema: { type: 'object', properties: {} } },
    { name: 'recent_results', description: 'Match results from the last N days (newest last), optionally for one division.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 60 }, division: { type: 'string', enum: Object.keys(DIVISION_LABELS) } }, required: ['days'] } },
    { name: 'current_cards', description: 'What is booked on the RAW, SmackDown and LuchaDerpy cards right now.', input_schema: { type: 'object', properties: {} } },
    { name: 'storylines', description: 'The hottest rivalries (callouts, comebacks, contract signings, rematches, feuds) and the recent social media / interview talk.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 60 } } } },
    { name: 'inactive_wrestlers', description: 'Approved wrestlers who have not had a match in N days.', input_schema: { type: 'object', properties: { days: { type: 'integer', minimum: 1, maximum: 120 } }, required: ['days'] } }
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
    { name: 'propose_contender', description: 'Propose naming the #1 contender for a title (a wrestler, or a tag team for tag titles).', input_schema: { type: 'object', properties: { title: { type: 'string' }, wrestler_or_team: { type: 'string' } }, required: ['title', 'wrestler_or_team'] } }
];

async function readTool(guildId, name, a) {
    if (name === 'find_wrestlers') {
        const { rows } = await pool.query(
            `SELECT c.name, c.division, c.status, u.username,
                    (SELECT COUNT(*) FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = c.id AND m.result_type = 'decisive' AND mp.is_winner)::int AS w,
                    (SELECT COUNT(*) FROM match_participants mp JOIN matches m ON m.id = mp.match_id WHERE mp.character_id = c.id AND m.result_type = 'decisive' AND mp.is_winner = false)::int AS l,
                    u.is_placeholder
             FROM characters c JOIN users u ON u.id = c.owner_id
             WHERE c.guild_id = $1 AND ($2::text IS NULL OR c.name ILIKE '%' || $2 || '%') AND ($3::text IS NULL OR c.division = $3)
               AND c.status IN ('approved'${a.include_retired ? ", 'retired'" : ''})
             ORDER BY c.division, c.name LIMIT 40`, [guildId, a.query || null, a.division || null]);
        return rows.length ? rows.map((r) => `${r.name} · ${divName(r.division)} · ${r.is_placeholder ? 'unclaimed' : `@${r.username}`} · ${r.w}-${r.l}${r.status !== 'approved' ? ` · ${r.status}` : ''}`).join('\n') : 'No wrestlers match.';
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
async function propose(guildId, userId, name, a) {
    let kind, args, summary;
    if (name === 'propose_add_match') {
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
async function runAction(client, guildId, id, userId) {
    const { rows } = await pool.query(`UPDATE ai_actions SET status = 'running', decided_by = $3 WHERE id = $1 AND guild_id = $2 AND status = 'pending' RETURNING *`, [id, guildId, userId]);
    const act = rows[0];
    if (!act) throw new UserError('That was already handled.');
    const a = act.args;
    let result;
    try {
        if (act.kind === 'add_match') {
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

/** Answers a staff message. Returns { text, actions: [{ id, summary }] }. */
async function ask(guildId, channelId, userId, question) {
    const key = `${guildId}:${channelId}`;
    if (/^\s*(reset|new chat|start over)\s*$/i.test(question)) { history.delete(key); return { text: '🧹 Fresh start. What do you need?', actions: [] }; }
    const h = history.get(key);
    const past = h && Date.now() - h.at < HISTORY_MS ? h.messages : [];
    const { rows } = await pool.query(`SELECT ai_lore FROM guilds WHERE guild_id = $1`, [guildId]);
    const today = new Date().toDateString();
    const system = `${systemFor('assistant', rows[0]?.ai_lore)}\n\nToday is ${today}. Divisions: ${Object.entries(DIVISION_LABELS).map(([k, v]) => `${k} = ${v}`).join(', ')}. Shows: ${Object.entries(CARD_BRANDS).map(([k, v]) => `${k} = ${v.name}`).join(', ')}. Finishes: ${Object.values(FINISH_LABEL).join(', ')}.`;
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
                        const p = await propose(guildId, userId, u.name, u.input || {});
                        actions.push(p);
                        out = `Ready for staff to confirm (not done yet): ${p.summary}`;
                    }
                } else out = await readTool(guildId, u.name, u.input || {});
            } catch (e) {
                if (!(e instanceof UserError)) console.error('AI tool failed:', u.name, e);
                out = `Error: ${e instanceof UserError ? e.message : 'that lookup failed'}`;
            }
            results.push({ type: 'tool_result', tool_use_id: u.id, content: clip(out, 12000) });
        }
        messages.push({ role: 'user', content: results });
    }
    if (!text) text = actions.length ? 'Here\'s what I can do. Press ✅ to confirm.' : 'I couldn\'t come up with an answer for that. Try asking another way.';
    // keep only the plain question/answer for follow-ups (cheap and simple)
    history.set(key, { at: Date.now(), messages: [...past, { role: 'user', content: question }, { role: 'assistant', content: text }].slice(-10) });
    return { text, actions };
}

module.exports = { ask, runAction, cancelAction, propose, readTool, READ_TOOLS, ACTION_TOOLS, history };
