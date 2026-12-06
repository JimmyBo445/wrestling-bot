// 4.7.1: title matches on the TV card show the belt picture uploaded for that title.
const assert = require('assert');
const f = require('./fixtures');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    const A = await f.makeChar(G, 'u1', 'Alpha', 'mens');
    const B = await f.makeChar(G, 'u2', 'Bravo', 'mens');
    const T = (await q(`SELECT id FROM titles WHERE guild_id = $1 AND division = 'mens' AND NOT is_tag_title LIMIT 1`, [G]))[0].id;
    const belt = createCanvas(600, 240); const bx = belt.getContext('2d'); bx.fillStyle = '#ff00ff'; bx.fillRect(100, 60, 400, 120);
    await f.pool.query(`INSERT INTO title_images (title_id, data, content_type) VALUES ($1, $2, 'image/png')`, [T, belt.toBuffer('image/png')]);
    await f.pool.query(`INSERT INTO card_drafts (guild_id, brand, division, created_by) VALUES ($1,'raw','mens','admin1')`, [G]);
    const draft = (await q(`SELECT * FROM card_drafts WHERE guild_id = $1`, [G]))[0];
    await f.pool.query(`INSERT INTO card_draft_matches (draft_id, position, match_type, character_ids, title_id) VALUES ($1,1,'singles',$2,$3), ($1,2,'singles',$2,NULL)`, [draft.id, [A, B], T]);
    const svc = require('../src/utils/cardService');

    await t('the card data carries the belt picture for title matches only', async () => {
        const data = await svc.buildShowData({ id: G, name: 'Test' }, draft);
        assert.ok(Buffer.isBuffer(data.matches[0].titleImage));
        assert.strictEqual(data.matches[1].titleImage, null);
    });

    await t('the TV card draws it in the middle of the title match panel', async () => {
        const im = await loadImage(await svc.renderCardPicture({ id: G, name: 'Test' }, draft));
        const c = createCanvas(im.width, im.height); const x = c.getContext('2d'); x.drawImage(im, 0, 0);
        const count = (y0, y1) => { const d = x.getImageData(380, y0, 320, y1 - y0).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 200 && d[i + 1] < 80 && d[i + 2] > 200) n++; return n; };
        assert.ok(count(0, 470) > 2000, 'magenta belt in panel 1');
        assert.ok(count(480, 950) < 50, 'no belt in the non-title panel');
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
