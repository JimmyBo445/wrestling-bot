// 3.22: talking to Claude (Anthropic's API) for the AI features.
//
// Setup on Railway: add the variable ANTHROPIC_API_KEY (from console.anthropic.com). Optional: AI_MODEL.
// Every call is counted in ai_usage with what it cost. When a server reaches its monthly cap
// (guilds.ai_cap_usd, $15 by default) the AI features pause until the 1st of next month;
// everything else in the bot keeps working.

const { pool } = require('../db/pool');
const { UserError } = require('./errors');

const DEFAULT_MODEL = 'claude-sonnet-5-5';
// US dollars per million tokens (input, output). Unknown models are priced like Sonnet to stay safe.
const PRICES = {
    'claude-sonnet-5-5': [2, 10],
    'claude-haiku-5-5': [0.10, 0.50],
    'claude-opus-5-5': [4, 20]
};

const model = () => process.env.AI_MODEL || DEFAULT_MODEL;
const configured = () => Boolean(process.env.ANTHROPIC_API_KEY) || Boolean(transport);

/** The Discord client, so AI drafts can post from anywhere (set once at startup). */
let discordClient = null;
const setClient = (c) => { discordClient = c; };
const getClient = () => discordClient;

/** Tests swap the network call for a fake one. */
let transport = null;
const setTransport = (fn) => { transport = fn; };

function costOf(m, usage) {
    const [i, o] = PRICES[m] || PRICES[DEFAULT_MODEL];
    return ((usage.input_tokens || 0) * i + (usage.output_tokens || 0) * o) / 1e6;
}

/** What this server has spent this calendar month (UTC), and its cap. */
async function spend(guildId) {
    const { rows } = await pool.query(
        `SELECT COALESCE(SUM(cost_usd), 0)::float AS spent, COUNT(*)::int AS calls FROM ai_usage
         WHERE guild_id = $1 AND created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`, [guildId]);
    const { rows: g } = await pool.query(`SELECT ai_cap_usd::float AS cap, ai_paused FROM guilds WHERE guild_id = $1`, [guildId]);
    return { spent: rows[0].spent, calls: rows[0].calls, cap: g[0]?.cap ?? 15, paused: Boolean(g[0]?.ai_paused) };
}

/** Throws a friendly error when the AI can't be used right now. */
async function requireReady(guildId) {
    if (!configured()) throw new UserError('The AI features aren\'t set up yet. The bot owner needs to add an **ANTHROPIC_API_KEY** on Railway.');
    const s = await spend(guildId);
    if (s.paused) throw new UserError('Staff have paused the AI features. (🛠 Staff → 🤖 AI & Lil Jimmy)');
    if (s.spent >= s.cap) throw new UserError('The AI features have used this month\'s budget, so they\'re resting until the 1st. Everything else still works.');
    return s;
}

/** True when AI can run (used by automatic drafts, which should quietly do nothing otherwise). */
async function ready(guildId) {
    try { await requireReady(guildId); return true; } catch (_) { return false; }
}

/**
 * Asks Claude for text. Returns the text. Counts the cost.
 * @param {object} o { guildId, feature, system, prompt, maxTokens, userId }
 */
async function write(o) {
    // 4.2.1: an empty answer happens now and then; quietly ask once more before giving up
    try { return await writeOnce(o); } catch (e) {
        if (!(e instanceof UserError) || !e.empty) throw e;
        return writeOnce(o);
    }
}

async function writeOnce({ guildId, feature, system, prompt, maxTokens = 600, userId = null }) {
    await requireReady(guildId);
    const m = model();
    const body = { model: m, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] };
    let data;
    if (transport) data = await transport(body);
    else {
        let res;
        try {
            res = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(60000)
            });
        } catch (e) {
            throw new UserError('I couldn\'t reach the AI just now. Try again in a minute.');
        }
        data = await res.json().catch(() => ({}));
        if (!res.ok) {
            console.error('AI error:', res.status, JSON.stringify(data).slice(0, 300));
            if (res.status === 401) throw new UserError('The AI key on Railway isn\'t working (ANTHROPIC_API_KEY). Check it was copied in full.');
            if (res.status === 429 || res.status === 529) throw new UserError('The AI is busy right now. Try again in a minute.');
            throw new UserError('The AI had a problem with that one. Try again in a minute.');
        }
    }
    const usage = data.usage || {};
    await pool.query(
        `INSERT INTO ai_usage (guild_id, feature, user_discord_id, model, input_tokens, output_tokens, cost_usd) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [guildId, feature, userId, m, usage.input_tokens || 0, usage.output_tokens || 0, costOf(m, usage)]);
    const text = (data.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    if (!text) {
        console.error(`AI came back empty (${feature}): stop_reason=${data.stop_reason}, blocks=${(data.content || []).map((b) => b.type).join(',') || 'none'}, out=${usage.output_tokens}`);
        const e = new UserError('The AI came back empty that time. Try again.');
        e.empty = true;
        throw e;
    }
    return text;
}

/**
 * 4.0: one turn of a tool-using conversation (for /staffjimmy). Returns Claude's raw reply { content, stop_reason }.
 */
async function chat({ guildId, feature, system, messages, tools, maxTokens = 1200, userId = null }) {
    await requireReady(guildId);
    const m = model();
    const body = { model: m, max_tokens: maxTokens, system, messages, tools };
    let data;
    if (transport) data = await transport(body);
    else {
        let res;
        try {
            res = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
                body: JSON.stringify(body),
                signal: AbortSignal.timeout(90000)
            });
        } catch (e) {
            throw new UserError('I couldn\'t reach the AI just now. Try again in a minute.');
        }
        data = await res.json().catch(() => ({}));
        if (!res.ok) {
            console.error('AI error:', res.status, JSON.stringify(data).slice(0, 300));
            if (res.status === 401) throw new UserError('The AI key on Railway isn\'t working (ANTHROPIC_API_KEY).');
            if (res.status === 429 || res.status === 529) throw new UserError('The AI is busy right now. Try again in a minute.');
            throw new UserError('The AI had a problem with that one. Try again in a minute.');
        }
    }
    const usage = data.usage || {};
    await pool.query(
        `INSERT INTO ai_usage (guild_id, feature, user_discord_id, model, input_tokens, output_tokens, cost_usd) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [guildId, feature, userId, m, usage.input_tokens || 0, usage.output_tokens || 0, costOf(m, usage)]);
    return { content: data.content || [], stop_reason: data.stop_reason || 'end_turn' };
}

/** How many times this person used a feature today (UTC), for per-person limits. */
async function usedToday(guildId, userId, feature) {
    const { rows } = await pool.query(
        `SELECT COUNT(*)::int AS n FROM ai_usage WHERE guild_id = $1 AND user_discord_id = $2 AND feature = $3 AND created_at >= now() - interval '1 day'`,
        [guildId, userId, feature]);
    return rows[0].n;
}

module.exports = { write, chat, spend, ready, requireReady, usedToday, setClient, getClient, setTransport, configured, model, costOf, PRICES };
