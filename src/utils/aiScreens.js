// 4.2: /staffjimmy can use the bot's buttons, menus and forms like a person.
//   • browse: it replays a path of presses in PREVIEW mode. The database is read-only for that run and any Discord change
//     (posting, editing, DMs, roles...) is refused, so looking around can never change anything. When a press tries to
//     change something, preview stops there and says so.
//   • do: the same path, proposed with ✅. Pressing ✅ replays it for real as the staff member who pressed it.
// Preview mode is scoped with AsyncLocalStorage, so the bot's normal traffic at the same moment is never affected.
const { AsyncLocalStorage } = require('async_hooks');
const { pool } = require('../db/pool');
const { UserError } = require('./errors');

const als = new AsyncLocalStorage();
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const MAX_PATH = 15;
const STARTS = { 'ui:h:home': '🏠 Home', 'ui:h:staff': '🛠 Staff hub', 'ui:h:wait': '📥 Waiting on you', 'ui:h:titles': '🏆 Titles (staff)', 'ui:h:teams': '👥 Teams', 'ui:h:cards': '📅 Build a card', 'ui:ai:h': '🤖 AI & Lil Jimmy', 'ui:h:mine': '🙋 My Wrestlers', 'ui:sy:h': '🎭 Story (staff)', 'ui:oc:h': '📣 Open challenges', 'ui:pe:l': '🎪 PLE planner', 'ui:mo:s': '📈 Momentum (staff)' };
const FORBIDDEN = /^ui:la:/; // its own ✅ buttons: never pressed by the AI

// ----------------------------------------------------------------------------- preview mode plumbing

const TXN = /^\s*(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|START\s+TRANSACTION)\b/i;
const sqlOf = (x) => (typeof x === 'string' ? x : x?.text || '');
let installedDb = false;
const patchedRest = new WeakSet();

function noteBlocked(s, what) { if (!s.blocked) s.blocked = what; }

function installDb() {
    if (installedDb) return;
    installedDb = true;
    const realQuery = pool.query.bind(pool);
    const realConnect = pool.connect.bind(pool);
    const viaPreview = (s, q, p) => {
        if (s.done) return Promise.reject(new Error('Preview is over.'));
        if (TXN.test(sqlOf(q))) return Promise.resolve({ rows: [], rowCount: 0 });
        // one at a time on the preview connection (handlers sometimes run queries side by side)
        const run = s.chain.then(() => s.db.query(q, p));
        s.chain = run.catch(() => {});
        return run.catch((e) => { if (/read-only transaction/i.test(e.message)) noteBlocked(s, 'database'); throw e; });
    };
    pool.query = function (q, p, cb) {
        const s = als.getStore();
        if (s) return viaPreview(s, q, p);
        return cb ? realQuery(q, p, cb) : realQuery(q, p);
    };
    pool.connect = function (cb) {
        const s = als.getStore();
        if (s) {
            const c = { query: (q, p) => viaPreview(s, q, p), release: () => {} };
            if (cb) { cb(null, c, () => {}); return undefined; }
            return Promise.resolve(c);
        }
        return realConnect(cb);
    };
}

function installRest(client) {
    const rest = client?.rest;
    if (!rest || patchedRest.has(rest) || typeof rest.request !== 'function') return;
    patchedRest.add(rest);
    const real = rest.request.bind(rest);
    rest.request = function (opts) {
        const s = als.getStore();
        if (s && String(opts?.method || 'GET').toUpperCase() !== 'GET') {
            noteBlocked(s, 'Discord');
            return Promise.reject(new Error('Preview only: this would change something on Discord.'));
        }
        return real(opts);
    };
}

/** Runs fn in preview mode: read-only database, no Discord changes. Returns { value, blocked }. */
async function preview(client, fn) {
    installDb();
    installRest(client);
    const db = await pool.connect();
    const store = { db, blocked: null, done: false, chain: Promise.resolve() };
    try {
        await db.query('BEGIN READ ONLY');
        await db.query(`SET LOCAL statement_timeout = '8s'`);
        const value = await als.run(store, fn);
        return { value, blocked: store.blocked };
    } finally {
        await store.chain;
        store.done = true;
        await db.query('ROLLBACK').catch(() => {});
        db.release();
    }
}

const inPreview = () => Boolean(als.getStore());

// ----------------------------------------------------------------------------- screens

const json = (x) => (x?.toJSON ? x.toJSON() : x?.data && !x.type ? x.data : x);

/** A reply payload → { content, embeds (JSON), rows (JSON) }. */
function screenOf(p) {
    if (!p) return null;
    const pl = typeof p === 'string' ? { content: p } : p;
    return {
        content: pl.content || '',
        embeds: (pl.embeds || []).map((e) => json(e)),
        rows: (pl.components || []).map((r) => { const j = json(r); return { ...j, components: (j.components || []).map((c) => json(c)) }; }),
        files: (pl.files || []).length
    };
}

function modalOf(m) {
    const j = json(m);
    const inputs = [];
    const walk = (cs) => { for (const c of cs || []) { if (c.type === 4) inputs.push(c); if (c.component) walk([c.component]); walk(c.components); } };
    walk(j.components);
    return { id: j.custom_id, title: j.title, inputs };
}

/** What the AI reads: text, then every control with the id to use. */
function describe(sc, modal) {
    if (modal) {
        return [`📝 FORM "${modal.title}" (submit with: { "submit": "${modal.id}", "fields": { ... } })`,
            ...modal.inputs.map((x) => `  • field "${x.custom_id}": ${x.label || ''}${x.required === false ? ' (optional)' : ' (required)'}${x.value ? ` [now: ${clip(x.value, 80)}]` : ''}${x.placeholder ? ` e.g. ${clip(x.placeholder, 60)}` : ''}${x.max_length ? ` max ${x.max_length}` : ''}`)].join('\n');
    }
    if (!sc) return '(nothing shown)';
    const out = [];
    if (sc.content) out.push(clip(sc.content, 1500));
    for (const e of sc.embeds) {
        out.push([e.author?.name, e.title ? `## ${e.title}` : '', e.description ? clip(e.description, 2500) : '',
            ...(e.fields || []).map((f) => `**${f.name}**: ${clip(f.value, 400)}`), e.footer?.text ? `_${e.footer.text}_` : ''].filter(Boolean).join('\n'));
    }
    if (sc.files) out.push(`(${sc.files} file(s) attached)`);
    const ctl = [];
    for (const r of sc.rows) {
        for (const c of r.components) {
            if (c.type === 2) ctl.push(c.url ? `  • link "${c.label}"` : `  • button "${c.label || c.emoji?.name || ''}"${c.disabled ? ' (disabled)' : ''} → { "press": "${c.custom_id}" }`);
            else if (c.type === 3) ctl.push(`  • menu "${c.placeholder || ''}" (pick ${c.min_values ?? 1}-${c.max_values ?? 1}) → { "choose": "${c.custom_id}", "values": [...] }\n${(c.options || []).map((o) => `      - "${o.value}": ${o.label}${o.description ? ` (${clip(o.description, 60)})` : ''}`).join('\n')}`);
            else if ([5, 6, 7, 8].includes(c.type)) ctl.push(`  • ${{ 5: 'member', 6: 'role', 7: 'member/role', 8: 'channel' }[c.type]} picker "${c.placeholder || ''}" → { "choose": "${c.custom_id}", "values": ["<id>"] }`);
        }
    }
    if (ctl.length) out.push(`CONTROLS:\n${ctl.join('\n')}`);
    return out.filter(Boolean).join('\n\n') || '(empty)';
}

function controlsOf(sc, modal) {
    const ids = new Map();
    if (modal) ids.set(modal.id, { type: 'modal' });
    for (const r of sc?.rows || []) for (const c of r.components) if (c.custom_id) ids.set(c.custom_id, c);
    return ids;
}

// ----------------------------------------------------------------------------- pressing

function asMessage(sc) {
    const embeds = (sc?.embeds || []).map((e) => Object.assign({ ...e }, { data: e }));
    const components = (sc?.rows || []).map((r) => ({ ...r, components: r.components.map((c) => ({ ...c, customId: c.custom_id, data: c })) }));
    return { id: 'liljimmy-panel', flags: 64, content: sc?.content || '', embeds, components, edit: async () => {}, delete: async () => {} };
}

function makeClick({ client, guild, member, channel, customId, kind, values = [], fields = {}, screen }) {
    const out = { screen: null, modal: null, messages: [] };
    const set = (p) => { const sc = screenOf(p); out.messages.push(sc); out.screen = sc; };
    const message = asMessage(screen);
    message.edit = async (p) => set(p);
    const i = {
        id: `liljimmy-${Date.now()}`, client, customId, values, guildId: guild.id, guild, channelId: channel.id, channel,
        user: member.user, member, memberPermissions: member.permissions, message, locale: 'en-US', createdTimestamp: Date.now(),
        deferred: false, replied: false, ephemeral: true, viaLilJimmy: true,
        inGuild: () => true, isRepliable: () => true, isChatInputCommand: () => false, isAutocomplete: () => false, isCommand: () => false,
        isButton: () => kind === 'button', isStringSelectMenu: () => kind === 'select', isChannelSelectMenu: () => kind === 'channel',
        isAnySelectMenu: () => ['select', 'channel', 'picker'].includes(kind), isMessageComponent: () => kind !== 'modal', isModalSubmit: () => kind === 'modal',
        fields: { getTextInputValue: (k) => (fields[k] === undefined || fields[k] === null ? '' : String(fields[k])), getField: (k) => ({ value: fields[k] ?? '' }) },
        deferUpdate: async () => { i.deferred = true; },
        deferReply: async () => { i.deferred = true; },
        update: async (p) => { i.replied = true; set(p); },
        reply: async (p) => { i.replied = true; set(p); return { id: 'x' }; },
        editReply: async (p) => { i.replied = true; set(p); return { id: 'x' }; },
        followUp: async (p) => { set(p); return { id: 'x' }; },
        deleteReply: async () => {},
        fetchReply: async () => message,
        showModal: async (m) => { i.replied = true; out.modal = modalOf(m); }
    };
    return { i, out };
}

async function pressOnce(client, guild, member, channel, screen, step) {
    const id = step.press || step.choose || step.submit;
    if (!id) throw new UserError('Each step needs "press", "choose" or "submit".');
    if (FORBIDDEN.test(id)) throw new UserError('I can\'t press my own ✅ buttons.');
    const kind = step.submit ? 'modal' : step.choose ? (() => { const c = controlsOf(screen.sc, screen.modal).get(id); return c?.type === 8 ? 'channel' : c?.type && c.type !== 3 ? 'picker' : 'select'; })() : 'button';
    const { i, out } = makeClick({ client, guild, member, channel, customId: id, kind, values: (step.values || []).map(String), fields: step.fields || {}, screen: screen.sc });
    try { if (await require('./discordHelpers').memberIsStaff(i)) i.isStaff = true; } catch (_) { /* no staff role */ }
    try { await require('../handlers/buttonHandler').handleButtonInteraction(i); }
    catch (e) {
        if (als.getStore()?.blocked) return { sc: out.screen, modal: out.modal, messages: out.messages }; // preview stopped it on purpose
        await require('../interactionHandler').reportError(i, e);
    }
    return { sc: out.screen || (out.modal ? screen.sc : null), modal: out.modal, messages: out.messages };
}

async function ctxFor(client, guildId, userId, channelId) {
    const guild = client.guilds?.cache?.get(guildId) || await client.guilds.fetch(guildId);
    const member = await guild.members.fetch(userId);
    const channel = await client.channels.fetch(channelId);
    return { guild, member, channel };
}

function checkStep(n, step, screen) {
    const id = step.press || step.choose || step.submit;
    if (n === 0) {
        if (!String(id || '').startsWith('ui:')) throw new UserError(`Start from a screen: ${Object.entries(STARTS).map(([k, v]) => `${k} (${v})`).join(', ')}.`);
        return;
    }
    const c = controlsOf(screen.sc, screen.modal).get(id);
    if (!c) throw new UserError(`Step ${n + 1}: "${id}" isn't on the screen at that point. Browse again and use an id from CONTROLS.`);
    if (c.disabled) throw new UserError(`Step ${n + 1}: that button is disabled.`);
    if (step.submit && !screen.modal) throw new UserError(`Step ${n + 1}: there's no form open.`);
}

/** Replays `steps`. preview=true never changes anything. Returns { text, stoppedAt, blocked, error }. */
async function walk(client, guildId, userId, channelId, steps, { preview: pv = true } = {}) {
    if (!Array.isArray(steps) || !steps.length) throw new UserError('Give at least one step.');
    if (steps.length > MAX_PATH) throw new UserError(`At most ${MAX_PATH} steps.`);
    const { guild, member, channel } = await ctxFor(client, guildId, userId, channelId);
    const go = async () => {
        let screen = { sc: null, modal: null };
        const log = [];
        for (const [n, st] of steps.entries()) {
            checkStep(n, st, screen);
            const store = als.getStore();
            const before = store?.blocked;
            const next = await pressOnce(client, guild, member, channel, screen, st);
            if (store && store.blocked && !before) return { screen: next, stoppedAt: n, blocked: store.blocked, log };
            const err = next.messages.map((m) => m?.content || '').find((c) => /^⚠️/.test(c));
            if (err && !next.modal) return { screen: next, stoppedAt: n, error: err, log };
            log.push(next);
            screen = next.modal ? { sc: screen.sc, modal: next.modal } : { sc: next.sc || screen.sc, modal: null };
        }
        return { screen, stoppedAt: null, log };
    };
    const r = pv ? (await preview(client, go)).value : await go();
    return r;
}

/** browse_screens tool: what the screen looks like at the end of the path (preview only). */
async function browse(client, guildId, userId, channelId, steps) {
    const r = await walk(client, guildId, userId, channelId, steps, { preview: true });
    if (r.blocked) {
        return `Step ${r.stoppedAt + 1} would change something (${r.blocked}), so preview stopped right there and nothing changed.\nTo do it, use propose_clicks with steps 1-${r.stoppedAt + 1} (plus any steps after it, like a confirm button).`;
    }
    if (r.error) return `Step ${r.stoppedAt + 1} answered: ${r.error}`;
    return describe(r.screen.sc, r.screen.modal);
}

/** Checks a path for propose_clicks: everything up to the first change must work in preview. */
async function check(client, guildId, userId, channelId, steps) {
    const r = await walk(client, guildId, userId, channelId, steps, { preview: true });
    if (r.error) throw new UserError(`Step ${r.stoppedAt + 1} answered: ${r.error}`);
    if (r.blocked === null || r.blocked === undefined) return { changes: false, note: 'These presses only look at things; nothing would change.' };
    return { changes: true, note: r.stoppedAt + 1 < steps.length ? `Steps after ${r.stoppedAt + 1} get checked when ✅ is pressed.` : '' };
}

/** ✅: replays the path for real. Posts the last screen (without its buttons) in `channelId`. */
async function doIt(client, guildId, userId, channelId, steps) {
    const r = await walk(client, guildId, userId, channelId, steps, { preview: false });
    const channel = await client.channels.fetch(channelId);
    const sc = r.screen?.sc;
    if (sc && (sc.content || sc.embeds.length)) {
        await channel.send({ content: clip(sc.content || '', 2000) || undefined, embeds: sc.embeds.slice(0, 10), allowedMentions: { parse: [] } }).catch(() => {});
    }
    if (r.error) return { ok: false, line: `Stopped at step ${r.stoppedAt + 1}: ${r.error.replace(/^⚠️\s*/, '')}` };
    if (r.screen?.modal) return { ok: false, line: `Stopped at a form ("${r.screen.modal.title}") that wasn't filled in.` };
    return { ok: true, line: 'done' };
}

module.exports = { browse, check, doIt, walk, preview, inPreview, describe, STARTS, MAX_PATH };
