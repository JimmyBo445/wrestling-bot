// 4.2.1: slow AI buttons show "⏳ Working on it…" right away; an empty AI answer is retried once; /liljimmy's wrestler list works.
const assert = require('assert');
const f = require('./fixtures');
const { click, text, client, lastPayload } = require('./mock');
const ai = require('../src/utils/ai');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const ADM = { admin: true, user: 'admin1' };
const priv = (o) => ({ ...o, private: true });
let delay = 0, empties = 0, calls = 0;
ai.setTransport(async () => {
    calls++;
    await new Promise((r) => setTimeout(r, delay));
    if (empties > 0) { empties--; return { content: [], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 0 } }; }
    return { content: [{ type: 'text', text: '👀 A big name is unhappy.\n\n🔥 Word is a debut is coming.' }], usage: { input_tokens: 100, output_tokens: 50 } };
});
ai.setClient(client);

(async () => {
    await f.resetDb();
    await f.ensureGuild('g1');
    await f.makeChar('g1', 'p0', 'W0');
    await f.pool.query(`update guilds set admin_channel_id='staffchan', ai_dirt_channel_id='dirtchan' where guild_id='g1'`);
    await f.pool.query(`insert into ai_dirt_tips (guild_id, body, named, created_by) values ('g1','W0 wants out','no','admin1')`);

    await t('📰 Write the Dirtsheets now: a "working" note shows while the AI writes, then the draft', async () => {
        delay = 2200;
        const i = await click('ui:ai:dirt', priv(ADM));
        const edits = i.responses.filter((r) => r.type === 'edit').map((r) => r.p);
        assert.ok(edits.length >= 2, `edits: ${edits.length}`);
        assert.match(edits[0].content, /⏳ Working on it/);
        assert.deepStrictEqual(edits[0].components, [], 'no buttons to double-click while it works');
        assert.match(text({ responses: [{ p: lastPayload(i) }] }), /A big name is unhappy/);
    });

    await t('fast screens don\'t flash the note', async () => {
        delay = 0;
        const i = await click('ui:ai:tips', priv(ADM));
        assert.ok(!i.responses.some((r) => /Working on it/.test(r.p?.content || '')));
    });

    await t('draft 🔄 retry also shows the note while it rewrites', async () => {
        delay = 2200;
        const d = (await f.pool.query(`select id from ai_drafts order by id desc limit 1`)).rows[0].id;
        const i = await click(`ui:aid:r:${d}`, priv(ADM));
        assert.match(i.responses.find((r) => r.type === 'edit').p.content, /⏳ Working on it/);
        assert.match(lastPayload(i).content || '', /new version/);
    });

    await t('an empty AI answer is retried once quietly; two in a row explain it', async () => {
        delay = 0; empties = 1; calls = 0;
        const txt = await ai.write({ guildId: 'g1', feature: 't', system: 's', prompt: 'p' });
        assert.match(txt, /big name/);
        assert.strictEqual(calls, 2);
        empties = 2;
        await assert.rejects(() => ai.write({ guildId: 'g1', feature: 't', system: 's', prompt: 'p' }), /came back empty/);
    });

    await t('/liljimmy find_wrestlers works (no username column)', async () => {
        const out = await require('../src/utils/aiAssistant').readTool('g1', 'find_wrestlers', {});
        assert.match(out, /W0 · Men's · player <@p0> · 0-0/);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await f.pool.end();
    process.exit();
})();
