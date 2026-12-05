// 3.25.0: cut single rumors from a Dirtsheets draft; delete planted rumors that are waiting.
const assert = require('assert');
const f = require('./fixtures');
const { click, text, ids, sent, client, lastPayload } = require('./mock');
const ai = require('../src/utils/ai');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const ADM = { admin: true, user: 'admin1' };
const priv = (o) => ({ ...o, private: true });
const G = 'g1';
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const COLUMN = '👀 Sources say a certain champion is nervous.\n\n🔥 Word backstage: a big name is coming to LuchaDerpy.\n\n💸 We are hearing **someone** wants a raise.';
ai.setTransport(async () => ({ content: [{ type: 'text', text: COLUMN }], usage: { input_tokens: 100, output_tokens: 50 } }));
ai.setClient(client);

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    await f.pool.query(`update guilds set admin_channel_id='staffchan', ai_dirt_channel_id='dirtchan' where guild_id=$1`, [G]);

    await t('🗂 waiting rumors: list and delete before they\'re used', async () => {
        await click('ui:aim:tip', priv({ ...ADM, fields: { rumor: 'Keep this one', named: 'no' } }));
        await click('ui:aim:tip', priv({ ...ADM, fields: { rumor: 'Delete this one', named: 'yes' } }));
        let i = await click('ui:ai:h', priv(ADM));
        assert.ok(ids(i).includes('ui:ai:tips'));
        i = await click('ui:ai:tips', priv(ADM));
        assert.match(text(i), /Keep this one · _hint only_/);
        assert.match(text(i), /Delete this one · _names named_/);
        const del = (await q(`select id from ai_dirt_tips where body='Delete this one'`))[0].id;
        i = await click('ui:ai:tipdel', priv({ ...ADM, values: [String(del)] }));
        assert.match(text(i), /Deleted 1 rumor/);
        assert.deepStrictEqual((await q(`select body from ai_dirt_tips`)).map((r) => r.body), ['Keep this one']);
        const p = await click('ui:ai:tips', priv({ admin: false, user: 'p1' }));
        assert.match(text(p), /admin|staff|permission/i);
    });

    await t('🗑 cut single rumors from a draft; the rest stays word for word', async () => {
        let i = await click('ui:ai:dirt', priv(ADM));
        const d = (await q(`select * from ai_drafts order by id desc limit 1`))[0];
        assert.ok(ids(i).includes(`ui:aid:cut:${d.id}`), ids(i).join(' '));
        const opts = JSON.stringify(lastPayload(i).components);
        assert.match(opts, /1\. 👀 Sources say/);
        assert.match(opts, /3\. 💸 We are hearing someone wants a raise/);
        i = await click(`ui:aid:cut:${d.id}`, priv({ ...ADM, values: ['1'] }));
        assert.match(text(i), /Cut 1 rumor/);
        const body = (await q(`select body from ai_drafts where id=$1`, [d.id]))[0].body;
        assert.strictEqual(body, '👀 Sources say a certain champion is nervous.\n\n💸 We are hearing **someone** wants a raise.');
        i = await click(`ui:aid:cut:${d.id}`, priv({ ...ADM, values: ['0', '1'] }));
        assert.match(text(i), /cut everything/);
        const n = sent.length;
        await click(`ui:aid:p:${d.id}`, priv(ADM));
        const m = sent.slice(n).find((x) => x.channelId === 'dirtchan');
        assert.doesNotMatch(m.payload.embeds[0].data.description, /LuchaDerpy/);
        assert.strictEqual((await q(`select count(*)::int n from ai_dirt_tips where used_draft_id is null`))[0].n, 0, 'the kept rumor was used');
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await f.pool.end();
    process.exit();
})();
