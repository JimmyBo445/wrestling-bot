// 4.6: TV-style show cards (Classic still available), face-based render sizing, #ANDNEW / #ANDSTILL / #1 CONTENDER
// graphics, belt picture upload on 🛠 Manage this belt, see-through renders kept on upload, missing pictures list.
const assert = require('assert');
const fs = require('fs');
const f = require('./fixtures');
const { click, text, ids, sent, modalOf } = require('./mock');
const { logMatch } = require('../src/utils/matchService');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const ADM = { admin: true, user: 'admin1', private: true };
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const isPng = (b) => Buffer.isBuffer(b) && b[0] === 0x89 && b[1] === 0x50;

/** A fake see-through "render": a head (circle) on shoulders (rounded block), on a transparent background. */
function fakeRender(w = 600, h = 800, color = '#c98d6b') {
    const c = createCanvas(w, h), x = c.getContext('2d');
    x.fillStyle = color;
    x.beginPath(); x.ellipse(w / 2, h * 0.2, w * 0.13, h * 0.12, 0, 0, Math.PI * 2); x.fill();
    x.fillRect(w * 0.2, h * 0.34, w * 0.6, h * 0.66);
    return c.toBuffer('image/png');
}

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    require('../src/utils/ai').setClient(require('./mock').client);
    await f.pool.query(`UPDATE guilds SET admin_channel_id = 'staffroom', ai_news_channel_id = 'news' WHERE guild_id = $1`, [G]);
    const A = await f.makeChar(G, 'u1', 'Alpha Star', 'womens');
    const B = await f.makeChar(G, 'u2', 'Bravo Queen', 'womens');
    const C = await f.makeChar(G, 'u3', 'Charlie Fox', 'womens');
    const D = await f.makeChar(G, 'u4', 'Delta Storm', 'womens');
    const img = require('../src/utils/imageUrl');
    for (const id of [A, B]) await f.pool.query(`UPDATE characters SET image_url = $2 WHERE id = $1`, [id, await img.saveCharacterImage(id, fakeRender())]);

    await t('uploads: a see-through render stays a see-through PNG; a photo is still shrunk to JPEG', async () => {
        const orig = img.downloadImage;
        try {
            img.downloadImage = async () => fakeRender(1600, 2000);
            const out = await img.processUpload({ url: 'https://cdn.discordapp.com/x.png', contentType: 'image/png', size: 1000 });
            assert.ok(isPng(out), 'kept as PNG');
            const back = await loadImage(out);
            assert.ok(Math.max(back.width, back.height) <= 1400);
            const c = createCanvas(back.width, back.height); c.getContext('2d').drawImage(back, 0, 0);
            assert.strictEqual(c.getContext('2d').getImageData(0, 0, 1, 1).data[3], 0, 'corner still see-through');
            const photo = createCanvas(400, 300); const px = photo.getContext('2d'); px.fillStyle = '#4a7'; px.fillRect(0, 0, 400, 300);
            img.downloadImage = async () => photo.toBuffer('image/png');
            const out2 = await img.processUpload({ url: 'https://cdn.discordapp.com/y.png', contentType: 'image/png', size: 1000 });
            assert.strictEqual(out2[0], 0xFF, 'JPEG');
            assert.strictEqual(img.typeOf(out), 'image/png');
            assert.strictEqual(img.typeOf(out2), 'image/jpeg');
        } finally { img.downloadImage = orig; }
    });

    await t('old flattened uploads (render on the dark background) are cut out again; dark parts inside are kept', async () => {
        const { prepare } = require('../src/cards/tvCard');
        const c = createCanvas(500, 600), x = c.getContext('2d');
        x.fillStyle = '#0d0d11'; x.fillRect(0, 0, 500, 600);
        x.fillStyle = '#d0a080'; x.fillRect(150, 100, 200, 500);
        x.fillStyle = '#101014'; x.fillRect(220, 300, 60, 60); // dark gear inside the body
        const p = prepare(await loadImage(c.toBuffer('image/jpeg', 88)));
        assert.ok(p.cutout, 'treated as a cut-out');
        assert.ok(p.canvas.width < 260 && p.canvas.width > 180, `trimmed to the figure (${p.canvas.width})`);
        const d = p.canvas.getContext('2d');
        assert.ok(d.getImageData(Math.round(p.canvas.width / 2), 230, 1, 1).data[3] > 200, 'dark gear inside is not cleared');
        // 4.6.2: a black jacket that touches the bottom and sides of the picture is NOT cut out (it used to glitch)
        const j = createCanvas(500, 600), jx = j.getContext('2d');
        jx.fillStyle = '#0d0d11'; jx.fillRect(0, 0, 500, 600);
        jx.fillStyle = '#d0a080'; jx.beginPath(); jx.ellipse(250, 130, 70, 90, 0, 0, Math.PI * 2); jx.fill();
        jx.fillStyle = '#0e0e0e'; jx.fillRect(0, 260, 500, 340); // jacket, edge to edge
        jx.fillStyle = '#0d0d11'; jx.fillRect(40, 300, 60, 120); // background trapped between arm and body
        const jp = prepare(await loadImage(j.toBuffer('image/jpeg', 88)));
        assert.ok(jp.cutout);
        const jd = jp.canvas.getContext('2d').getImageData(0, 0, jp.canvas.width, jp.canvas.height).data;
        const alphaAt = (x, y) => jd[(y * jp.canvas.width + x) * 4 + 3];
        const top = 600 - jp.canvas.height; // trimmed from the top
        let holes = 0, total = 0;
        for (let y = 440; y < 600; y += 5) for (let x = 0; x < 500; x += 5) { total++; if (alphaAt(x, y - top) < 128) holes++; }
        assert.ok(holes / total < 0.02, `jacket kept (${holes}/${total} holes)`);
        assert.ok(alphaAt(70, 360 - top) < 50, 'trapped background between arm and body is cleared');
        const photo = createCanvas(300, 300); const px = photo.getContext('2d'); px.fillStyle = '#4a7'; px.fillRect(0, 0, 300, 300);
        assert.strictEqual(prepare(await loadImage(photo.toBuffer('image/png'))).cutout, false, 'a normal photo stays a photo');
    });

    await t('faces: found once, remembered (memory + render_faces), and a shape guess when there is no face', async () => {
        const ff = require('../src/cards/faceFrame');
        const real = '/mnt/user-data/uploads/27707183-image.png';
        const { prepare } = require('../src/cards/tvCard');
        if (fs.existsSync(real)) { // a real render, when this machine has one
            const p = prepare(await loadImage(real));
            const face = await ff.faceOf('test:real', p.canvas, { cutout: true });
            assert.ok(face && !face.guess && face.h > 0.1 && face.h < 0.5 && face.y < 0.3, JSON.stringify(face));
            const row = (await q(`SELECT face FROM render_faces WHERE url = 'v3:test:real'`))[0];
            assert.ok(row && row.face && Math.abs(row.face.h - face.h) < 1e-6, 'remembered in the database');
        }
        const p = prepare(await loadImage(fakeRender()));
        const g = await ff.faceOf('test:fake', p.canvas, { cutout: true });
        assert.ok(g && g.y < 0.25 && g.h > 0.05, `top of the figure is the head (${JSON.stringify(g)})`);
        await ff.forget('test:fake');
        assert.strictEqual((await q(`SELECT 1 FROM render_faces WHERE url LIKE '%test:fake'`)).length, 0);
    });

    await t('📺 TV card is the default; staff switch to Classic and back from 🧰 Card tools', async () => {
        assert.strictEqual((await q(`SELECT card_style FROM guilds WHERE guild_id = $1`, [G]))[0].card_style, 'tv');
        let i = await click('ui:ct:h:raw', ADM);
        assert.match(text(i), /Card picture style:\*\* 📺 TV/);
        assert.ok(ids(i).includes('ui:ct:st:raw:classic'));
        i = await click('ui:ct:st:raw:classic', ADM);
        assert.match(text(i), /Classic/);
        assert.strictEqual((await q(`SELECT card_style FROM guilds WHERE guild_id = $1`, [G]))[0].card_style, 'classic');
        assert.ok(ids(i).includes('ui:ct:st:raw:tv'));
        await click('ui:ct:st:raw:tv', ADM);
        assert.strictEqual((await q(`SELECT card_style FROM guilds WHERE guild_id = $1`, [G]))[0].card_style, 'tv');
    });

    await t('posted cards use the chosen style (TV draws every match; Classic still works)', async () => {
        const svc = require('../src/utils/cardService');
        const tv = require('../src/cards/tvCard'), classic = require('../src/cards/showCard');
        await f.pool.query(`INSERT INTO card_drafts (guild_id, brand, division, created_by) VALUES ($1,'raw','womens','admin1') ON CONFLICT DO NOTHING`, [G]);
        const draft = (await q(`SELECT * FROM card_drafts WHERE guild_id = $1 AND brand = 'raw' AND division = 'womens'`, [G]))[0];
        await f.pool.query(`INSERT INTO card_draft_matches (draft_id, position, match_type, character_ids) VALUES ($1,1,'singles',$2), ($1,2,'tag2v2',$3), ($1,3,'fatal4way',$3)`,
            [draft.id, [A, B], [A, B, C, D]]);
        const used = [];
        const o1 = tv.renderTvCard, o2 = classic.renderShowCard;
        tv.renderTvCard = async (d) => { used.push('tv'); return o1(d); };
        classic.renderShowCard = async (d) => { used.push('classic'); return o2(d); };
        try {
            const buf = await svc.renderCardPicture({ id: G, name: 'Test' }, draft);
            assert.ok(isPng(buf));
            const im = await loadImage(buf);
            assert.strictEqual(im.width, 1080);
            assert.ok(im.height >= 3 * 400, `three panels (${im.height})`);
            await f.pool.query(`UPDATE guilds SET card_style = 'classic' WHERE guild_id = $1`, [G]);
            assert.ok(isPng(await svc.renderCardPicture({ id: G, name: 'Test' }, draft)));
            assert.deepStrictEqual(used, ['tv', 'classic']);
        } finally { tv.renderTvCard = o1; classic.renderShowCard = o2; await f.pool.query(`UPDATE guilds SET card_style = 'tv' WHERE guild_id = $1`, [G]); }
    });

    await t('every show theme draws, including big cards (10 matches) and wrestlers with no picture', async () => {
        const { renderTvCard } = require('../src/cards/tvCard');
        const m = (n, extra = {}) => ({ number: n, label: 'Singles', mode: 'sides', title: null, stipulation: null, sides: [{ members: [{ name: 'Alpha Star', imageUrl: `db:${A}` }] }, { members: [{ name: 'No Pic', imageUrl: null }] }], ...extra });
        for (const brand of ['raw', 'smackdown', 'luchaderpy']) {
            const im = await loadImage(await renderTvCard({ brand, division: brand === 'luchaderpy' ? 'luchaderpy' : 'womens', matches: [m(1, { stipulation: 'Main Event', title: 'Big Belt' })] }));
            assert.strictEqual(im.width, 1080);
        }
        const big = await loadImage(await renderTvCard({ brand: 'raw', division: 'womens', matches: Array.from({ length: 10 }, (_, k) => m(k + 1)) }));
        assert.ok(big.height > 3000, 'ten panels in one picture');
    });

    await t('🏆 #ANDNEW comes with a graphic; #ANDSTILL too; the theme follows the show and a PLE day is white & gold', async () => {
        const { showOf } = require('../src/utils/announceGraphic');
        const WW = await f.titleId(G, "Women's World Championship").catch(() => null)
            || (await q(`SELECT id FROM titles WHERE guild_id = $1 AND division = 'womens' AND NOT is_tag_title LIMIT 1`, [G]))[0].id;
        sent.length = 0;
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [A, B], winnerIndex: 0, titleValue: WW, actor: 'admin1', overrideCooldown: true });
        for (let k = 0; k < 60 && !sent.some((s) => s.channelId === 'news'); k++) await new Promise((r) => setTimeout(r, 200));
        const post = sent.find((s) => s.channelId === 'news');
        assert.ok(post, 'posted');
        assert.ok(post.payload.files?.length === 1 && post.payload.files[0].name === 'andnew.png', 'graphic attached');
        const e = post.payload.embeds[0].toJSON();
        assert.strictEqual(e.image?.url, 'attachment://andnew.png');
        assert.match(e.title, /#ANDNEW/);

        sent.length = 0;
        const r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [A, C], winnerIndex: 0, titleValue: WW, actor: 'admin1', overrideCooldown: true });
        await require('../src/utils/titlePosts').postAndStill(require('./mock').client, G, r.matchId);
        const still = sent.find((s) => s.channelId === 'news' && /ANDSTILL/.test(JSON.stringify(s.payload.embeds)));
        assert.ok(still && still.payload.files?.[0]?.name === 'andstill.png');

        const draft = (await q(`SELECT id FROM card_drafts WHERE guild_id = $1 AND brand = 'raw' AND division = 'womens'`, [G]))[0];
        await f.pool.query(`UPDATE card_draft_matches SET match_id = $2 WHERE draft_id = $1 AND position = 1`, [draft.id, r.matchId]);
        assert.strictEqual((await showOf(G, r.matchId)).theme, 'raw');
        assert.strictEqual((await showOf(G, null, 'luchaderpy')).theme, 'luchaderpy');
        await f.pool.query(`INSERT INTO ples (guild_id, name, show_date, created_by) VALUES ($1, 'WrestleMania', CURRENT_DATE, 'admin1')`, [G]);
        const ple = await showOf(G, r.matchId);
        assert.deepStrictEqual([ple.theme, ple.event], ['ple', 'WrestleMania']);
        await f.pool.query(`DELETE FROM ples WHERE guild_id = $1`, [G]);
    });

    await t('🖼 Belt picture: upload from 🛠 Manage this belt, used by the graphic, REMOVE takes it off', async () => {
        const T = (await q(`SELECT id FROM titles WHERE guild_id = $1 LIMIT 1`, [G]))[0].id;
        let i = await click(`ui:tt:t:${T}`, ADM);
        assert.ok(ids(i).includes(`ui:tt:bp:${T}`));
        assert.match(text(i), /Belt picture:\*\* _none/);
        i = await click(`ui:tt:bp:${T}`, ADM);
        assert.ok(modalOf(i), 'opens the upload form');
        const img2 = require('../src/utils/imageUrl'), orig = img2.downloadImage;
        img2.downloadImage = async () => fakeRender(900, 400, '#e8bf4a');
        try {
            i = await click(`ui:ttm:bp:${T}`, { ...ADM, fields: { pic: { url: 'https://cdn.discordapp.com/belt.png', name: 'belt.png', contentType: 'image/png', size: 5000 }, remove: '' } });
        } finally { img2.downloadImage = orig; }
        assert.match(text(i), /Saved the belt picture/);
        const row = (await q(`SELECT data, content_type FROM title_images WHERE title_id = $1`, [T]))[0];
        assert.ok(row && row.content_type === 'image/png');
        const { announceGraphic } = require('../src/utils/announceGraphic');
        const g = await announceGraphic({ guildId: G, kind: 'new', titleId: T, characterIds: [A], names: ['Alpha Star'] });
        assert.ok(g && g.file);
        i = await click(`ui:ttm:bp:${T}`, { ...ADM, fields: { remove: 'remove' } });
        assert.match(text(i), /Removed the belt picture/);
        assert.strictEqual((await q(`SELECT 1 FROM title_images WHERE title_id = $1`, [T])).length, 0);
        i = await click(`ui:ttm:bp:${T}`, { ...ADM, fields: { remove: '' } });
        assert.match(text(i), /nothing changed/);
    });

    await t('🖼 Missing pictures lists approved wrestlers with no picture, by division', async () => {
        const i = await click('ui:ct:mp:raw', ADM);
        assert.match(text(i), /Wrestlers with no picture: 2/);
        assert.match(text(i), /Charlie Fox, Delta Storm/);
        assert.doesNotMatch(text(i), /Alpha Star/);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
