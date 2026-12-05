// 3.22.0: AI setup, Lil Jimmy (drafts that staff approve), Breaking News, Catch me up.
const assert = require('assert');
const f = require('./fixtures');
const { run, click, text, ids, sent, client, modalOf, lastPayload } = require('./mock');
const ai = require('../src/utils/ai');
const drafts = require('../src/utils/aiDrafts');
const { logMatch } = require('../src/utils/matchService');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const ADM = { admin: true, user: 'admin1' };
const OWN = { admin: true, user: 'owner1' }; // the server owner
const priv = (o) => ({ ...o, private: true });
const G = 'g1';
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const flush = () => new Promise((r) => setTimeout(r, 400));

const calls = [];
let reply = (body) => `AI says: ${body.messages[0].content.split('\n')[0]}`;
ai.setTransport(async (body) => { calls.push(body); return { content: [{ type: 'text', text: reply(body) }], usage: { input_tokens: 1000, output_tokens: 200 } }; });
ai.setClient(client);
const lastCall = () => calls[calls.length - 1];

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    const W = [];
    for (let k = 0; k < 8; k++) W.push(String(await f.makeChar(G, `p${k}`, `W${k}`, 'mens')));
    const US = await f.titleId(G, 'United States Championship');

    await t('admin panel has 🤖 AI & Lil Jimmy; settings show status, budget and channels', async () => {
        let i = await click('ui:ad:h', priv(ADM));
        assert.ok(ids(i).includes('ui:ai:h'), ids(i).join(' '));
        i = await click('ui:ai:h', priv(OWN));
        assert.match(text(i), /✅ \*\*Ready/);
        assert.match(text(i), /\$0\.00 of \$15\.00/);
        for (const x of ['ui:ai:say', 'ui:ai:news', 'ui:ai:lore', 'ui:ai:set', 'ui:ai:pause:on']) assert.ok(ids(i).includes(x), x);
        i = await click('ui:ai:set', priv(OWN));
        for (const x of ['ui:ai:chk', 'ui:ai:cap', 'ui:ai:auto:card', 'ui:ai:auto:titles', 'ui:ai:auto:question', 'ui:ai:auto:wotw', 'ui:ai:auto:interviews', 'ui:ai:auto:dirt']) assert.ok(ids(i).includes(x), x);
        // other staff: no money, no cap button, but they can still pause
        i = await click('ui:ai:h', priv(ADM));
        assert.doesNotMatch(text(i), /\$/);
        assert.ok(ids(i).includes('ui:ai:pause:on'));
        i = await click('ui:ai:set', priv(ADM));
        assert.ok(!ids(i).includes('ui:ai:cap'));
        i = await click('ui:ai:cap', priv(ADM));
        assert.match(text(i), /Only the server owner/);
        i = await click('ui:aim:cap', priv({ ...ADM, fields: { cap: '99' } }));
        assert.match(text(i), /Only the server owner/);
        const p = await click('ui:ai:h', priv({ admin: false, user: 'p1' }));
        assert.match(text(p), /admin|staff|permission/i);
    });

    await t('staff set channels, budget, lore and toggles', async () => {
        await click('ui:ai:chs:gm', priv({ ...ADM, values: ['gmchan'] }));
        let i = await click('ui:ai:cap', priv(OWN));
        assert.strictEqual(modalOf(i).id, 'ui:aim:cap');
        i = await click('ui:aim:cap', priv({ ...OWN, fields: { cap: '$12' } }));
        assert.match(text(i), /set to \$12\.00/);
        i = await click('ui:aim:cap', priv({ ...OWN, fields: { cap: 'lots' } }));
        assert.match(text(i), /number from 0 to 100/);
        i = await click('ui:ai:lore', priv(ADM));
        assert.match(JSON.stringify(modalOf(i).json), /Steve Jefferson/, 'default lore is pre-filled');
        await click('ui:aim:lore', priv({ ...ADM, fields: { lore: 'Steve Jefferson is the first 3x Prime Time Universal Champion. Murda Mafia forever.' } }));
        i = await click('ui:ai:auto:wotw', priv(ADM));
        assert.match(text(i), /⚪ 🏅 Wrestler of the Week/);
        await click('ui:ai:auto:wotw', priv(ADM));
        const g = (await q(`select * from guilds where guild_id=$1`, [G]))[0];
        assert.strictEqual(g.ai_gm_channel_id, 'gmchan');
        assert.strictEqual(Number(g.ai_cap_usd), 12);
        assert.match(g.ai_lore, /Murda Mafia/);
        assert.strictEqual(g.ai_auto_wotw, true);
    });

    await t('📣 Lil Jimmy says: a private draft; ✅ Post sends it to his channel in his voice', async () => {
        const i0 = await click('ui:ai:say', priv(ADM));
        assert.strictEqual(modalOf(i0).id, 'ui:aim:say');
        const i = await click('ui:aim:say', priv({ ...ADM, fields: { what: 'Roman Reigns gets a US title shot next Friday.' } }));
        const sys = lastCall().system;
        assert.match(sys, /You are Lil Jimmy/);
        assert.match(sys, /Murda Mafia/, 'lore is in every prompt');
        assert.match(sys, /Use ONLY the facts/);
        assert.match(lastCall().messages[0].content, /Roman Reigns gets a US title shot/);
        assert.match(lastPayload(i).embeds[0].data.author.name, /Draft · Lil Jimmy announcement · as 👔 Lil Jimmy/);
        const d = (await q(`select * from ai_drafts order by id desc limit 1`))[0];
        for (const x of ['p', 'r', 'v', 'e', 'x']) assert.ok(ids(i).includes(`ui:aid:${x}:${d.id}`), x);
        const before = sent.length;
        const p = await click(`ui:aid:p:${d.id}`, priv(ADM));
        assert.match(text(p), /Posted in <#gmchan>/);
        const m = sent.slice(before).find((s) => s.channelId === 'gmchan');
        assert.ok(m, 'posted in the GM channel');
        assert.match(m.payload.embeds[0].data.author.name, /Lil Jimmy · FNLW General Manager/);
        assert.strictEqual((await q(`select status from ai_drafts where id=$1`, [d.id]))[0].status, 'posted');
        const again = await click(`ui:aid:p:${d.id}`, priv(ADM));
        assert.match(text(again), /already/);
    });

    await t('🔄 Try again, 🔁 other voice, ✏️ Edit and ✖ Skip', async () => {
        const i = await click('ui:aim:news', priv({ ...ADM, fields: { what: 'Cody Rhodes is suspended for a week.' } }));
        assert.match(lastCall().system, /breaking news alerts/);
        const d = (await q(`select * from ai_drafts order by id desc limit 1`))[0];
        assert.deepStrictEqual([d.kind, d.voice], ['news', 'news']);
        assert.match(JSON.stringify(lastPayload(i).components), /Write as Lil Jimmy/);
        reply = () => 'Second try';
        let r = await click(`ui:aid:r:${d.id}`, priv(ADM));
        assert.match(text(r), /Second try/);
        reply = () => 'Jimmy version';
        r = await click(`ui:aid:v:${d.id}`, priv(ADM));
        assert.match(text(r), /Jimmy version/);
        assert.match(lastCall().system, /You are Lil Jimmy/);
        assert.strictEqual((await q(`select voice, kind from ai_drafts where id=$1`, [d.id]))[0].voice, 'gm');
        const e = await click(`ui:aid:e:${d.id}`, priv(ADM));
        assert.strictEqual(modalOf(e).id, `ui:aim:ed:${d.id}`);
        r = await click(`ui:aim:ed:${d.id}`, priv({ ...ADM, fields: { body: 'My own words' } }));
        assert.match(text(r), /My own words/);
        r = await click(`ui:aid:x:${d.id}`, priv(ADM));
        assert.match(text(r), /Skipped/);
        assert.strictEqual((await q(`select status from ai_drafts where id=$1`, [d.id]))[0].status, 'skipped');
        // breaking news falls back to Lil Jimmy's channel; its own channel when set
        const d2 = await drafts.createDraft(G, { kind: 'news', facts: 'x', createdBy: 'admin1' });
        const before = sent.length;
        await click(`ui:aid:p:${d2.id}`, priv(ADM));
        const m = sent.slice(before)[0];
        assert.strictEqual(m.channelId, 'gmchan');
        assert.match(m.payload.embeds[0].data.title, /BREAKING NEWS/);
        reply = (body) => `AI says: ${body.messages[0].content.split('\n')[0]}`;
    });

    await t('automatic drafts go to the staff channel: title change, upset, card posted, after-show question', async () => {
        await f.pool.query(`update guilds set admin_channel_id='staffchan' where guild_id=$1`, [G]);
        await run('reign', 'add', { title: US, won_date: '2026-01-01', character: W[0] }, ADM);
        let before = sent.length;
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[0], W[1]], winnerIndex: 1, titleValue: US, actor: 'a' });
        await flush();
        let m = sent.slice(before).find((s) => s.channelId === 'staffchan');
        assert.ok(m, 'a draft reached the staff channel');
        assert.match(JSON.stringify(m.payload), /Title change/);
        assert.match(lastCall().messages[0].content, /New champion: W1 won the United States Championship/);
        assert.match(lastCall().messages[0].content, /Previous champion: W0/);
        // upset: W2 is 0-6, W3 is 6-0
        for (let k = 0; k < 6; k++) await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[3], W[2]], winnerIndex: 0, overrideCooldown: true, actor: 'a' });
        await flush();
        before = sent.length;
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[2], W[3]], winnerIndex: 0, overrideCooldown: true, actor: 'a' });
        await flush();
        m = sent.slice(before).find((s) => s.channelId === 'staffchan');
        assert.ok(m, 'upset draft');
        assert.match(JSON.stringify(m.payload), /Big upset/);
        assert.match(lastCall().messages[0].content, /W2 0-6/);
        // card posted
        await run('card', 'add', { brand: 'raw', match_type: 'singles', wrestler1: W[4], wrestler2: W[5], title: US }, ADM).catch(() => null);
        await run('card', 'add', { brand: 'raw', match_type: 'singles', wrestler1: W[6], wrestler2: W[7] }, ADM);
        before = sent.length;
        drafts.cardPosted(G, 'raw');
        await flush();
        m = sent.slice(before).find((s) => s.channelId === 'staffchan');
        assert.ok(m, 'card draft');
        assert.match(lastCall().messages[0].content, /W6/);
        // the same card again: no second draft
        before = sent.length;
        drafts.cardPosted(G, 'raw');
        await flush();
        assert.ok(!sent.slice(before).some((s) => s.channelId === 'staffchan'), 'no duplicate');
        // after-show question once every card match is logged
        const r1 = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[6], W[7]], winnerIndex: 0, overrideCooldown: true, actor: 'a' });
        await flush();
        await f.pool.query(`update card_draft_matches set match_id = $1 where match_id is null`, [r1.matchId]);
        before = sent.length;
        drafts.showFinished(G, 'raw');
        await flush();
        m = sent.slice(before).find((s) => s.channelId === 'staffchan');
        assert.ok(m, 'question draft');
        assert.match(JSON.stringify(m.payload), /After-show discussion question/);
        assert.match(lastCall().messages[0].content, /W6 def\. W7/);
        // turned off: nothing
        await f.pool.query(`update guilds set ai_auto_titles=false where guild_id=$1`, [G]);
        before = sent.length;
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[0], W[1]], winnerIndex: 0, titleValue: US, overrideCooldown: true, actor: 'a' });
        await flush();
        assert.ok(!sent.slice(before).some((s) => s.channelId === 'staffchan'));
        await f.pool.query(`update guilds set ai_auto_titles=true where guild_id=$1`, [G]);
    });

    await t('Wrestler of the Week draft from the week\'s records', async () => {
        const g = (await q(`select * from guilds where guild_id=$1`, [G]))[0];
        const before = sent.length;
        await drafts.weeklyWotw(g, '2026-W49');
        assert.ok(sent.slice(before).some((s) => s.channelId === 'staffchan'));
        assert.match(lastCall().messages[0].content, /W3 \(Men's\): 6-1/);
    });

    await t('🗞 Catch me up: on Home, period buttons, AI summary from real results, cached', async () => {
        let i = await click('ui:h:home', priv({ admin: false, user: 'p5' }));
        assert.ok(ids(i).includes('ui:cu:h'));
        i = await click('ui:cu:h', priv({ admin: false, user: 'p5' }));
        for (const d of [1, 3, 7, 14, 30]) assert.ok(ids(i).includes(`ui:cu:d:${d}`));
        const n = calls.length;
        reply = () => '👑 W1 is the new US Champion!';
        i = await click('ui:cu:d:7', priv({ admin: false, user: 'p5' }));
        assert.match(text(i), /W1 is the new US Champion/);
        assert.match(text(i), /only you see this/);
        assert.strictEqual(calls.length, n + 1);
        assert.match(lastCall().system, /catch me up/i);
        assert.match(lastCall().messages[0].content, /W1 def\. W0 .*NEW CHAMPION/);
        assert.match(lastCall().messages[0].content, /Current champions:/);
        i = await click('ui:cu:d:7', priv({ admin: false, user: 'p6' }));
        assert.strictEqual(calls.length, n + 1, 'second person within 30 minutes gets the saved summary');
        reply = (body) => `AI says: ${body.messages[0].content.split('\n')[0]}`;
    });

    await t('Catch me up: quiet period costs nothing; 5 a day per player', async () => {
        await f.pool.query(`update matches set created_at = now() - interval '20 days'`);
        const n = calls.length;
        let i = await click('ui:cu:d:1', priv({ admin: false, user: 'p5' }));
        assert.match(text(i), /quiet stretch/);
        assert.strictEqual(calls.length, n);
        await f.pool.query(`insert into ai_usage (guild_id, feature, user_discord_id) select 'g1','catchup','p7' from generate_series(1,5)`);
        i = await click('ui:cu:d:30', priv({ admin: false, user: 'p7' }));
        assert.match(text(i), /5 times today/);
    });

    await t('budget, pause and no key: friendly messages, automatic drafts stay quiet', async () => {
        await f.pool.query(`update guilds set ai_paused=true where guild_id=$1`, [G]);
        let i = await click('ui:aim:say', priv({ ...ADM, fields: { what: 'x' } }));
        assert.match(text(i), /paused/);
        await f.pool.query(`update guilds set ai_paused=false where guild_id=$1`, [G]);
        await f.pool.query(`insert into ai_usage (guild_id, feature, cost_usd) values ('g1','x',12)`);
        i = await click('ui:aim:say', priv({ ...ADM, fields: { what: 'x' } }));
        assert.match(text(i), /budget/);
        i = await click('ui:ai:h', priv(OWN));
        assert.match(text(i), /Monthly budget used/);
        i = await click('ui:ai:h', priv(ADM));
        assert.match(text(i), /Resting until the 1st/);
        assert.doesNotMatch(text(i), /\$/);
        const before = sent.length;
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[0], W[1]], winnerIndex: 1, titleValue: US, overrideCooldown: true, actor: 'a' });
        await flush();
        assert.ok(!sent.slice(before).some((s) => s.channelId === 'staffchan'));
        // spend is counted from real token use
        const cost = ai.costOf('claude-sonnet-5-5', { input_tokens: 1e6, output_tokens: 1e6 });
        assert.strictEqual(cost, 12);
        ai.setTransport(null);
        const key = process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_API_KEY;
        i = await click('ui:ai:h', priv(ADM));
        assert.match(text(i), /Not set up yet/);
        i = await click('ui:cu:d:30', priv({ admin: false, user: 'p8' }));
        assert.match(text(i), /aren't set up yet|quiet stretch/);
        if (key) process.env.ANTHROPIC_API_KEY = key;
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await new Promise((r) => setTimeout(r, 300));
    await f.pool.end();
    process.exit();
})();
