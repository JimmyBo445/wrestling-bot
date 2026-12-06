// 4.2: /staffjimmy can do anything the bot can.
//   • Commands: it reads the bot's own command list, fills in a command the way staff would type it (names are turned
//     into the same picks the "/" menu's lists give), and runs it AS the staff member who pressed ✅, so every
//     permission check is the normal one. Several steps can wait behind one ✅ (e.g. register 8 teams at once).
//   • Data: read-only database questions (SELECT only, 5 second limit, never the owner-only AI spend).
//   • Messages: read a channel, post, edit the bot's own messages, delete messages (staff must be able to do it too).
const { PermissionFlagsBits, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { pool } = require('../db/pool');
const { UserError } = require('./errors');

const T = { SUB: 1, GROUP: 2, STRING: 3, INTEGER: 4, BOOLEAN: 5, USER: 6, CHANNEL: 7, ROLE: 8, MENTIONABLE: 9, NUMBER: 10, ATTACHMENT: 11 };
const TYPE_NAME = { 3: 'text', 4: 'whole number', 5: 'true/false', 6: 'member', 7: 'channel', 8: 'role', 9: 'member or role', 10: 'number', 11: 'file' };
const HIDDEN = new Set(['staffjimmy']); // it can't call itself
const MAX_STEPS = 20;
const clip = (s, n) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

// ----------------------------------------------------------------------------- the command list

/** Every command as { name, desc, subs: [{ group, sub, desc, options }] }. */
function specs(client) {
    const out = [];
    for (const [name, c] of client.commands || []) {
        if (HIDDEN.has(name) || !c?.data?.toJSON) continue;
        const j = c.data.toJSON();
        const subs = [];
        for (const o of j.options || []) {
            if (o.type === T.GROUP) for (const s of o.options || []) subs.push({ group: o.name, sub: s.name, desc: s.description, options: s.options || [] });
            else if (o.type === T.SUB) subs.push({ group: null, sub: o.name, desc: o.description, options: o.options || [] });
        }
        if (!subs.length) subs.push({ group: null, sub: null, desc: j.description, options: j.options || [] });
        out.push({ name, desc: j.description, subs });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
}

const pathOf = (cmd, s) => `/${[cmd, s.group, s.sub].filter(Boolean).join(' ')}`;

function listCommands(client) {
    return specs(client).map((c) => c.subs.map((s) => `${pathOf(c.name, s)}: ${s.desc}`).join('\n')).join('\n');
}

function optionLine(o) {
    const bits = [TYPE_NAME[o.type] || 'value', o.required ? 'required' : 'optional'];
    if (o.choices?.length) bits.push(`one of: ${o.choices.map((c) => `${c.value}${c.name !== String(c.value) ? ` (${c.name})` : ''}`).join(' | ')}`);
    if (o.autocomplete) bits.push('give the name, it is matched like the "/" menu list');
    if (o.min_value !== undefined || o.max_value !== undefined) bits.push(`${o.min_value ?? ''}..${o.max_value ?? ''}`);
    if (o.max_length) bits.push(`max ${o.max_length} chars`);
    return `  • ${o.name} (${bits.join(', ')}): ${o.description}`;
}

function commandOptions(client, command) {
    const c = specs(client).find((x) => x.name === String(command || '').replace(/^\//, '').trim().toLowerCase());
    if (!c) throw new UserError(`There's no /${command}. Use list_commands.`);
    return c.subs.map((s) => `${pathOf(c.name, s)}: ${s.desc}\n${s.options.map(optionLine).join('\n') || '  (no options)'}`).join('\n\n');
}

function findSub(client, command, group, sub) {
    const name = String(command || '').replace(/^\//, '').trim().toLowerCase();
    const c = specs(client).find((x) => x.name === name);
    if (!c) throw new UserError(`There's no /${name}. Use list_commands.`);
    const s = c.subs.find((x) => (x.group || null) === (group || null) && (x.sub || null) === (sub || null))
        || (!group && sub ? c.subs.filter((x) => x.sub === sub).length === 1 && c.subs.find((x) => x.sub === sub) : null);
    if (!s) throw new UserError(`/${name} has no "${[group, sub].filter(Boolean).join(' ')}". It has: ${c.subs.map((x) => [x.group, x.sub].filter(Boolean).join(' ') || '(no subcommand)').join(', ')}.`);
    return { name, spec: s };
}

// ----------------------------------------------------------------------------- a stand-in for "staff typed this command"

async function guildOf(client, guildId) {
    return client.guilds?.cache?.get(guildId) || client.guilds.fetch(guildId);
}

/** An interaction that behaves like the staff member running the command in `channel`. Replies are collected. */
function makeInteraction({ client, guild, member, channel, commandName, group, sub, values, kind = 'command', focused = null }) {
    const replies = [];
    let main = -1;
    const norm = (p) => (typeof p === 'string' ? { content: p } : { ...p });
    const v = (n) => (values[n] === undefined ? null : values[n]);
    const i = {
        id: `liljimmy-${Date.now()}`, kind, client, commandName, guildId: guild.id, guild, channelId: channel.id, channel,
        user: member.user, member, memberPermissions: member.permissions, createdTimestamp: Date.now(), locale: 'en-US',
        deferred: false, replied: false, ephemeral: false, viaLilJimmy: true, replies, modal: null, choices: null,
        inGuild: () => true, isRepliable: () => true, isCommand: () => kind === 'command',
        isChatInputCommand: () => kind === 'command', isAutocomplete: () => kind === 'autocomplete',
        isButton: () => false, isStringSelectMenu: () => false, isMessageComponent: () => false,
        isAnySelectMenu: () => false, isChannelSelectMenu: () => false, isModalSubmit: () => false,
        options: {
            getSubcommand: () => sub, getSubcommandGroup: () => group,
            getString: (n) => (v(n) === null ? null : String(v(n))),
            getInteger: (n) => (v(n) === null ? null : Number(v(n))),
            getNumber: (n) => (v(n) === null ? null : Number(v(n))),
            getBoolean: (n) => (v(n) === null ? null : Boolean(v(n))),
            getUser: (n) => v(n), getMember: () => null,
            getChannel: (n) => v(n), getRole: (n) => v(n), getMentionable: (n) => v(n), getAttachment: () => null,
            get: (n) => (v(n) === null ? null : { name: n, value: v(n) }),
            getFocused: (full) => (full ? { name: focused?.name, value: focused?.value ?? '' } : focused?.value ?? '')
        },
        reply: async (p) => { i.replied = true; replies.push(norm(p)); main = replies.length - 1; return { id: 'x' }; },
        deferReply: async () => { i.deferred = true; },
        editReply: async (p) => { i.replied = true; if (main < 0) { replies.push(norm(p)); main = replies.length - 1; } else replies[main] = { ...replies[main], ...norm(p) }; return { id: 'x' }; },
        followUp: async (p) => { replies.push(norm(p)); return { id: 'x' }; },
        deleteReply: async () => { if (main >= 0) replies[main] = null; },
        fetchReply: async () => ({ id: 'x' }),
        showModal: async (m) => { i.replied = true; i.modal = m; },
        respond: async (c) => { i.choices = c; }
    };
    return i;
}

// ----------------------------------------------------------------------------- turning names into the right values

const idIn = (s, re) => { const m = re.exec(String(s)); return m ? m[1] : null; };

async function resolveUser(guild, raw) {
    const id = idIn(raw, /^<@!?(\d{15,})>$/) || idIn(raw, /^(\d{15,})$/);
    if (id) { const m = await guild.members.fetch(id).catch(() => null); if (m) return m; throw new UserError(`No member with id ${id}.`); }
    const q = String(raw).replace(/^@/, '').trim();
    const found = await guild.members.search({ query: q, limit: 5 }).catch(() => null);
    const list = found ? [...found.values()] : [];
    const exact = list.filter((m) => [m.displayName, m.user?.username, m.user?.globalName].some((x) => x && x.toLowerCase() === q.toLowerCase()));
    if (exact.length === 1 || list.length === 1) return exact[0] || list[0];
    if (!list.length) throw new UserError(`No member called "${q}".`);
    throw new UserError(`"${q}" matches several members: ${list.map((m) => `@${m.user?.username}`).join(', ')}.`);
}

async function resolveChannel(guild, raw) {
    const id = idIn(raw, /^<#(\d{15,})>$/) || idIn(raw, /^(\d{15,})$/);
    const all = guild.channels.cache ? [...guild.channels.cache.values()] : [];
    if (id) { const c = guild.channels.cache?.get(id) || await guild.channels.fetch(id).catch(() => null); if (c) return c; throw new UserError(`No channel with id ${id}.`); }
    const q = String(raw).replace(/^#/, '').trim().toLowerCase();
    const hits = all.filter((c) => c.name?.toLowerCase() === q);
    const loose = hits.length ? hits : all.filter((c) => c.name?.toLowerCase().includes(q) && c.type !== ChannelType.GuildCategory);
    if (loose.length === 1 || hits.length === 1) return hits[0] || loose[0];
    if (!loose.length) throw new UserError(`No channel called #${q}.`);
    throw new UserError(`#${q} matches several channels: ${loose.slice(0, 8).map((c) => `#${c.name}`).join(', ')}.`);
}

function resolveRole(guild, raw) {
    const id = idIn(raw, /^<@&(\d{15,})>$/) || idIn(raw, /^(\d{15,})$/);
    const all = guild.roles.cache ? [...guild.roles.cache.values()] : [];
    if (id) { const r = guild.roles.cache.get(id); if (r) return r; throw new UserError(`No role with id ${id}.`); }
    const q = String(raw).replace(/^@/, '').trim().toLowerCase();
    const hits = all.filter((r) => r.name.toLowerCase() === q);
    const loose = hits.length ? hits : all.filter((r) => r.name.toLowerCase().includes(q));
    if (loose.length === 1) return loose[0];
    if (!loose.length) throw new UserError(`No role called @${q}.`);
    throw new UserError(`@${q} matches several roles: ${loose.slice(0, 8).map((r) => `@${r.name}`).join(', ')}.`);
}

/** Asks the command's own "/" menu list for matches, and picks one (or says why it can't). */
async function autocompletePick(ctx, o, raw, rawSoFar) {
    const cmd = ctx.client.commands.get(ctx.name);
    if (!cmd?.autocomplete) return String(raw);
    const i = makeInteraction({ ...ctx, commandName: ctx.name, values: rawSoFar, kind: 'autocomplete', focused: { name: o.name, value: String(raw) } });
    try { await cmd.autocomplete(i); } catch (_) { return String(raw); }
    const choices = i.choices || [];
    const r = String(raw).trim().toLowerCase();
    const base = (n) => String(n).toLowerCase().replace(/\s*[([·—|].*$/, '').trim(); // "Roman (Men's)" → "roman"
    const pick = choices.find((c) => String(c.value).toLowerCase() === r)
        || (choices.filter((c) => String(c.name).toLowerCase() === r || base(c.name) === r).length === 1 && choices.find((c) => String(c.name).toLowerCase() === r || base(c.name) === r))
        || (choices.length === 1 ? choices[0] : null);
    if (pick) return { value: String(pick.value), shown: String(pick.name) };
    if (!choices.length) throw new UserError(`Nothing matches "${raw}" for ${o.name}.`);
    throw new UserError(`"${raw}" for ${o.name} matches several: ${choices.slice(0, 10).map((c) => c.name).join(' | ')}. Use the exact one.`);
}

/** Checks a step and turns names into values. Returns { command, group, sub, values (stored), shown }. */
async function prepareStep(client, guildId, userId, channelId, step) {
    const { name, spec } = findSub(client, step.command, step.group, step.subcommand);
    const guild = await guildOf(client, guildId);
    const member = await guild.members.fetch(userId);
    const channel = await client.channels.fetch(channelId);
    const ctx = { client, guild, member, channel, name, group: spec.group, sub: spec.sub };
    const given = { ...(step.options || {}) };
    const known = new Set(spec.options.map((o) => o.name));
    const extra = Object.keys(given).filter((k) => !known.has(k));
    if (extra.length) throw new UserError(`${pathOf(name, spec)} has no option ${extra.join(', ')}. Options: ${[...known].join(', ') || 'none'}.`);
    const stored = {}; // what's saved: plain values; members/channels/roles by id
    const shown = [];
    const rawSoFar = {};
    for (const o of spec.options) {
        let raw = given[o.name];
        if (raw === undefined || raw === null || raw === '') {
            if (o.required) throw new UserError(`${pathOf(name, spec)} needs ${o.name} (${o.description}).`);
            continue;
        }
        let val, show;
        if (o.type === T.ATTACHMENT) throw new UserError(`${pathOf(name, spec)} needs a file for ${o.name}; I can't attach files. Run that one yourself.`);
        else if (o.type === T.BOOLEAN) {
            val = typeof raw === 'boolean' ? raw : /^(true|yes|y|1|on)$/i.test(String(raw)); show = val ? 'yes' : 'no';
        } else if (o.type === T.INTEGER || o.type === T.NUMBER) {
            val = Number(raw);
            if (!Number.isFinite(val) || (o.type === T.INTEGER && !Number.isInteger(val))) throw new UserError(`${o.name} must be a ${TYPE_NAME[o.type]}.`);
            if (o.min_value !== undefined && val < o.min_value) throw new UserError(`${o.name} must be at least ${o.min_value}.`);
            if (o.max_value !== undefined && val > o.max_value) throw new UserError(`${o.name} must be at most ${o.max_value}.`);
            show = String(val);
        } else if (o.type === T.USER || o.type === T.MENTIONABLE) {
            let m = null;
            try { m = await resolveUser(guild, raw); } catch (e) { if (o.type === T.USER) throw e; }
            if (m) { val = { member: m.id }; show = `@${m.displayName || m.user?.username}`; }
            else { const r = resolveRole(guild, raw); val = { role: r.id }; show = `@${r.name}`; }
        } else if (o.type === T.CHANNEL) {
            const c = await resolveChannel(guild, raw); val = { channel: c.id }; show = `#${c.name}`;
        } else if (o.type === T.ROLE) {
            const r = resolveRole(guild, raw); val = { role: r.id }; show = `@${r.name}`;
        } else { // text
            raw = String(raw);
            if (o.choices?.length) {
                const c = o.choices.find((x) => String(x.value).toLowerCase() === raw.toLowerCase() || x.name.toLowerCase() === raw.toLowerCase());
                if (!c) throw new UserError(`${o.name} must be one of: ${o.choices.map((x) => x.value).join(', ')}.`);
                val = String(c.value); show = c.name;
            } else if (o.autocomplete) {
                const p = await autocompletePick(ctx, o, raw, rawSoFar);
                if (typeof p === 'string') { val = p; show = p; } else { val = p.value; show = p.shown; }
            } else {
                if (o.max_length && raw.length > o.max_length) throw new UserError(`${o.name} can be at most ${o.max_length} characters.`);
                val = raw; show = clip(raw, 60);
            }
        }
        stored[o.name] = val;
        rawSoFar[o.name] = typeof val === 'object' ? Object.values(val)[0] : val;
        shown.push(`${o.name}: ${show}`);
    }
    return { command: name, group: spec.group, sub: spec.sub, values: stored, shown: `${pathOf(name, spec)}${shown.length ? ` · ${shown.join(' · ')}` : ''}` };
}

/** Stored values → the objects a command expects (fetched fresh, so they're current). */
async function liveValues(guild, values) {
    const out = {};
    for (const [k, v] of Object.entries(values || {})) {
        if (v && typeof v === 'object') {
            if (v.member) out[k] = (await guild.members.fetch(v.member)).user;
            else if (v.channel) out[k] = guild.channels.cache?.get(v.channel) || await guild.channels.fetch(v.channel);
            else if (v.role) out[k] = guild.roles.cache.get(v.role);
        } else out[k] = v;
    }
    return out;
}

const forms = new Map(); // key → { modal, at } — a command that opens a pop-up form gets a 📝 button instead
const FORM_MS = 60 * 60 * 1000;

/** Runs one prepared step as `userId`, posting what the command says in `channelId`. Returns { ok, line }. */
async function runStep(client, guildId, userId, channelId, step, n, total) {
    const guild = await guildOf(client, guildId);
    const member = await guild.members.fetch(userId);
    const channel = await client.channels.fetch(channelId);
    const values = await liveValues(guild, step.values);
    const i = makeInteraction({ client, guild, member, channel, commandName: step.command, group: step.group, sub: step.sub, values });
    await require('../interactionHandler').handleInteraction(client, i);
    const head = `▶️ ${total > 1 ? `${n}/${total} ` : ''}\`${clip(step.shown, 180)}\``;
    const replies = i.replies.filter(Boolean);
    let ok = !replies.some((r) => /^⚠️/.test(r.content || ''));
    if (i.modal) {
        const key = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        forms.set(key, { modal: i.modal, at: Date.now() });
        for (const [k, f] of forms) if (Date.now() - f.at > FORM_MS) forms.delete(k);
        await channel.send({ content: `${head}\n📝 This one opens a form. Press the button to fill it in.`, components: [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`ui:la:f:${key}`).setLabel('📝 Open the form').setStyle(ButtonStyle.Primary))], allowedMentions: { parse: [] } });
        return { ok: true, line: `${n}. ${step.shown} → 📝 needs a form (button posted)` };
    }
    if (!replies.length) await channel.send({ content: `${head}\n✅ Done.`, allowedMentions: { parse: [] } });
    for (const [k, r] of replies.entries()) {
        const { flags, ephemeral, fetchReply, ...p } = r; // eslint-disable-line no-unused-vars
        if (!p.content && !p.embeds?.length && !p.files?.length && !p.components?.length) continue;
        await channel.send({ ...p, content: k === 0 ? [head, p.content].filter(Boolean).join('\n').slice(0, 2000) : p.content, allowedMentions: { parse: [] } })
            .catch(async (e) => { ok = false; await channel.send({ content: `${head}\n⚠️ Couldn't show the result: ${clip(e.message, 200)}`, allowedMentions: { parse: [] } }).catch(() => {}); });
    }
    const first = replies.find((r) => r.content)?.content || replies.find((r) => r.embeds?.length)?.embeds?.[0]?.data?.title || 'done';
    return { ok, line: `${n}. ${ok ? '✅' : '⚠️'} ${clip(step.shown, 120)}${ok ? '' : ` → ${clip(first.replace(/^⚠️\s*/, ''), 150)}`}` };
}

function takeForm(key) {
    const f = forms.get(key);
    if (!f || Date.now() - f.at > FORM_MS) throw new UserError('That form expired. Ask /staffjimmy again, or run the command yourself.');
    return f.modal;
}

// ----------------------------------------------------------------------------- the database (read only)

const OWNER_ONLY = /\bai_usage\b|\bai_cap/i;
const BLOCKED = /\b(pg_read|pg_ls|pg_stat_file|lo_\w+|copy|dblink|pg_sleep|set_config|pg_terminate|pg_cancel)\b/i;

async function isOwner(client, guildId, userId) {
    try { return (await guildOf(client, guildId)).ownerId === userId; } catch (_) { return false; }
}

async function tables(client, guildId, userId) {
    const { rows } = await pool.query(
        `SELECT table_name AS t, string_agg(column_name || ' ' || data_type, ', ' ORDER BY ordinal_position) AS cols
         FROM information_schema.columns WHERE table_schema = 'public' GROUP BY table_name ORDER BY table_name`);
    const owner = await isOwner(client, guildId, userId);
    return rows.filter((r) => owner || !OWNER_ONLY.test(r.t)).map((r) => `${r.t}: ${owner ? r.cols : r.cols.split(', ').filter((c) => !OWNER_ONLY.test(c)).join(', ')}`).join('\n');
}

async function query(client, guildId, userId, sql) {
    const s = String(sql || '').trim().replace(/;\s*$/, '');
    if (!/^(select|with)\b/i.test(s)) throw new UserError('Only SELECT questions. Changes go through commands so staff confirm them.');
    if (s.includes(';')) throw new UserError('One query at a time.');
    if (BLOCKED.test(s)) throw new UserError('That function isn\'t allowed.');
    if (OWNER_ONLY.test(s) && !(await isOwner(client, guildId, userId))) throw new UserError('AI spending is only visible to the server owner.');
    const c = await pool.connect();
    try {
        await c.query('BEGIN READ ONLY');
        await c.query(`SET LOCAL statement_timeout = '5s'`);
        const r = await c.query(s);
        const rows = r.rows || [];
        if (!rows.length) return 'No rows.';
        const cols = Object.keys(rows[0]);
        const cell = (x) => (x === null || x === undefined ? '' : x instanceof Date ? x.toISOString().slice(0, 16).replace('T', ' ') : clip(typeof x === 'object' ? JSON.stringify(x) : x, 200).replace(/\n/g, ' '));
        return [`${rows.length} row(s)${rows.length > 80 ? ', first 80 shown' : ''}`, cols.join(' | '), ...rows.slice(0, 80).map((row) => cols.map((k) => cell(row[k])).join(' | '))].join('\n');
    } catch (e) {
        if (e instanceof UserError) throw e;
        throw new UserError(`Query error: ${clip(e.message, 300)}`);
    } finally {
        await c.query('ROLLBACK').catch(() => {});
        c.release();
    }
}

// ----------------------------------------------------------------------------- channels and messages

async function channelFor(client, guildId, userId, raw, perm = PermissionFlagsBits.ViewChannel) {
    const guild = await guildOf(client, guildId);
    const ch = await resolveChannel(guild, raw);
    if (!ch.isTextBased?.()) throw new UserError(`#${ch.name} isn't a text channel.`);
    const p = ch.permissionsFor?.(userId);
    if (p && !p.has(PermissionFlagsBits.ViewChannel)) throw new UserError(`You can't see #${ch.name}, so I won't use it for you.`);
    if (p && perm !== PermissionFlagsBits.ViewChannel && !p.has(perm)) throw new UserError(`You don't have permission to do that in #${ch.name}.`);
    return ch;
}

async function listChannels(client, guildId, userId) {
    const guild = await guildOf(client, guildId);
    const all = [...guild.channels.cache.values()].filter((c) => c.isTextBased?.() && !c.isThread?.() && (!c.permissionsFor || c.permissionsFor(userId)?.has(PermissionFlagsBits.ViewChannel)));
    return all.sort((a, b) => (a.parent?.position ?? -1) - (b.parent?.position ?? -1) || (a.position ?? 0) - (b.position ?? 0))
        .map((c) => `#${c.name} (${c.id})${c.parent ? ` in ${c.parent.name}` : ''}`).join('\n') || 'No text channels.';
}

async function readChannel(client, guildId, userId, raw, limit = 30) {
    const ch = await channelFor(client, guildId, userId, raw);
    const msgs = [...(await ch.messages.fetch({ limit: Math.min(100, Math.max(1, Number(limit) || 30)) })).values()].reverse();
    if (!msgs.length) return `#${ch.name} is empty.`;
    const botId = client.user?.id;
    let blank = 0, others = 0;
    const lines = msgs.map((m) => {
        if (m.author?.id !== botId) { others++; if (!m.content && !m.embeds?.length && !m.attachments?.size) blank++; }
        const extra = [m.embeds?.length ? `[embed: ${clip(m.embeds[0].title || m.embeds[0].description || '', 120)}]` : '', m.attachments?.size ? `[${m.attachments.size} file(s)]` : ''].filter(Boolean).join(' ');
        return `[${m.id}] ${m.member?.displayName || m.author?.username} (<@${m.author?.id}>)${m.author?.id === botId ? ' [this bot]' : ''} · ${new Date(m.createdTimestamp).toISOString().slice(0, 16).replace('T', ' ')}: ${clip(m.content, 500)} ${extra}`.trim();
    });
    const note = others && blank === others
        ? '\n\nNOTE: every message from people came back blank. Discord hides message text from bots until "Message Content Intent" is switched on: Discord Developer Portal → this app → Bot → Privileged Gateway Intents → Message Content Intent → Save. Tell staff that.'
        : '';
    return `#${ch.name}, last ${msgs.length} message(s), oldest first:\n${lines.join('\n')}${note}`;
}

async function prepareMessage(client, guildId, userId, kind, a) {
    if (kind === 'send') {
        const ch = await channelFor(client, guildId, userId, a.channel, PermissionFlagsBits.SendMessages);
        const text = String(a.text || '').trim();
        if (!text) throw new UserError('Nothing to post.');
        if (text.length > 2000) throw new UserError('Discord messages can be at most 2000 characters.');
        return { args: { channelId: ch.id, text }, summary: `Post in #${ch.name}: ${clip(text, 70)}` };
    }
    if (kind === 'edit') {
        const ch = await channelFor(client, guildId, userId, a.channel, PermissionFlagsBits.SendMessages);
        const m = await ch.messages.fetch(String(a.message_id)).catch(() => null);
        if (!m) throw new UserError(`No message ${a.message_id} in #${ch.name}.`);
        if (m.author?.id !== client.user?.id) throw new UserError('Discord only lets the bot edit its own messages.');
        const text = String(a.text || '').trim();
        if (!text || text.length > 2000) throw new UserError('The new text must be 1-2000 characters.');
        return { args: { channelId: ch.id, messageId: m.id, text }, summary: `Edit the bot's message in #${ch.name} to: ${clip(text, 60)}` };
    }
    if (kind === 'delete') {
        const ids = [...new Set((a.message_ids || []).map(String))].slice(0, 50);
        if (!ids.length) throw new UserError('Which messages?');
        const ch = await channelFor(client, guildId, userId, a.channel);
        const found = [];
        for (const id of ids) { const m = await ch.messages.fetch(id).catch(() => null); if (m) found.push(m); }
        if (!found.length) throw new UserError(`None of those messages are in #${ch.name}.`);
        const notMine = found.filter((m) => m.author?.id !== client.user?.id);
        if (notMine.length && !ch.permissionsFor?.(userId)?.has(PermissionFlagsBits.ManageMessages)) throw new UserError(`You can't delete other people's messages in #${ch.name}.`);
        const who = [...new Set(found.map((m) => m.member?.displayName || m.author?.username))].slice(0, 4).join(', ');
        return { args: { channelId: ch.id, messageIds: found.map((m) => m.id) }, summary: `Delete ${found.length} message(s) in #${ch.name} (by ${who})` };
    }
    throw new UserError('Unknown message action.');
}

/** ✅ for send / edit / delete. Re-checks the CONFIRMING staff member's permissions. */
async function runMessage(client, guildId, userId, kind, a) {
    const guild = await guildOf(client, guildId);
    const ch = guild.channels.cache?.get(a.channelId) || await guild.channels.fetch(a.channelId);
    const p = ch.permissionsFor?.(userId);
    const need = kind === 'send' || kind === 'edit' ? PermissionFlagsBits.SendMessages : PermissionFlagsBits.ViewChannel;
    if (p && (!p.has(PermissionFlagsBits.ViewChannel) || !p.has(need))) throw new UserError(`You don't have permission for that in #${ch.name}.`);
    if (kind === 'send') { const m = await ch.send({ content: a.text, allowedMentions: { parse: ['users', 'roles'] } }); return `✅ Posted in <#${ch.id}> (${m.url || m.id}).`; }
    if (kind === 'edit') { const m = await ch.messages.fetch(a.messageId); await m.edit({ content: a.text }); return `✅ Edited the message in <#${ch.id}>.`; }
    let n = 0;
    for (const id of a.messageIds) {
        const m = await ch.messages.fetch(id).catch(() => null);
        if (!m) continue;
        if (m.author?.id !== client.user?.id && p && !p.has(PermissionFlagsBits.ManageMessages)) continue;
        await m.delete().then(() => n++).catch(() => {});
    }
    return `✅ Deleted ${n} message(s) in <#${ch.id}>.${n < a.messageIds.length ? ` (${a.messageIds.length - n} were already gone or couldn't be deleted.)` : ''}`;
}

module.exports = {
    specs, listCommands, commandOptions, findSub, prepareStep, runStep, takeForm, makeInteraction,
    tables, query, listChannels, readChannel, prepareMessage, runMessage, MAX_STEPS
};
