// 4.6.1: /dreammatch — draw any match, #ANDNEW, #ANDSTILL or #1 CONTENDER graphic. Nothing is booked or recorded.
const assert = require('assert');
const f = require('./fixtures');
const { run, auto } = require('./mock');
const { loadImage } = require('@napi-rs/canvas');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const P = { admin: false, user: 'u9' }; // anyone can use it
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const said = (i) => i.responses.map((r) => r.p?.content || '').join('\n');
const fileOf = (i) => i.responses.flatMap((r) => r.p?.files || [])[0];
const sizeOf = async (i) => { const a = fileOf(i); const im = await loadImage(a.attachment); return [im.width, im.height]; };

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    const cody = await f.makeChar(G, 'u1', 'Cody Rhodes', 'mens');
    const seth = await f.makeChar(G, 'u2', 'Seth Rollins', 'mens');
    const jey = await f.makeChar(G, 'u3', 'Jey Uso', 'mens');
    const jimmy = await f.makeChar(G, 'u4', 'Jimmy Uso', 'mens');
    const before = async () => ({ m: (await q(`SELECT count(*)::int n FROM matches`))[0].n, r: (await q(`SELECT count(*)::int n FROM title_reigns`))[0].n, c: (await q(`SELECT count(*)::int n FROM card_draft_matches`))[0].n });
    const start = await before();

    await t('match: roster wrestlers vs a typed legend, any title, typed stipulation, main event → one card panel', async () => {
        const i = await run('dreammatch', 'match', { type: 'singles', show: 'raw', wrestler1: cody, wrestler2: 'name:Stone Cold Steve Austin', title: 'Undisputed Universe Title', stipulation: 'Hell in a Cell', main_event: true }, P);
        assert.match(said(i), /Dream match:\*\* Cody Rhodes vs Stone Cold Steve Austin for the Undisputed Universe Title \(Hell in a Cell\)/);
        assert.match(said(i), /nothing was booked/);
        assert.deepStrictEqual(await sizeOf(i), [1080, 470]);
    });

    await t('tag match: a registered team shows by its team name; 6-way and handicap work; SmackDown and LuchaDerpy colours', async () => {
        const { rows: [team] } = await f.pool.query(`INSERT INTO teams (guild_id, name, division, created_by) VALUES ($1, 'The Usos', 'mens', 'admin1') RETURNING id`, [G]);
        for (const c of [jey, jimmy]) await f.pool.query(`INSERT INTO team_members (team_id, character_id) VALUES ($1,$2)`, [team.id, c]);
        let i = await run('dreammatch', 'match', { type: 'tag', show: 'smackdown', wrestler1: jey, wrestler2: jimmy, wrestler3: cody, wrestler4: seth }, P);
        assert.match(said(i), /The Usos vs Cody Rhodes & Seth Rollins/);
        assert.ok(fileOf(i));
        i = await run('dreammatch', 'match', { type: 'six', show: 'luchaderpy', wrestler1: cody, wrestler2: seth, wrestler3: jey, wrestler4: jimmy, wrestler5: 'Rey Mysterio', wrestler6: 'name:Eddie Guerrero' }, P);
        assert.match(said(i), /Cody Rhodes vs Seth Rollins vs Jey Uso vs Jimmy Uso vs Rey Mysterio vs Eddie Guerrero/);
        i = await run('dreammatch', 'match', { type: 'handicap', show: 'raw', wrestler1: jey, wrestler2: jimmy, wrestler3: cody }, P);
        assert.match(said(i), /The Usos vs Cody Rhodes/);
    });

    await t('wrong number of wrestlers says how many are needed', async () => {
        let i = await run('dreammatch', 'match', { type: 'fatal4', show: 'raw', wrestler1: cody, wrestler2: seth }, P);
        assert.match(said(i) + JSON.stringify(i.responses), /needs 4 wrestlers/);
        i = await run('dreammatch', 'match', { type: 'singles', show: 'raw', wrestler1: cody, wrestler2: seth, wrestler3: jey }, P);
        assert.match(said(i) + JSON.stringify(i.responses), /Leave the extra/);
    });

    await t('#ANDNEW / #ANDSTILL / #1 CONTENDER for anyone: real title or typed, tag partners, team name, PLE colours', async () => {
        const IC = await f.titleId(G, 'Intercontinental Championship');
        let i = await run('dreammatch', 'andnew', { wrestler: seth, title: IC, show: 'ple', event: 'WrestleMania' }, P);
        assert.match(said(i), /Dream #ANDNEW:\*\* Seth Rollins, Intercontinental Championship/);
        assert.deepStrictEqual(await sizeOf(i), [1080, 1350]);
        i = await run('dreammatch', 'andstill', { wrestler: jey, partner: jimmy, title: 'World Tag Team Championship' }, P);
        assert.match(said(i), /Dream #ANDSTILL:\*\* The Usos, World Tag Team Championship/, 'registered team name');
        i = await run('dreammatch', 'andstill', { wrestler: cody, partner: 'name:Dusty Rhodes', title: 'Tag Titles', team_name: 'The American Dreams' }, P);
        assert.match(said(i), /The American Dreams/);
        i = await run('dreammatch', 'contender', { wrestler: 'name:The Rock', title: 'WWE Championship', private: true }, P);
        assert.match(said(i), /Dream #1 CONTENDER:\*\* The Rock for the WWE Championship/);
        assert.ok(i.ephemeral, 'private');
    });

    await t('autocomplete: roster wrestlers plus "use what I typed"; stipulations include the fun ones', async () => {
        let c = await auto('dreammatch', 'match', 'wrestler1', 'Co', {}, P);
        assert.ok(c.some((o) => o.value === cody));
        assert.ok(c[0].value === 'name:Co' && /Use "Co"/.test(c[0].name));
        c = await auto('dreammatch', 'match', 'stipulation', 'pillow', {}, P);
        assert.ok(c.some((o) => o.value === 'Pillow Fight'));
        c = await auto('dreammatch', 'andnew', 'title', 'Inter', {}, P);
        assert.ok(c.some((o) => /Intercontinental/.test(o.name)));
    });

    await t('nothing was booked or recorded', async () => {
        assert.deepStrictEqual(await before(), start);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
