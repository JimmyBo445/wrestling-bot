// 4.1.0: tidier screens. Home in 3 grouped rows, one staff hub, grouped AI screen, grouped wrestler buttons.
const assert = require('assert');
const f = require('./fixtures');
const { click, text, ids, lastPayload } = require('./mock');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const ADM = { admin: true, user: 'admin1' };
const priv = (o) => ({ ...o, private: true });
const rowsOf = (i) => lastPayload(i).components.map((r) => (r.toJSON ? r.toJSON() : r).components.map((c) => c.custom_id));

(async () => {
    await f.resetDb();
    await f.ensureGuild('g1');
    const W0 = String(await f.makeChar('g1', 'p0', 'W0', 'mens'));
    await f.makeChar('g1', 'p1', 'W1', 'mens');
    await f.pool.query(`insert into teams (guild_id, name, division, created_by) values ('g1','Duo','mens','x')`);
    await f.pool.query(`insert into team_members (team_id, character_id) select id, $1 from teams`, [W0]);

    await t('Home: shows / you / the league rows; staff get one 🛠 Staff button', async () => {
        let i = await click('ui:h:home', priv({ admin: false, user: 'p0' }));
        const r = rowsOf(i);
        assert.deepStrictEqual(r[0], ['ui:h:champs', 'ui:h:show', 'ui:h:results', 'ui:cu:h', 'ui:h:tourn']);
        assert.deepStrictEqual(r[1], ['ui:h:mine', 'ui:mb:o', 'ui:h:contract', 'ui:h:legacy', 'ui:h:help']);
        assert.deepStrictEqual(r[2], ['ui:h:roster', 'ui:h:stand', 'ui:h:stats', 'ui:h:teams', 'ui:h:feuds']);
        assert.strictEqual(r.length, 3);
        assert.match(text(i), /🗓 \*\*Shows\*\*[\s\S]*🙋 \*\*You\*\*[\s\S]*🏟 \*\*The league\*\*/);
        i = await click('ui:h:home', priv(ADM));
        assert.deepStrictEqual(rowsOf(i)[3], ['ui:h:staff']);
    });

    await t('one staff hub: 🛠 Staff and the old Admin panel button show the same screen', async () => {
        const a = await click('ui:h:staff', priv(ADM));
        const b = await click('ui:ad:h', priv(ADM));
        assert.deepStrictEqual(rowsOf(a), rowsOf(b));
        const r = rowsOf(a);
        assert.deepStrictEqual(r[0], ['ui:h:pending', 'ui:rr:list', 'ui:uf:h', 'ui:bk:h', 'ui:h:watch']);
        assert.deepStrictEqual(r[1], ['ui:h:card:raw', 'ui:h:card:smackdown', 'ui:h:card:luchaderpy', 'ui:ai:h', 'ui:ad:nl']);
        assert.ok(r[2].includes('ui:ch:h') && r[2].includes('ui:ad:st'));
        assert.ok(r[3].includes('ui:ad:au') && r[3].includes('ui:ad:dt'));
        assert.ok(r[4].includes('ui:h:home'));
        const all = r.flat();
        assert.strictEqual(new Set(all).size, all.length, 'no duplicates');
        const p = await click('ui:ad:h', priv({ admin: false, user: 'p1' }));
        assert.match(text(p), /admin|staff|permission/i);
    });

    await t('AI screen: post / talent / gossip rows, then settings', async () => {
        const i = await click('ui:ai:h', priv(ADM));
        const r = rowsOf(i);
        assert.deepStrictEqual(r[0], ['ui:ai:say', 'ui:ai:news', 'ui:ai:seg', 'ui:ai:wk']);
        assert.deepStrictEqual(r[1], ['ui:ai:iv', 'ui:ai:ct', 'ui:ai:hot', 'ui:ai:ts']);
        assert.deepStrictEqual(r[2], ['ui:ai:tip', 'ui:ai:tips', 'ui:ai:dirt', 'ui:ai:mb']);
        assert.ok(r[3].includes('ui:ai:set') && r[3].includes('ui:ad:h'));
    });

    await t('My Wrestlers: look / edit / do / roster rows, and 🏠 Home still there', async () => {
        const i = await click('ui:h:mine', priv({ admin: false, user: 'p0' }));
        const r = rowsOf(i);
        assert.strictEqual(r.length, 5);
        assert.deepStrictEqual(r[1], [`ui:w:p:${W0}`, `ui:w:s:${W0}`, `ui:w:t:${W0}`, `ui:k:v:${W0}`]);
        assert.deepStrictEqual(r[2], [`ui:mw:e:${W0}`, `ui:mw:s:${W0}`, `ui:mw:p:${W0}`]);
        assert.deepStrictEqual(r[3].slice(0, 2), [`ui:so:n:${W0}`, `ui:so:g:${W0}`]);
        assert.ok(r[4].includes(`ui:sw:o:${W0}`) && r[4].includes('ui:h:home'), r[4].join(' '));
        const o = await click('ui:h:mine', priv({ admin: false, user: 'p9' }));
        assert.ok(ids(o).includes('ui:h:home'));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await f.pool.end();
    process.exit();
})();
