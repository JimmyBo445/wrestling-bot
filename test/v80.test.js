// 4.8: 🃏 wrestler trading cards (front design per division + stats back), from buttons and @FNLW card.
const assert = require('assert');
const f = require('./fixtures');
const { click, ids, text } = require('./mock');
const { loadImage } = require('@napi-rs/canvas');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const P = { admin: false, user: 'u1' };
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const files = (i) => i.responses.flatMap((r) => r.p?.files || []);

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    const cody = await f.makeChar(G, 'u1', 'Cody Rhodes', 'mens');
    const seth = await f.makeChar(G, 'u2', 'Seth Rollins', 'mens');
    const liv = await f.makeChar(G, 'u3', 'Liv Morgan', 'womens');
    const ld = await f.makeChar(G, 'u4', 'Rey Fenix', 'luchaderpy').catch(() => null);
    await f.pool.query(`UPDATE characters SET finisher = 'Cross Rhodes', signatures = 'Disaster Kick, Bionic Elbow', billed_from = 'Marietta, Georgia', height_weight = '6''2" / 220 lbs', overall = 91, alignment = 'face', bio = 'The American Nightmare.' WHERE id = $1`, [cody]);
    await f.pool.query(`UPDATE characters SET overall = 93 WHERE id = $1`, [seth]);
    const { logMatch } = require('../src/utils/matchService');
    const IC = await f.titleId(G, 'Intercontinental Championship');
    await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [cody, seth], winnerIndex: 0, titleValue: IC, actor: 'admin1', overrideCooldown: true });
    await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [cody, seth], winnerIndex: 1, actor: 'admin1', overrideCooldown: true });
    await f.pool.query(`INSERT INTO legacy (guild_id, kind, division, year, character_id, holder_name) VALUES ($1, 'mitb', 'mens', 2025, $2, 'Cody Rhodes')`, [G, cody]);
    const TC = require('../src/utils/tradingCards');

    await t('card data: set number, record, last 5, titles, legacy, moves, bio, rivals, big moments', async () => {
        const c = (await q(`SELECT * FROM characters WHERE id = $1`, [cody]))[0];
        const d = await TC.cardData({ id: G }, c);
        assert.strictEqual(d.cardNo, 1); assert.ok(d.setSize >= 3);
        assert.deepStrictEqual([d.record.w, d.record.l], [1, 1]);
        assert.deepStrictEqual(d.record.form, ['L', 'W']);
        assert.ok(d.titles.some((x) => /Intercontinental/.test(x.name) && x.current && x.times === 1));
        assert.ok(d.legacy.includes('Money in the Bank 2025'));
        assert.strictEqual(d.finisher, 'Cross Rhodes'); assert.deepStrictEqual(d.signatures, ['Disaster Kick', 'Bionic Elbow']);
        assert.strictEqual(d.billedFrom, 'Marietta, Georgia');
        assert.deepStrictEqual(d.rivals.map((r) => [r.name, r.w, r.l]), [['Seth Rollins', 1, 1]]);
        assert.ok(d.moments.some((m) => /Biggest win: beat Seth Rollins \(93 OVR\)/.test(m)));
        assert.ok(d.moments.some((m) => /Longest reign/.test(m)));
        assert.strictEqual((await TC.setNumber(G, liv)).cardNo, 3);
    });

    await t('every division renders a front (its own design) and a back', async () => {
        const T = require('../src/cards/tradingCard');
        for (const div of ['mens', 'womens', 'custom', 'custom_womens', 'luchaderpy']) {
            const data = { name: 'Test Wrestler', division: div, imageUrl: null, cardNo: 7, setSize: 50, record: { w: 0, l: 0, form: [] } };
            const fr = await loadImage(await T.renderFront(data)); const bk = await loadImage(await T.renderBack(data));
            assert.deepStrictEqual([fr.width, fr.height, bk.width, bk.height], [1080, 1512, 1080, 1512], div);
        }
        assert.deepStrictEqual(Object.keys(T.DESIGNS).sort(), ['custom', 'custom_womens', 'luchaderpy', 'mens', 'womens']);
    });

    await t('🃏 button: the front privately (one picture, so Discord shows it whole), 🔄 flips, 📣 posts; anyone can flip the posted one', async () => {
        let i = await click(`ui:tc:${cody}`, P);
        assert.ok(i.ephemeral, 'private first');
        assert.deepStrictEqual(files(i).map((x) => x.name), ['cody-rhodes-front.png']);
        assert.ok(ids(i).includes(`ui:tc:${cody}:bk`) && ids(i).includes(`ui:tc:${cody}:pub`));
        i = await click(`ui:tc:${cody}:bk`, P);
        assert.deepStrictEqual(files(i).map((x) => x.name), ['cody-rhodes-back.png']);
        assert.ok(ids(i).includes(`ui:tc:${cody}:fr`));
        i = await click(`ui:tc:${cody}:pub`, P);
        assert.ok(!i.ephemeral, 'public');
        assert.deepStrictEqual(files(i).map((x) => x.name), ['cody-rhodes-front.png']);
        assert.ok(ids(i).includes(`ui:tc:${cody}:pbk`) && !ids(i).includes(`ui:tc:${cody}:pub`));
        i = await click(`ui:tc:${cody}:pbk`, { admin: false, user: 'someoneelse' });
        assert.deepStrictEqual(files(i).map((x) => x.name), ['cody-rhodes-back.png']);
    });

    await t('roster pages: 🔤 jump to a letter and 🔍 find a wrestler (no more pressing Next 100 times)', async () => {
        const R = require('../src/modules/roster');
        const jumps = R.letterJumps(Array.from({ length: 60 }, (_, k) => ({ name: `${String.fromCharCode(65 + (k % 26))}name${k}` })).sort((a, b) => a.name.localeCompare(b.name)));
        assert.ok(jumps.length <= 25);
        const page = await R.buildRosterPage({ id: G }, { division: 'mens', index: 0, includeRetired: false, userId: 'u1' });
        const all = JSON.stringify(page.components);
        assert.ok(all.includes('rosterj:mens:0:u1') && all.includes('rosterf:mens:0:u1'));
        let i = await click('rosterj:mens:0:u1', { admin: false, user: 'u1', values: ['1'] });
        assert.match(text(i), /2 of 2/);
        i = await click('rosterm:mens:0:u1', { admin: false, user: 'u1', fields: { name: 'cody' } });
        assert.match(text(i), /1 of 2/);
        i = await click('rosterm:mens:0:u1', { admin: false, user: 'u1', fields: { name: 'zzzz' } });
        assert.match(text(i), /No wrestler matching/);
        i = await click('rosterj:mens:0:u1', { admin: false, user: 'u2', values: ['1'] });
        assert.match(text(i), /belongs to someone else/);
    });

    await t('the button is on the stats screen, /character profile and the roster pages', async () => {
        assert.ok(ids(await click(`ui:sx:${cody}:ov`, P)).includes(`ui:tc:${cody}`));
        const { run } = require('./mock');
        const pr = await run('character', 'profile', { character: String(cody) }, P);
        assert.deepStrictEqual(files(pr).map((x) => x.name), ['cody-rhodes-front.png'], '4.8.2: /character profile IS the trading card');
        assert.ok(ids(pr).includes(`ui:tc:${cody}:pbk`) && ids(pr).includes(`ui:w:s:${cody}`));
        const page = await require('../src/modules/roster').buildRosterPage({ id: G }, { division: 'mens', index: 0, includeRetired: false, userId: 'u1' });
        assert.ok(JSON.stringify(page.components).includes('ui:tc:'));
        assert.ok(/-front\.png$/.test(page.files[0].name), 'roster pages show the trading card');
        const back = await click('roster:mens:0:0:u1:b', { admin: false, user: 'u1' });
        assert.ok(files(back).some((x) => /-back\.png$/.test(x.name)), 'flip on the roster page');
    });

    await t('@FNLW card Cody posts the card', async () => {
        const A = require('../src/modules/ask');
        assert.strictEqual(A.route('card cody').kind, 'card');
        assert.strictEqual(A.route("cody's card").kind, 'card');
        const p = await A.answer(G, 'u9', 'card cody rhodes');
        assert.strictEqual(p.files.length, 1);
        assert.ok(JSON.stringify(p.components).includes(`ui:tc:${cody}:pbk`));
        assert.match(p.content, /Cody Rhodes/);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
