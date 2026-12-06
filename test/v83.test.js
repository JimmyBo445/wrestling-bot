// 4.10.2: Lil Jimmy understands odd wording (lookups fall back to him), checks pictures (one wrestler's, an
//         attached one, "my picture"), and the roster has 📚 Full / 🟢 Current (only wrestlers someone plays).
const assert = require('assert');
const f = require('./fixtures');
const { click, ids, text, run } = require('./mock');
const { createCanvas } = require('@napi-rs/canvas');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const ai = require('../src/utils/ai');
const A = require('../src/modules/ask');
const flat = (p) => [p.content, ...(p.embeds || []).map((e) => { const j = e.toJSON ? e.toJSON() : e; return [j.title, j.author?.name, j.description, ...(j.fields || []).map((x) => `${x.name}: ${x.value}`), j.footer?.text].filter(Boolean).join('\n'); })].filter(Boolean).join('\n');
const idsOf = (p) => (p.components || []).flatMap((r) => (r.toJSON ? r.toJSON() : r).components.map((c) => c.custom_id));

let calls = [];
let script = null;
ai.setTransport(async (body) => {
    calls.push(body);
    if (script) return script(body);
    return { content: [{ type: 'text', text: 'Jimmy figured it out' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } };
});
function png(cut) {
    const c = createCanvas(200, 300), x = c.getContext('2d');
    if (!cut) { x.fillStyle = '#88aa55'; x.fillRect(0, 0, 200, 300); }
    x.fillStyle = '#c0392b'; x.beginPath(); x.ellipse(100, 160, 60, 120, 0, 0, Math.PI * 2); x.fill();
    return c.toBuffer('image/png');
}

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key';
    const cody = await f.makeChar(G, 'u1', 'Cody Rhodes', 'mens');
    const seth = await f.makeChar(G, 'u2', 'Seth Rollins', 'mens');
    const open1 = await f.makeChar(G, 'nobody1', 'Andrade', 'mens');
    const open2 = await f.makeChar(G, 'nobody2', 'Braun Strowman', 'mens');
    await f.makeChar(G, 'nobody3', 'Asuka', 'womens');
    await f.pool.query(`UPDATE users SET is_placeholder = true WHERE discord_id IN ('nobody1','nobody2','nobody3')`);
    const { saveCharacterImage } = require('../src/utils/imageUrl');
    await f.pool.query(`UPDATE characters SET image_url = $2 WHERE id = $1`, [cody, await saveCharacterImage(cody, png(true))]);
    await f.pool.query(`UPDATE characters SET image_url = $2 WHERE id = $1`, [seth, await saveCharacterImage(seth, png(false))]);

    await t('picture questions in odd wording all reach the picture check', async () => {
        for (const q of ['does cody have a background on his pic', 'is this a render', 'is my picture a png', 'which pictures still have backgrounds', 'who has no picture', 'yo is seths render cut out']) {
            assert.strictEqual(A.route(q).kind, 'pictures', q);
        }
    });

    await t('one wrestler: render, background, or no picture (no AI used)', async () => {
        calls = [];
        assert.match(flat(await A.answer(G, 'u9', 'does cody have a background on his pic')), /Cody Rhodes\*\*'s picture is a clean render/);
        assert.match(flat(await A.answer(G, 'u9', 'yo is seths render cut out')), /Seth Rollins\*\*'s picture still has a background/);
        assert.match(flat(await A.answer(G, 'u9', 'does braun have a picture with a background')), /Braun Strowman\*\* doesn't have a picture yet/);
        assert.strictEqual(calls.length, 0);
        assert.match(await A.askTool(G, 'u9', 'picture_check', { name: 'Seth' }), /still has a background/);
    });

    await t('an attached picture is checked; "is this a render" without one asks for it; "my picture" checks yours', async () => {
        const img = require('../src/utils/imageUrl');
        const real = img.downloadImage;
        img.downloadImage = async (u) => png(u.includes('cut'));
        assert.match(flat(await A.answer(G, 'u9', 'is this a render', { image: { url: 'https://cdn/cut.png' } })), /clean render/);
        assert.match(flat(await A.answer(G, 'u9', 'does this have a background', { image: { url: 'https://cdn/photo.png' } })), /has a background/);
        img.downloadImage = real;
        assert.match(flat(await A.answer(G, 'u9', 'is this a render')), /Attach the picture/);
        assert.match(flat(await A.answer(G, 'u2', 'is my picture a png')), /Seth Rollins\*\*'s picture still has a background/);
    });

    await t('odd wording: a lookup that finds nothing hands the whole question to Lil Jimmy', async () => {
        assert.ok(A.JIMMY_ASK_RULES.includes('odd ways'));
        assert.ok(A.JIMMY_ASK_RULES.includes('check your lookups'));
        calls = [];
        const p = await A.answer(G, 'u9', 'zzqx finishers');
        assert.match(flat(p), /Jimmy figured it out/);
        assert.strictEqual(calls.length, 1);
        assert.match(JSON.stringify(calls[0].messages), /zzqx finishers/);
        // a real clarification question is still asked, not handed off
        await f.makeChar(G, 'u5', 'Cody Hall', 'mens');
        calls = [];
        await assert.rejects(A.answer(G, 'u9', 'cody stats'), /More than one wrestler matches/);
        assert.strictEqual(calls.length, 0);
        await f.pool.query(`DELETE FROM characters WHERE name = 'Cody Hall'`);
        // with AI off, the plain message stays
        await f.pool.query(`UPDATE guilds SET ai_paused = true WHERE guild_id = $1`, [G]);
        await assert.rejects(A.answer(G, 'u9', 'zzqx finishers'), /couldn't find a wrestler/);
        await f.pool.query(`UPDATE guilds SET ai_paused = false WHERE guild_id = $1`, [G]);
    });

    const R = require('../src/modules/roster');
    await t('roster cards: 🟢 Current shows only wrestlers someone plays; 📚 Full shows everyone', async () => {
        assert.deepStrictEqual((await R.rosterRows(G, 'mens', '0')).map((r) => r.name), ['Andrade', 'Braun Strowman', 'Cody Rhodes', 'Seth Rollins']);
        assert.deepStrictEqual((await R.rosterRows(G, 'mens', 'c')).map((r) => r.name), ['Cody Rhodes', 'Seth Rollins']);
        const full = await R.buildRosterPage({ id: G }, { division: 'mens', index: 0, includeRetired: false, userId: 'u1' });
        const fullIds = full.components.flatMap((r) => r.toJSON().components.map((c) => c.custom_id));
        assert.ok(fullIds.includes('roster:mens:0:c:u1'), fullIds);
        assert.match(full.content, /1 of 4/);
        let i = await click('roster:mens:0:c:u1', { user: 'u1', admin: false });
        const pg = i.responses.find((r) => r.type === 'edit').p;
        assert.match(pg.content, /current roster\*\* 🟢/); assert.match(pg.content, /1 of 2/);
        const cur = pg.components.flatMap((r) => r.toJSON().components.map((c) => c.custom_id));
        assert.ok(cur.includes('roster:mens:1:c:u1') && cur.includes('roster:mens:0:0:u1'), cur);
        assert.ok(cur.some((x) => x === 'rosterf:mens:c:u1'));
        // find within the current roster
        i = await click('rosterm:mens:c:u1', { user: 'u1', admin: false, fields: { name: 'seth' } });
        assert.match(i.responses.find((r) => r.type === 'edit').p.content, /2 of 2/);
        i = await click('rosterm:mens:c:u1', { user: 'u1', admin: false, fields: { name: 'braun' } });
        assert.match(text(i), /No wrestler matching/);
        // a division nobody plays yet
        const w = await R.buildRosterPage({ id: G }, { division: 'womens', index: 0, includeRetired: false, userId: 'u1', current: true });
        assert.match(w.content, /Nobody is playing/);
        assert.ok(idsOf(w).includes('roster:womens:0:0:u1'));
    });

    await t('roster list: 🟢 Current roster / 📚 Full roster button, and /directory show:Current roster', async () => {
        const M = require('../src/modules/menus');
        const full = await M.rosterListPayload(G, { division: 'mens', sort: 'wrestler', page: 0 });
        const fd = full.embeds.map((e) => e.data.description).join('\n');
        assert.match(fd, /Andrade/);
        assert.ok(idsOf(full).includes('ui:l:mens:wrestler.c:0'));
        let i = await click('ui:l:mens:wrestler.c:0', { admin: false, user: 'u1', private: true });
        const t1 = text(i);
        assert.ok(!/Andrade/.test(t1) && /Cody Rhodes/.test(t1), t1);
        assert.match(t1, /Current roster/);
        assert.ok(ids(i).includes('ui:l:mens:wrestler:0') && ids(i).includes('ui:l:mens:player.c:0'), ids(i));
        i = await click('ui:l:mens:player.c:0', { admin: false, user: 'u1', private: true });
        assert.ok(!/Unclaimed/.test(text(i)) && /Cody Rhodes/.test(text(i)));
        i = await click('ui:l:womens:wrestler.c:0', { admin: false, user: 'u1', private: true });
        assert.match(text(i), /Nobody is playing/);
        i = await run('directory', null, { show: 'current' }, { admin: false, user: 'u1' });
        assert.ok(!/Andrade/.test(text(i)) && /Cody Rhodes/.test(text(i)), text(i));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
