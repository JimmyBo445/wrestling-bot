// 3.24.0: ⚡ staff tools can post right away; 🗑 Take it down.
const assert = require('assert');
const f = require('./fixtures');
const { click, text, ids, sent, client, deleted } = require('./mock');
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
ai.setTransport(async (body) => ({ content: [{ type: 'text', text: /mailbag/.test(body.messages[0].content) ? 'Answer!' : 'Hear ye, hear ye!' }], usage: { input_tokens: 100, output_tokens: 50 } }));
ai.setClient(client);

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    await f.pool.query(`update guilds set admin_channel_id='staffchan', ai_gm_channel_id='gmchan', ai_dirt_channel_id='dirtchan' where guild_id=$1`, [G]);

    await t('off by default: a draft first', async () => {
        const n = sent.length;
        const i = await click('ui:aim:say', priv({ ...ADM, fields: { what: 'Big show Friday' } }));
        assert.match(text(i), /Here's the draft/);
        assert.ok(!sent.slice(n).some((m) => m.channelId === 'gmchan'));
    });

    await t('⚡ switch in settings; then Lil Jimmy says / Breaking news / mailbag post right away', async () => {
        let i = await click('ui:ai:set', priv(ADM));
        assert.ok(ids(i).includes('ui:ai:now'));
        i = await click('ui:ai:now', priv(ADM));
        assert.match(text(i), /⚡ \*\*On:\*\*/);
        let n = sent.length;
        i = await click('ui:aim:say', priv({ ...ADM, fields: { what: 'Big show Friday' } }));
        assert.match(text(i), /Posted right away in <#gmchan>/);
        assert.ok(sent.slice(n).some((m) => m.channelId === 'gmchan'));
        const d = (await q(`select * from ai_drafts order by id desc limit 1`))[0];
        assert.strictEqual(d.status, 'posted');
        assert.ok(ids(i).includes(`ui:aid:del:${d.id}`));
        n = sent.length;
        i = await click('ui:aim:news', priv({ ...ADM, fields: { what: 'Someone got hurt' } }));
        assert.match(text(i), /Posted right away/);
        await f.pool.query(`insert into ai_mailbag (guild_id, user_discord_id, question) values ($1,'p5','When is my shot?')`, [G]);
        const mid = (await q(`select id from ai_mailbag`))[0].id;
        i = await click('ui:ai:mbs', priv({ ...ADM, values: [String(mid)] }));
        assert.match(text(i), /Posted right away/);
        assert.strictEqual((await q(`select status from ai_mailbag where id=$1`, [mid]))[0].status, 'answered');
        i = await click('ui:ai:h', priv(ADM));
        assert.match(text(i), /Your tools post right away/);
    });

    await t('🗑 Take it down deletes the post', async () => {
        const d = (await q(`select * from ai_drafts where kind='announce' and status='posted' order by id desc limit 1`))[0];
        const before = deleted.length;
        const i = await click(`ui:aid:del:${d.id}`, priv(ADM));
        assert.match(text(i), /Taken down/);
        assert.strictEqual(deleted.length, before + 1);
        assert.strictEqual((await q(`select status from ai_drafts where id=$1`, [d.id]))[0].status, 'removed');
        const p = await click(`ui:aid:del:${d.id}`, priv({ admin: false, user: 'p1' }));
        assert.match(text(p), /admin|staff|permission/i);
    });

    await t('no channel: falls back to a draft', async () => {
        await f.pool.query(`update guilds set ai_gm_channel_id=null where guild_id=$1`, [G]);
        const i = await click('ui:aim:say', priv({ ...ADM, fields: { what: 'x' } }));
        assert.match(text(i), /Couldn't post it right away/);
        assert.strictEqual((await q(`select status from ai_drafts order by id desc limit 1`))[0].status, 'pending');
    });

    await t('automatic drafts still wait for staff', async () => {
        await f.pool.query(`update guilds set ai_gm_channel_id='gmchan' where guild_id=$1`, [G]);
        const n = sent.length;
        await require('../src/utils/aiDrafts').sendToStaff(G, { kind: 'card', facts: 'card' });
        assert.ok(sent.slice(n).some((m) => m.channelId === 'staffchan'));
        assert.ok(!sent.slice(n).some((m) => m.channelId === 'gmchan'));
        assert.strictEqual((await q(`select status from ai_drafts order by id desc limit 1`))[0].status, 'pending');
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await f.pool.end();
    process.exit();
})();
