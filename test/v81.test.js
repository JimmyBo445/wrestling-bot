// 4.9: @FNLW Guru: follow-ups, shortcut buttons, what did I miss, tale of the tape poster, promo drafts,
//      and member actions (sign up, moves requests with staff approval, screenshot reports with a confirm).
const assert = require('assert');
const f = require('./fixtures');
const { click, ids, text, sent, dms, client: mockClient } = require('./mock');
const { loadImage } = require('@napi-rs/canvas');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const BOT = '999';
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const ai = require('../src/utils/ai');
const A = require('../src/modules/ask');
const GU = require('../src/modules/guru');
const pids = (p) => (p.components || []).flatMap((r) => (r.toJSON ? r.toJSON() : r).components.map((c) => c.custom_id));
const flat = (p) => [p.content, ...(p.embeds || []).map((e) => { const j = e.toJSON ? e.toJSON() : e; return [j.title, j.author?.name, j.description, j.footer?.text].filter(Boolean).join('\n'); })].filter(Boolean).join('\n');

let calls = [];
let script = null;
ai.setTransport(async (body) => {
    calls.push(body);
    if (script) return script(body);
    return { content: [{ type: 'text', text: 'Jimmy says hi' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 10 } };
});
const say = (txt) => ({ content: [{ type: 'text', text: txt }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } });

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    await f.pool.query(`UPDATE guilds SET ai_enabled = true, pending_channel_id = 'pend1' WHERE guild_id = $1`, [G]).catch(async () => {
        await f.pool.query(`UPDATE guilds SET pending_channel_id = 'pend1' WHERE guild_id = $1`, [G]);
    });
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key';
    const cody = await f.makeChar(G, 'u1', 'Cody Rhodes', 'mens');
    const seth = await f.makeChar(G, 'u2', 'Seth Rollins', 'mens');
    const liv = await f.makeChar(G, 'u1', 'Liv Morgan', 'womens');
    const fenix = await f.makeChar(G, 'u1', 'Rey Fenix', 'luchaderpy').catch(() => null);
    await f.pool.query(`UPDATE characters SET finisher = 'Cross Rhodes', overall = 91 WHERE id = $1`, [cody]);
    const { logMatch } = require('../src/utils/matchService');
    await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [cody, seth], winnerIndex: 0, actor: 'admin1', overrideCooldown: true });

    await t('routes: the new member asks', async () => {
        assert.strictEqual(A.route('what did I miss').kind, 'missed');
        assert.strictEqual(A.route('catch me up').kind, 'missed');
        assert.strictEqual(A.route('help me write a promo about Seth').kind, 'promo');
        assert.deepStrictEqual(A.route('sign me up with Cody').args, ['cody']);
        assert.strictEqual(A.route('sign me up').kind, 'signup');
        assert.strictEqual(A.route('sign up for raw with liv').kind, 'signup');
        const m = A.route('request finishers for Cody: Cross Rhodes 2.0');
        assert.strictEqual(m.kind, 'movesreq'); assert.deepStrictEqual(m.args, ['Cody', 'finishers', 'Cross Rhodes 2.0']);
        assert.strictEqual(A.route('report this').kind, 'report');
        assert.strictEqual(A.route('who is the best wrestler ever').kind, 'ai');
    });

    await t('tale of the tape: h2h comes with a 1080x1350 poster of real stats', async () => {
        const d = await GU.tapeData(G, { id: cody, name: 'Cody Rhodes' }, { id: seth, name: 'Seth Rollins' });
        assert.deepStrictEqual([d.a.w, d.a.l, d.b.w, d.b.l], [1, 0, 0, 1]);
        assert.deepStrictEqual(d.h2h, { n: 1, a: 1, b: 0 });
        assert.strictEqual(d.a.finisher, 'Cross Rhodes');
        const p = await A.answer(G, 'u9', 'cody vs seth');
        assert.strictEqual(p.files?.length, 1, 'poster attached');
        const img = await loadImage(p.files[0].attachment);
        assert.deepStrictEqual([img.width, img.height], [1080, 1350]);
    });

    await t('sign up: only your own wrestler, onto the open sign-up of the right kind', async () => {
        await assert.rejects(GU.signUp(mockClient, G, 'u1', 'cody'), /no sign-up open/i);
        const { rows: [su] } = await f.pool.query(`INSERT INTO signups (guild_id, title, channel_id, created_by, kind) VALUES ($1,'RAW Week 9','ch1','admin1','main') RETURNING *`, [G]);
        await assert.rejects(GU.signUp(mockClient, G, 'u1', ''), /Which one/);
        await assert.rejects(GU.signUp(mockClient, G, 'u1', 'seth rollins'), /isn't one of your wrestlers/);
        const r = await A.answer(G, 'u1', 'sign me up with cody', { client: mockClient });
        assert.match(r.content, /Cody Rhodes\*\* is signed up for \*\*RAW Week 9/);
        assert.deepStrictEqual((await q(`SELECT character_id FROM signup_entries WHERE signup_id = $1`, [su.id])).map((x) => String(x.character_id)), [String(cody)]);
        assert.match((await GU.signUp(mockClient, G, 'u1', 'cody')).content, /already signed up/);
        if (fenix) await assert.rejects(GU.signUp(mockClient, G, 'u1', 'fenix'), /no LuchaDerpy sign-up open/i);
        assert.match((await GU.signUp(mockClient, G, 'u2', '')).content, /Seth Rollins/); // only one wrestler → no need to name him
    });

    await t('moves request: own wrestler only, staff approve with a button, member gets a DM', async () => {
        await assert.rejects(A.answer(G, 'u2', 'request finishers for Cody: Stolen Move', { client: mockClient }), /only request moves for your own/);
        const before = sent.length;
        const r = await A.answer(G, 'u1', 'request signatures for cody: Disaster Kick and Bionic Elbow', { client: mockClient });
        assert.match(r.content, /Sent to staff/);
        const req = (await q(`SELECT * FROM guru_requests WHERE guild_id = $1`, [G]))[0];
        assert.strictEqual(req.status, 'pending'); assert.strictEqual(req.payload.signatures, 'Disaster Kick, Bionic Elbow');
        const post = sent.slice(before).find((m) => JSON.stringify(m).includes(`ui:gr:mok:${req.id}`));
        assert.ok(post, 'approval post with buttons');
        let i = await click(`ui:gr:mok:${req.id}`, { admin: false, user: 'u1' });
        assert.match(text(i), /Only staff/);
        i = await click(`ui:gr:mok:${req.id}`, { admin: true, user: 'admin1' });
        assert.strictEqual((await q(`SELECT signatures FROM characters WHERE id = $1`, [cody]))[0].signatures, 'Disaster Kick, Bionic Elbow');
        assert.strictEqual((await q(`SELECT status FROM guru_requests WHERE id = $1`, [req.id]))[0].status, 'approved');
        assert.ok(dms.some((d) => d.id === 'u1' && /approved/.test(d.content)));
        // a second press does nothing new
        i = await click(`ui:gr:mok:${req.id}`, { admin: true, user: 'admin1' });
        const r2 = await A.answer(G, 'u1', 'request finisher for liv: Oblivion', { client: mockClient });
        const req2 = (await q(`SELECT * FROM guru_requests WHERE character_id = $1`, [liv]))[0];
        assert.strictEqual(req2.payload.finisher, 'Oblivion');
        await click(`ui:gr:mno:${req2.id}`, { admin: true, user: 'admin1' });
        assert.strictEqual((await q(`SELECT finisher FROM characters WHERE id = $1`, [liv]))[0].finisher || null, null);
        assert.ok(r2.content);
    });

    await t('screenshot report: reads the picture, asks the reporter to confirm, then it goes to staff', async () => {
        await f.pool.query(`INSERT INTO card_drafts (guild_id, brand, division, created_by) VALUES ($1,'raw','mens','admin1')`, [G]);
        const draft = (await q(`SELECT id FROM card_drafts WHERE guild_id = $1 ORDER BY id DESC LIMIT 1`, [G]))[0];
        await f.pool.query(`INSERT INTO card_draft_matches (draft_id, position, match_type, character_ids) VALUES ($1,1,'singles',$2)`, [draft.id, [cody, seth]]);
        const img = require('../src/utils/imageUrl');
        const real = img.downloadImage;
        img.downloadImage = async () => Buffer.from('fakepng');
        const R = require('../src/modules/reports');
        const m = (await R.reportable(G, 'u1'))[0];
        const code = R.outcomes(m)[0].code;
        await assert.rejects(A.answer(G, 'u1', 'report this', { client: mockClient }), /Attach the screenshot/);
        script = (body) => {
            const msg = body.messages[body.messages.length - 1];
            assert.ok(Array.isArray(msg.content) && msg.content[0].type === 'image', 'image sent to Claude');
            return say(`{"match": 1, "code": "${code}", "finish": "pinfall", "score": "", "confidence": "high", "why": "Cody winner screen"}`);
        };
        const p = await A.answer(G, 'u1', 'report this', { client: mockClient, image: { url: 'https://cdn/x.png', name: 'x.png', contentType: 'image/png' } });
        script = null;
        assert.match(flat(p), /Is this right\?/);
        const tk = pids(p).find((x) => x.startsWith('ui:gr:rp:')).split(':')[3];
        let i = await click(`ui:gr:rp:${tk}`, { admin: false, user: 'u2' });
        assert.match(text(i), /Only the person who sent/);
        i = await click(`ui:gr:rp:${tk}`, { admin: false, user: 'u1' });
        const rep = await q(`SELECT * FROM match_reports WHERE guild_id = $1`, [G]);
        assert.strictEqual(rep.length, 1); assert.strictEqual(rep[0].status, 'pending');
        assert.strictEqual(String(rep[0].reporter), 'u1');
        i = await click(`ui:gr:rp:${tk}`, { admin: false, user: 'u1' });
        assert.match(text(i), /expired/);
        // unreadable picture → points to the buttons
        script = () => say('{"match": 0, "why": "that is a menu screen"}');
        const p2 = await A.answer(G, 'u2', 'report my match', { client: mockClient, image: { url: 'https://cdn/y.png', name: 'y.png' } });
        script = null;
        assert.match(p2.content, /couldn't match that screenshot/);
        img.downloadImage = real;
    });

    await t('promo draft: written as your wrestler, about the one you named, never posted', async () => {
        calls = [];
        script = () => say('I am the American Nightmare and Seth knows it.');
        const p = await A.answer(G, 'u1', 'help me write a promo about seth for cody');
        script = null;
        assert.match(flat(p), /Promo draft for Cody Rhodes vs Seth Rollins/);
        assert.match(flat(p), /American Nightmare/);
        assert.ok(pids(p).includes('ui:mo:p'));
        assert.match(JSON.stringify(calls[0]), /Seth Rollins/);
        assert.strictEqual((await q(`SELECT COUNT(*)::int AS n FROM promos`).catch(() => [{ n: 0 }]))[0].n, 0);
        await assert.rejects(A.answer(G, 'u7', 'help me with a promo'), /need a wrestler first/);
    });

    await t('what did I miss: uses when you were last around, and your own matches first', async () => {
        await f.pool.query(`INSERT INTO member_activity (guild_id, user_id, last_seen) VALUES ($1,'u2', now() - interval '3 days') ON CONFLICT (guild_id, user_id) DO UPDATE SET last_seen = EXCLUDED.last_seen`, [G]);
        calls = [];
        script = () => say('Cody beat Seth while you were gone.');
        const p = await A.answer(G, 'u2', 'what did I miss');
        script = null;
        assert.match(flat(p), /What you missed · last 3 days/);
        assert.match(JSON.stringify(calls[0].messages), /Seth Rollins/);
        await GU.touch(G, 'u8');
        assert.ok(Date.now() - (await GU.lastSeen(G, 'u8')).getTime() < 60000);
    });

    await t('follow-ups: a reply to the bot carries the thread; shortcut buttons come back', async () => {
        calls = [];
        let step = 0;
        script = (body) => {
            step++;
            if (step === 1) return { content: [{ type: 'tool_use', id: 't1', name: 'add_button', input: { screen: 'report_match' } }], stop_reason: 'tool_use', usage: { input_tokens: 5, output_tokens: 5 } };
            return say('Hit the button below, champ.');
        };
        const prev = { id: 'm1', author: { id: BOT }, content: '', embeds: [{ description: 'Cody is 1-0.' }], reference: { messageId: 'm0' },
            fetchReference: async () => ({ id: 'm0', author: { id: 'u1' }, content: `<@${BOT}> how is cody doing`, reference: null }) };
        const replies = [];
        const msg = { guildId: G, webhookId: null, content: 'how do I report his next match', author: { id: 'u1', bot: false },
            guild: { members: { me: { roles: { botRole: { id: '555' } } } } }, mentions: { has: () => false, users: new Map(), roles: new Map() },
            attachments: new Map(), channel: { sendTyping: async () => {} }, reference: { messageId: 'm1' }, fetchReference: async () => prev,
            reply: async (x) => { replies.push(x); return x; }, react: async () => {} };
        await A.onMessage({ user: { id: BOT } }, msg);
        script = null;
        assert.strictEqual(replies.length, 1, 'answered without a ping because it replied to the bot');
        const sentMsgs = calls[0].messages;
        assert.strictEqual(sentMsgs[0].role, 'user'); assert.match(sentMsgs[0].content, /how is cody doing/);
        assert.strictEqual(sentMsgs[1].role, 'assistant'); assert.match(sentMsgs[1].content, /Cody is 1-0/);
        assert.match(sentMsgs[2].content, /how do I report his next match/);
        assert.ok(pids(replies[0]).includes('ui:rp:h'), 'shortcut button');
        // a reply to someone else is ignored
        const other = { ...msg, fetchReference: async () => ({ author: { id: 'u5' } }) };
        replies.length = 0;
        await A.onMessage({ user: { id: BOT } }, other);
        assert.strictEqual(replies.length, 0);
    });

    await t('members still cannot run staff things through @FNLW', async () => {
        assert.ok(!A.ASK_TOOLS_ALLOWED.includes('query_database'));
        assert.ok(!A.ASK_TOOLS_ALLOWED.includes('browse_screens'));
        const tools = JSON.stringify(calls.length ? calls[0].tools : []);
        assert.ok(!/propose_/.test(tools));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
