// 4.10: 👋 welcome channel, ✂️ picture check + ask staff to cut it out, 📥 picture download,
//       🎨 custom wrestler ideas from Lil Jimmy, 🌐 translation (@FNLW translate, promos in another language).
const assert = require('assert');
const f = require('./fixtures');
const { click, ids, text, sent, dms, modalOf, run, client: mockClient } = require('./mock');
const { createCanvas } = require('@napi-rs/canvas');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const BOT = '999';
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const ai = require('../src/utils/ai');
const A = require('../src/modules/ask');
const GU = require('../src/modules/guru');
const PC = require('../src/modules/pictures');
const W = require('../src/modules/welcome');
const pids = (p) => (p.components || []).flatMap((r) => (r.toJSON ? r.toJSON() : r).components.map((c) => c.custom_id));
const flat = (p) => [p.content, ...(p.embeds || []).map((e) => { const j = e.toJSON ? e.toJSON() : e; return [j.title, j.author?.name, j.description, ...(j.fields || []).map((x) => `${x.name}: ${x.value}`), j.footer?.text].filter(Boolean).join('\n'); })].filter(Boolean).join('\n');

let script = null;
let calls = [];
ai.setTransport(async (body) => {
    calls.push(body);
    if (script) return script(body);
    return { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } };
});
const say = (txt) => ({ content: [{ type: 'text', text: txt }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } });

// a cut-out (see-through corners) and a photo (solid background)
function cutoutPng() {
    const c = createCanvas(200, 300), x = c.getContext('2d');
    x.fillStyle = '#c0392b'; x.beginPath(); x.ellipse(100, 160, 60, 120, 0, 0, Math.PI * 2); x.fill();
    return c.toBuffer('image/png');
}
function photoPng() {
    const c = createCanvas(200, 300), x = c.getContext('2d');
    x.fillStyle = '#88aa55'; x.fillRect(0, 0, 200, 300); x.fillStyle = '#c0392b'; x.fillRect(60, 40, 80, 220);
    return c.toBuffer('image/png');
}

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    await f.pool.query(`UPDATE guilds SET pending_channel_id = 'pend1' WHERE guild_id = $1`, [G]);
    await f.pool.query(`UPDATE guilds SET ai_enabled = true WHERE guild_id = $1`, [G]).catch(() => {});
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key';
    const cody = await f.makeChar(G, 'u1', 'Cody Rhodes', 'mens');
    const seth = await f.makeChar(G, 'u2', 'Seth Rollins', 'mens');
    const { saveCharacterImage } = require('../src/utils/imageUrl');
    await f.pool.query(`UPDATE characters SET image_url = $2 WHERE id = $1`, [cody, await saveCharacterImage(cody, cutoutPng())]);
    await f.pool.query(`UPDATE characters SET image_url = $2 WHERE id = $1`, [seth, await saveCharacterImage(seth, photoPng())]);

    await t('👋 welcome: names the two contacts without pinging them, pings only the new member', async () => {
        const g = (await q(`SELECT welcome_contacts FROM guilds WHERE guild_id = $1`, [G]))[0];
        assert.deepStrictEqual(W.contactsOf(g), ['1298849753689489423', '688219828384694336']);
        const p = W.welcomeMessage({ id: '777', displayName: 'Newbie', user: { username: 'newbie' } }, g, BOT);
        const d = flat(p);
        assert.match(d, /Welcome to FNLW, Newbie/);
        assert.match(d, /<@1298849753689489423> or <@688219828384694336>/);
        assert.match(d, new RegExp(`<@${BOT}>`));
        assert.deepStrictEqual(p.allowedMentions.users, ['777']);
        assert.deepStrictEqual(pids(p), ['ui:rq:h:mw', 'ui:mk:h', 'ui:h:help']);
    });

    await t('👋 welcome: off until staff pick a channel in 📺 Channels, then posts on join', async () => {
        const member = { id: '778', displayName: 'Rookie', user: { username: 'rookie', bot: false }, guild: { id: G } };
        let before = sent.length;
        await W.onJoin(mockClient, member);
        assert.strictEqual(sent.length, before, 'no channel → nothing posted');
        const i = await click('ui:ch:s:welcome', { kind: 'channel', values: ['welc1'], private: true });
        assert.match(text(i), /welcome new members in <#welc1>/);
        assert.strictEqual((await q(`SELECT welcome_channel_id FROM guilds WHERE guild_id = $1`, [G]))[0].welcome_channel_id, 'welc1');
        before = sent.length;
        await W.onJoin(mockClient, member);
        const post = sent.slice(before).find((m) => JSON.stringify(m).includes('Rookie'));
        assert.ok(post, 'welcome posted');
        await W.onJoin(mockClient, { ...member, user: { bot: true } });
    });

    await t('✂️ picture check: a cut-out passes, a photo with a background is flagged (and cached)', async () => {
        const c = (await q(`SELECT * FROM characters WHERE id = $1`, [cody]))[0];
        const s = (await q(`SELECT * FROM characters WHERE id = $1`, [seth]))[0];
        assert.strictEqual(await PC.status(c), 'cutout');
        assert.strictEqual(await PC.status(s), 'background');
        assert.strictEqual(await PC.status({ id: 0, image_url: null }), 'none');
        assert.strictEqual((await q(`SELECT COUNT(*)::int AS n FROM picture_checks`))[0].n, 2);
        assert.strictEqual(await PC.noteFor(cody), null);
        assert.match(await PC.noteFor(seth), /has a background/);
        const txt = await PC.backgroundText(G);
        assert.match(txt, /Pictures with a background: 1/); assert.match(txt, /Seth Rollins/); assert.ok(!/Cody Rhodes/.test(txt));
        // a new picture clears the cached result
        await saveCharacterImage(seth, cutoutPng());
        assert.strictEqual((await q(`SELECT COUNT(*)::int AS n FROM picture_checks WHERE character_id = $1`, [seth]))[0].n, 0);
        assert.strictEqual(await PC.status(s), 'cutout');
        await saveCharacterImage(seth, photoPng());
    });

    await t('✂️ @FNLW answers "which pictures still have backgrounds" (no AI needed)', async () => {
        assert.strictEqual(A.route('what superstars have pictures with backgrounds on them still').kind, 'pictures');
        assert.strictEqual(A.route('who has no picture').kind, 'pictures');
        calls = [];
        const p = await A.answer(G, 'u1', 'what superstars have pictures with backgrounds on them still');
        assert.strictEqual(calls.length, 0);
        assert.match(flat(p), /Still have a background: 1/); assert.match(flat(p), /Seth Rollins/);
        assert.match(flat(p), /No picture at all: 0/);
        assert.match(await A.askTool(G, 'u1', 'picture_check', {}), /Seth Rollins/);
    });

    await t('✂️ staff list from Card tools → Missing pictures', async () => {
        let i = await click('ui:ct:mp:raw', { private: true });
        assert.ok(ids(i).includes('ui:ct:bp:raw'));
        i = await click('ui:ct:bp:raw', { private: true });
        assert.match(text(i), /Pictures with a background: 1/);
        i = await click('ui:ct:bp:raw', { admin: false, user: 'u2' });
        assert.ok(!/Seth Rollins/.test(text(i)));
    });

    await t('✂️ the owner gets "Ask staff to cut it out" in My wrestlers; staff upload the cut-out; owner gets a DM', async () => {
        const p = await require('../src/modules/menus').whoisPayload({ guildId: G, user: { id: 'u2' }, memberPermissions: { has: () => false }, member: { roles: [] }, client: mockClient, guild: { id: G } }, { characterId: seth });
        assert.ok(JSON.stringify(p.components).includes(`ui:pc:ask:${seth}`), 'ask button for a background picture');
        const pc = await require('../src/modules/menus').whoisPayload({ guildId: G, user: { id: 'u1' }, memberPermissions: { has: () => false }, member: { roles: [] }, client: mockClient, guild: { id: G } }, { characterId: cody });
        assert.ok(!JSON.stringify(pc.components).includes('ui:pc:ask'), 'no button for a clean cut-out');
        let i = await click(`ui:pc:ask:${seth}`, { admin: false, user: 'u1' });
        assert.match(text(i), /own wrestlers/);
        const before = sent.length;
        i = await click(`ui:pc:ask:${seth}`, { admin: false, user: 'u2' });
        assert.match(text(i), /Sent to staff/);
        const req = (await q(`SELECT * FROM guru_requests WHERE kind = 'cutout'`))[0];
        const post = sent.slice(before).find((m) => JSON.stringify(m).includes(`ui:pc:up:${req.id}`));
        assert.ok(post && post.payload.files?.length === 1, 'staff see the picture');
        i = await click(`ui:pc:ask:${seth}`, { admin: false, user: 'u2' });
        assert.match(text(i), /already have a request/);
        i = await click(`ui:pc:up:${req.id}`, { admin: false, user: 'u2' });
        assert.match(text(i), /Only staff/);
        i = await click(`ui:pc:up:${req.id}`);
        assert.strictEqual(modalOf(i).id, `ui:pc:upm:${req.id}`);
        const img = require('../src/utils/imageUrl');
        const real = img.downloadImage;
        img.downloadImage = async (u) => (u.includes('photo') ? photoPng() : cutoutPng());
        i = await click(`ui:pc:upm:${req.id}`, { fields: { pic: { url: 'https://cdn/photo.png', name: 'photo.png', contentType: 'image/png', size: 1000 } } });
        assert.match(text(i), /still has a background/);
        assert.strictEqual((await q(`SELECT status FROM guru_requests WHERE id = $1`, [req.id]))[0].status, 'pending');
        i = await click(`ui:pc:upm:${req.id}`, { fields: { pic: { url: 'https://cdn/cut.png', name: 'cut.png', contentType: 'image/png', size: 1000 } } });
        img.downloadImage = real;
        assert.strictEqual((await q(`SELECT status FROM guru_requests WHERE id = $1`, [req.id]))[0].status, 'approved');
        const s = (await q(`SELECT * FROM characters WHERE id = $1`, [seth]))[0];
        assert.strictEqual(await PC.status(s), 'cutout');
        assert.ok(dms.some((d) => d.id === 'u2' && /cut the background out/.test(d.content)));
    });

    await t('📥 download: the trading card and roster pages have a 📥 Picture button that sends the file', async () => {
        const TC = require('../src/utils/tradingCards');
        const c = (await q(`SELECT * FROM characters WHERE id = $1`, [cody]))[0];
        const msg = await TC.cardMessage({ id: G }, c, { side: 'front' });
        assert.ok(pids(msg).includes(`ui:pc:dl:${cody}`));
        const page = await require('../src/modules/roster').buildRosterPage({ id: G }, { division: 'mens', index: 0, includeRetired: false, userId: 'u1' });
        assert.ok(JSON.stringify(page.components.map((r) => r.toJSON())).includes('ui:pc:dl:'));
        const i = await click(`ui:pc:dl:${cody}`, { admin: false, user: 'u9' });
        const file = i.responses.flatMap((r) => r.p?.files || [])[0];
        assert.ok(file, 'a file'); assert.strictEqual(file.name, 'cody-rhodes.png');
        assert.ok(i.ephemeral || i.responses.some((r) => r.p?.flags & 64));
    });

    await t('🖼 Picture form in My wrestlers uploads a file (and warns about a background)', async () => {
        let i = await click(`ui:mw:p:${cody}`, { admin: false, user: 'u1' });
        const m = modalOf(i);
        assert.deepStrictEqual(m.inputs, ['pic', 'image_url']);
        const img = require('../src/utils/imageUrl');
        const real = img.downloadImage;
        img.downloadImage = async () => photoPng();
        i = await click(`ui:md:cp:${cody}`, { admin: false, user: 'u1', private: true, fields: { pic: { url: 'https://cdn/new.png', name: 'new.png', contentType: 'image/png', size: 1000 } } });
        img.downloadImage = real;
        assert.match(text(i), /Updated the picture for \*\*Cody Rhodes\*\*/);
        assert.match(text(i), /has a background/);
        assert.ok(ids(i).includes(`ui:pc:ask:${cody}`));
    });

    await t('🎨 custom wrestler ideas: @FNLW or the 🆕 screen → draft → the form opens filled in → extras saved', async () => {
        assert.strictEqual(A.route('make me a custom wrestler: a cursed 1920s magician').kind, 'customidea');
        script = () => say('{"name": "The Vanishing Vex", "division": "custom", "alignment": "heel", "bio": "A cursed 1920s magician who never speaks.", "finisher": "Final Act", "signatures": ["Smoke Bomb DDT", "Sawed in Half"], "billed_from": "Somewhere in 1927", "catchphrase": "Now you see me.", "theme_idea": "Creepy carnival waltz", "look": "Tux, top hat, white face paint"}');
        const p = await A.answer(G, 'u3', 'make me a custom wrestler: a cursed 1920s magician');
        script = null;
        assert.match(flat(p), /The Vanishing Vex/); assert.match(flat(p), /Smoke Bomb DDT, Sawed in Half/);
        const dd = pids(p).find((x) => x.startsWith('ui:mk:dd:'));
        let i = await click(dd, { admin: false, user: 'u9' });
        assert.match(text(i), /someone else's draft/);
        i = await click(dd, { admin: false, user: 'u3' });
        const m = modalOf(i);
        assert.match(m.id, /^ui:mkm:custom:/);
        assert.match(JSON.stringify(m.json), /The Vanishing Vex/); assert.match(JSON.stringify(m.json), /Final Act/);
        i = await click(m.id, { admin: false, user: 'u3', fields: { name: 'The Vanishing Vex', finisher: 'Final Act', bio: 'A cursed magician.', alignment: ['heel'] } });
        const c = (await q(`SELECT * FROM characters WHERE name = 'The Vanishing Vex'`))[0];
        assert.ok(c, 'sent to staff'); assert.strictEqual(c.status, 'pending');
        assert.strictEqual(c.signatures, 'Smoke Bomb DDT, Sawed in Half'); assert.strictEqual(c.billed_from, 'Somewhere in 1927');
        // the 🆕 screen has the ideas button, which opens a form
        i = await click('ui:mk:h', { admin: false, user: 'u3' });
        assert.ok(ids(i).includes('ui:mk:i'));
        i = await click('ui:mk:i', { admin: false, user: 'u3' });
        assert.strictEqual(modalOf(i).id, 'ui:mk:i');
        script = () => say('{"name": "Lady Lightning", "division": "custom_womens", "alignment": "face", "bio": "Fast.", "finisher": "Thunderclap", "signatures": ["Spark Kick"]}');
        i = await click('ui:mk:i', { admin: false, user: 'u3', fields: { idea: 'a superfast heroine' } });
        script = null;
        assert.match(text(i), /Lady Lightning/);
        assert.match(text(i), /Custom Women/);
    });

    await t('🌐 translate: Jimmy answers in your language; "@FNLW translate" on a reply; foreign promos get an English version', async () => {
        assert.ok(A.JIMMY_ASK_RULES.includes('same language'));
        assert.ok(GU.looksForeign('Eres un payaso y el domingo te voy a destruir en el ring, nadie te quiere'));
        assert.ok(!GU.looksForeign('You are a clown and on Sunday I am going to destroy you in the ring'));
        script = () => say('You are a clown and on Sunday I will destroy you.');
        const replies = [];
        const msg = { guildId: G, webhookId: null, content: `<@${BOT}> translate`, author: { id: 'u1', bot: false },
            guild: { members: { me: { roles: { botRole: { id: '555' } } } } }, mentions: { has: (u) => u?.id === BOT || u === BOT, users: new Map([[BOT, {}]]), roles: new Map() },
            attachments: new Map(), channel: { sendTyping: async () => {} }, reference: { messageId: 'm5' },
            fetchReference: async () => ({ id: 'm5', author: { id: 'u2' }, content: 'Eres un payaso y el domingo te voy a destruir.' }),
            reply: async (x) => { replies.push(x); return x; }, react: async () => {} };
        await A.onMessage({ user: { id: BOT } }, msg);
        script = null;
        assert.strictEqual(replies.length, 1);
        assert.match(flat(replies[0]), /Translated to English/); assert.match(flat(replies[0]), /clown/);
        assert.match(JSON.stringify(calls[calls.length - 1]), /Eres un payaso/);
        const p = await A.answer(G, 'u1', 'translate');
        assert.match(p.content, /Reply to the message/);
        // a promo in Spanish
        await f.pool.query(`UPDATE guilds SET ai_promo_channel_id = 'promo1' WHERE guild_id = $1`, [G]);
        script = () => say('Seth, on Sunday I am going to end you.');
        const before = sent.length;
        const pi = await click(`ui:mo:pm:${cody}`, { admin: false, user: 'u1', fields: { promo: 'Seth, el domingo voy a acabar contigo delante de todo el mundo. Nadie te va a salvar esta vez, payaso. Llevas meses hablando de mi familia, de mi legado y de mi nombre, pero cuando suene la campana vas a entender quien manda en esta empresa.' } });
        script = null;
        const post = sent.slice(before).find((m) => JSON.stringify(m).includes('cuts a promo'));
        assert.ok(post, `promo posted: ${text(pi)}`);
        assert.match(JSON.stringify(post), /In English/); assert.match(JSON.stringify(post), /end you/);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
