// 4.8: 🃏 wrestler trading cards (front design per division + stats back), from buttons and @FNLW card.
const assert = require('assert');
const f = require('./fixtures');
const { click, ids } = require('./mock');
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

    await t('🃏 button: shows front + back privately with 📣 Post it; posting puts both in the channel', async () => {
        let i = await click(`ui:tc:${cody}`, P);
        assert.ok(i.ephemeral, 'private first');
        assert.deepStrictEqual(files(i).map((x) => x.name), ['cody-rhodes-front.png', 'cody-rhodes-back.png']);
        assert.ok(ids(i).includes(`ui:tc:${cody}:pub`));
        i = await click(`ui:tc:${cody}:pub`, P);
        assert.ok(!i.ephemeral, 'public');
        assert.strictEqual(files(i).length, 2);
    });

    await t('the button is on the stats screen, /character profile and the roster pages', async () => {
        assert.ok(ids(await click(`ui:sx:${cody}:ov`, P)).includes(`ui:tc:${cody}`));
        const { storyButtons } = require('../src/commands/character');
        assert.ok(JSON.stringify(storyButtons({ id: cody })).includes(`ui:tc:${cody}`));
        const page = await require('../src/modules/roster').buildRosterPage({ id: G }, { division: 'mens', index: 0, includeRetired: false, userId: 'u1' });
        assert.ok(JSON.stringify(page.components).includes('ui:tc:'));
    });

    await t('@FNLW card Cody posts the card', async () => {
        const A = require('../src/modules/ask');
        assert.strictEqual(A.route('card cody').kind, 'card');
        assert.strictEqual(A.route("cody's card").kind, 'card');
        const p = await A.answer(G, 'u9', 'card cody rhodes');
        assert.strictEqual(p.files.length, 2);
        assert.match(p.content, /Cody Rhodes/);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
