// 4.5.0: league systems. Round-robin tournaments, missed matches & switches (player + staff only), character sheet,
// hidden popularity, momentum (promos, social, interviews, wins, fade, caps, copy-paste, staff changes, Promo of the
// Week, bounty, hot list, title-shot hints) and the PLE planner (countdown, qualifiers, #1 contenders, champions
// check, build-up posts, press conference).
const assert = require('assert');
const f = require('./fixtures');
const { run, click, text, ids, modalOf, sent, client } = require('./mock');
const { logMatch, undoMatch } = require('../src/utils/matchService');
const svc = require('../src/utils/cardService');
const ai = require('../src/utils/ai');
const M = require('../src/utils/momentum');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const ADM = { admin: true, user: 'admin1' };
const P = (u) => ({ admin: false, user: u });
const priv = (o) => ({ ...o, private: true });
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const posts = (ch) => sent.filter((m) => m.channelId === ch).map((m) => [m.payload.content, ...(m.payload.embeds || []).map((e) => { const j = e.toJSON ? e.toJSON() : e.data || e; return `${j.title || ''} ${j.description || ''} ${j.author?.name || ''}`; })].join(' '));
let lastPrompt = '';
ai.setTransport(async (body) => { lastPrompt = `${body.system}\n${body.messages[0].content}`; return { content: [{ type: 'text', text: '**Jimmy Jefferson:** Big night!' }], usage: { input_tokens: 10, output_tokens: 10 } }; });
ai.setClient(client);
const PROMO = 'I have been in this business longer than anyone in that locker room and every single week I walk out there and prove why I am the best wrestler alive. Next week you will all find out what happens when you step into my ring.';

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    await f.pool.query(`UPDATE guilds SET pending_channel_id = 'approvals', admin_channel_id = 'staffroom', ai_news_channel_id = 'news', ai_promo_channel_id = 'promos' WHERE guild_id = $1`, [G]);
    const W = {};
    for (const n of ['Cody', 'Seth', 'Drew', 'Punk', 'Sami', 'Kevin']) W[n] = await f.makeChar(G, `u${n}`, n, 'mens');
    const US = await f.titleId(G, 'United States Championship');

    await t('🏟 round robin: create, pick blocks (2 or 4), start; block matches only; draws count 1; tables with head-to-head; block winners meet in the final', async () => {
        let i = await run('tournament', 'create', { name: 'G1 Climax', division: 'mens', first_round: 'round_robin' });
        assert.match(text(i), /round robin[\s\S]*Pick blocks/);
        const tid = (await q(`SELECT id FROM tournaments`))[0].id;
        for (const n of Object.keys(W)) await f.pool.query(`INSERT INTO tournament_entrants (tournament_id, character_id) VALUES ($1,$2)`, [tid, W[n]]);
        i = await click(`ui:tn:v:${tid}`, priv(ADM));
        assert.ok(ids(i).includes(`ui:tn:g:${tid}`), '🎯 Pick blocks');
        i = await click(`ui:tn:g:${tid}`, priv(ADM));
        assert.match(text(i), /2 blocks[\s\S]*Block A[\s\S]*Block B/);
        i = await click(`ui:tn:gb:${tid}:4`, priv(ADM));
        assert.match(text(i), /4 blocks/);
        await click(`ui:tn:gb:${tid}:2`, priv(ADM));
        i = await click(`ui:tn:gm:${tid}:1`, priv(ADM));
        assert.match(text(i), /Block A:\*\* pick up to 8/);
        i = await click(`ui:tn:gs:${tid}:1`, priv({ ...ADM, values: [W.Cody, W.Seth, W.Drew] }));
        assert.match(text(i), /Block A: Cody, Drew, Seth|Block A: .*Cody/);
        const T = require('../src/utils/tournamentUtils');
        const res = await T.startTournament(G, tid);
        assert.ok(res.roundRobin && res.blocks === 2 && res.blockMatches === 6);
        const blockA = await q(`SELECT a_id, b_id FROM tournament_matches WHERE tournament_id = $1 AND round = 0 AND block = 1`, [tid]);
        assert.ok(blockA.every((m) => [W.Cody, W.Seth, W.Drew].includes(String(m.a_id))));
        // Block A: Cody beats Seth, Cody draws Drew, Drew beats Seth → Cody 3, Drew 3 (draw between them), wins 1 each → name: Cody
        let r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W.Cody, W.Seth], winnerIndex: 0, actor: 'a', overrideCooldown: true });
        assert.ok(r.tournament?.roundRobin && !r.tournament.blockDone);
        r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W.Cody, W.Drew], resultType: 'draw', actor: 'a', overrideCooldown: true });
        assert.ok(r.tournament?.draw, 'draw counted');
        // the decide panel can record the last one (with a Draw button for block matches)
        i = await click(`ui:tn:d:${tid}:0`, priv(ADM));
        assert.match(text(i), /Block A/);
        assert.match(JSON.stringify(i.responses), /Draw \(1 point each\)/);
        const last = (await q(`SELECT id FROM tournament_matches WHERE tournament_id = $1 AND round = 0 AND winner_id IS NULL AND NOT is_draw AND block = 1`, [tid]))[0].id;
        r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W.Drew, W.Seth], winnerIndex: 0, actor: 'a', overrideCooldown: true });
        assert.ok(r.tournament.blockDone && r.tournament.blockWinner === 'Cody', JSON.stringify(r.tournament));
        assert.ok(last);
        let fin = (await q(`SELECT a_id, b_id FROM tournament_matches WHERE tournament_id = $1 AND round = 1`, [tid]))[0];
        assert.strictEqual(String(fin.a_id), W.Cody);
        // undoing a block result takes the winner back out of the final
        await undoMatch(G, r.matchId, 'a');
        fin = (await q(`SELECT a_id FROM tournament_matches WHERE tournament_id = $1 AND round = 1`, [tid]))[0];
        assert.strictEqual(fin.a_id, null);
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W.Drew, W.Seth], winnerIndex: 0, actor: 'a', overrideCooldown: true });
        // Block B by draws through the decide panel
        const bms = await q(`SELECT id FROM tournament_matches WHERE tournament_id = $1 AND round = 0 AND block = 2 ORDER BY slot`, [tid]);
        i = await click(`ui:tn:w:${tid}:${bms[0].id}:1`, priv(ADM));
        i = await click(`ui:tn:w:${tid}:${bms[1].id}:0`, priv(ADM));
        assert.match(text(i), /Draw recorded in Block B/);
        i = await click(`ui:tn:w:${tid}:${bms[2].id}:2`, priv(ADM));
        assert.match(text(i), /Block B is finished/);
        fin = (await q(`SELECT a_id, b_id FROM tournament_matches WHERE tournament_id = $1 AND round = 1`, [tid]))[0];
        assert.ok(fin.a_id && fin.b_id, 'both block winners are in the final');
        i = await click(`ui:tn:v:${tid}`, priv(ADM));
        assert.match(text(i), /block standings[\s\S]*Block A[\s\S]*👑 \*\*Cody\*\*: 3 pts[\s\S]*Block B/);
        assert.ok(!ids(i).includes(`ui:tn:e:${tid}`), 'no ✏️ Edit bracket for a round robin');
        const finalists = [String(fin.a_id), String(fin.b_id)];
        r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: finalists, winnerIndex: 0, actor: 'a', overrideCooldown: true });
        assert.ok(r.tournament?.finished);
        assert.strictEqual((await q(`SELECT status FROM tournaments WHERE id = $1`, [tid]))[0].status, 'finished');
    });

    await t('📈 momentum: wins give momentum (title wins more), undoing the match takes it back; it fades', async () => {
        await f.pool.query(`DELETE FROM momentum_events`);
        const r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W.Sami, W.Kevin], winnerIndex: 0, actor: 'a', overrideCooldown: true });
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W.Kevin, W.Punk], winnerIndex: 0, titleValue: US, actor: 'a', overrideCooldown: true });
        let sc = await M.scores(G);
        assert.strictEqual(sc.get(W.Sami), 3);
        assert.strictEqual(sc.get(W.Kevin), 8);
        await undoMatch(G, r.matchId, 'a');
        sc = await M.scores(G);
        assert.ok(!sc.get(W.Sami));
        // 14 days old = half
        await f.pool.query(`UPDATE momentum_events SET created_at = now() - interval '14 days' WHERE character_id = $1`, [W.Kevin]);
        assert.strictEqual((await M.scores(G)).get(W.Kevin), 4);
    });

    await t('🎤 Cut a promo: posts as the wrestler, +momentum; too short, copy-paste, cooldown and daily cap are enforced', async () => {
        let i = await click('ui:mo:p', priv(P('uCody')));
        assert.deepStrictEqual(modalOf(i).inputs, ['promo']);
        i = await click(`ui:mo:pm:${W.Cody}`, priv({ ...P('uCody'), fields: { promo: 'Too short.' } }));
        assert.match(text(i), /at least 200 characters/);
        i = await click(`ui:mo:pm:${W.Seth}`, priv({ ...P('uCody'), fields: { promo: PROMO } }));
        assert.match(text(i), /your own wrestler/);
        i = await click(`ui:mo:pm:${W.Cody}`, priv({ ...P('uCody'), fields: { promo: PROMO } }));
        assert.match(text(i), /Posted in <#promos>[\s\S]*\+5 momentum\*\* for Cody/);
        assert.ok(posts('promos').some((p) => /Cody cuts a promo[\s\S]*best wrestler alive/.test(p) || /best wrestler alive[\s\S]*Cody cuts a promo/.test(p)));
        i = await click(`ui:mo:pm:${W.Cody}`, priv({ ...P('uCody'), fields: { promo: `${PROMO.toUpperCase()}!!` } }));
        assert.match(text(i), /Copy-pasted/);
        i = await click(`ui:mo:pm:${W.Cody}`, priv({ ...P('uCody'), fields: { promo: `${PROMO} And one more thing, Seth.` } }));
        assert.match(text(i), /No momentum this time: Cody cut a promo less than 6 hours ago/);
        // daily cap from talking (15)
        await M.saveSettings(G, { promo_cooldown_h: 0 });
        for (let k = 0; k < 3; k++) await click(`ui:mo:pm:${W.Cody}`, priv({ ...P('uCody'), fields: { promo: `${PROMO} Round ${k} goes to me.` } }));
        const talk = await q(`SELECT SUM(points)::int AS n FROM momentum_events WHERE character_id = $1 AND source = 'promo'`, [W.Cody]);
        assert.strictEqual(talk[0].n, 15, 'capped at 15 a day');
        i = await click(`ui:mo:pm:${W.Cody}`, priv({ ...P('uCody'), fields: { promo: `${PROMO} This is the last one tonight.` } }));
        assert.match(text(i), /daily cap \(15\) is reached/);
    });

    await t('📈 hot list for everyone, momentum on the profile; staff: add/take away, settings, Promo of the Week, title-shot hints', async () => {
        let i = await click('ui:mo:hl:all', priv(P('uSeth')));
        assert.match(text(i), /Hot list[\s\S]*🔥 \*\*Cody\*\*/);
        i = await click(`ui:w:o:${W.Cody}`, priv(P('uSeth')));
        assert.match(text(i), /Momentum:\*\* \d+ \(#1 in Men's\)/);
        i = await click('ui:mo:s', priv(P('uSeth')));
        assert.match(text(i), /admins|staff/i);
        i = await click('ui:pk:mo+:0', priv({ ...ADM, values: [W.Punk] }));
        assert.deepStrictEqual(modalOf(i).inputs, ['points', 'reason']);
        i = await click(`ui:mo:am:${W.Punk}`, priv({ ...ADM, fields: { points: '0' } }));
        assert.match(text(i), /not 0/);
        i = await click(`ui:mo:am:${W.Punk}`, priv({ ...ADM, fields: { points: '20', reason: 'Great promo on stream' } }));
        assert.match(text(i), /\+20 momentum for Punk \(now 20\)/);
        i = await click(`ui:mo:am:${W.Punk}`, priv({ ...ADM, fields: { points: '-5' } }));
        assert.match(text(i), /-5 momentum for Punk \(now 15\)/);
        i = await click('ui:mo:se:2', priv({ ...ADM, fields: { promo_min: '50', promo_cooldown_h: '2', daily_cap: '20', half_life_days: '0', bounty: '15' } }));
        assert.match(text(i), /from 1 to 365/);
        i = await click('ui:mo:se:2', priv({ ...ADM, fields: { promo_min: '50', promo_cooldown_h: '2', daily_cap: '20', half_life_days: '21', bounty: '15' } }));
        assert.match(text(i), /at least 50 characters, 2h apart · at most 20 a day[\s\S]*every 21 days/);
        i = await click('ui:mo:pw', priv(ADM));
        assert.ok(ids(i).includes('ui:mo:pws'));
        const promo = (await q(`SELECT id FROM promos ORDER BY id LIMIT 1`))[0].id;
        i = await click('ui:mo:pws', priv({ ...ADM, values: [String(promo)] }));
        assert.match(text(i), /Cody: Promo of the Week, \+10 momentum/);
        assert.ok(posts('news').some((p) => /PROMO OF THE WEEK[\s\S]*Cody/.test(p)));
        i = await click('ui:mo:th', priv(ADM));
        assert.match(text(i), /Title-shot hints[\s\S]*United States Championship[\s\S]*Cody/);
    });

    await t('💰 a momentum bounty pays out in momentum', async () => {
        await f.pool.query(`INSERT INTO bounties (guild_id, target_id, reward_kind, created_by) VALUES ($1,$2,'momentum','admin1')`, [G, W.Sami]);
        const b = (await q(`SELECT id FROM bounties`))[0].id;
        const before = (await M.scores(G)).get(W.Seth) || 0;
        const i = await click(`ui:pk:sbc:${b}`, priv({ ...ADM, values: [W.Seth] }));
        assert.match(text(i), /\+15 momentum/);
        assert.strictEqual((await M.scores(G)).get(W.Seth), before + 15);
    });

    await t('🔒 missed matches and switches show only to the player and staff; ⭐ popularity only to staff (and it feeds the AI)', async () => {
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W.Seth, W.Punk], winnerIndex: 0, finish: 'walkover', actor: 'a', overrideCooldown: true });
        let i = await click(`ui:w:o:${W.Punk}`, priv(P('uPunk')));
        assert.match(text(i), /Missed matches \(no-shows\):\*\* 1[\s\S]*Character switches/);
        assert.doesNotMatch(text(i), /Popularity/);
        i = await click(`ui:w:o:${W.Punk}`, priv(P('uCody')));
        assert.doesNotMatch(text(i), /Missed matches/);
        i = await click(`ui:ws:pop:${W.Punk}`, priv(ADM));
        assert.deepStrictEqual(modalOf(i).inputs, ['pop']);
        i = await click(`ui:ws:pop:${W.Punk}`, priv({ ...ADM, fields: { pop: '150' } }));
        assert.match(text(i), /1 to 100/);
        i = await click(`ui:ws:pop:${W.Punk}`, priv({ ...ADM, fields: { pop: '85' } }));
        assert.match(text(i), /Popularity: 85 \(main-eventer/);
        i = await click(`ui:w:o:${W.Punk}`, priv(ADM));
        assert.match(text(i), /Popularity:\*\* 85/);
        const { starLabel } = M;
        assert.match(starLabel(85), /main-eventer/);
    });

    await t('📋 character sheet: hometown and height & weight (optional) on the story form and the profile', async () => {
        let i = await click(`ui:mw:s:${W.Drew}`, priv(P('uDrew'))).catch(() => null);
        const { requireEditable } = {}; void requireEditable;
        i = await click(`ui:md:cs:${W.Drew}`, priv({ ...P('uDrew'), fields: { signatures: 'Claymore, Future Shock DDT', catchphrase: '', billed_from: 'Ayr, Scotland', height_weight: '6\'5", 275 lbs', story: '' } }));
        const c = (await q(`SELECT billed_from, height_weight, signatures FROM characters WHERE id = $1`, [W.Drew]))[0];
        assert.strictEqual(c.billed_from, 'Ayr, Scotland');
        assert.strictEqual(c.height_weight, '6\'5", 275 lbs');
        i = await click(`ui:w:o:${W.Drew}`, priv(P('uCody')));
        assert.match(text(i), /Billed from:\*\* Ayr, Scotland · 6'5", 275 lbs[\s\S]*Signatures:\*\* Claymore/);
    });

    await t('🎪 PLE planner: plan, brands, countdown on Home, qualifiers, #1 contenders, champions check, build-up posts, press conference', async () => {
        let i = await click('ui:pe:l', priv(ADM));
        assert.ok(ids(i).includes('ui:pe:n'));
        i = await click('ui:pe:n', priv(ADM));
        assert.deepStrictEqual(modalOf(i).inputs, ['name', 'date']);
        i = await click('ui:pe:n', priv({ ...ADM, fields: { name: 'WrestleMania', date: '2026-13-01' } }));
        assert.match(text(i), /real date|year-month-day/);
        const soon = new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10);
        i = await click('ui:pe:n', priv({ ...ADM, fields: { name: 'WrestleMania', date: soon } }));
        assert.match(text(i), /WrestleMania planned[\s\S]*in \*\*5 days\*\*/);
        const pid = (await q(`SELECT id FROM ples`))[0].id;
        i = await click(`ui:pe:bs:${pid}`, priv({ ...ADM, values: ['raw'] }));
        assert.match(text(i), /Brands saved[\s\S]*RAW/);
        i = await click('ui:h:home', priv(P('uCody')));
        assert.match(text(i), /🎪 \*\*WrestleMania\*\* is in \*\*5 days\*\*/);
        // qualifier
        i = await click(`ui:pe:qa:${pid}`, priv({ ...ADM, fields: { label: 'Money in the Bank spot' } }));
        const qid = (await q(`SELECT id FROM ple_qualifiers`))[0].id;
        i = await click(`ui:pk:peq:${pid}.${qid}`, priv({ ...ADM, values: [W.Sami] }));
        assert.match(text(i), /Sami qualified[\s\S]*✅ Money in the Bank spot: \*\*Sami\*\*/);
        // champions check: Kevin holds the US title; not booked yet
        assert.match(text(i), /Champions check[\s\S]*❌ \*\*United States Championship\*\*: Kevin isn't booked yet/);
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [W.Kevin, W.Drew], titleId: US });
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [W.Cody, W.Seth] });
        i = await click(`ui:pe:v:${pid}`, priv(ADM));
        assert.match(text(i), /✅ \*\*United States Championship\*\*: Kevin defends/);
        assert.match(text(i), /The card \(2\)[\s\S]*Kevin vs Drew/);
        // #1 contenders listed
        const { setContender } = require('../src/utils/contenderLogic');
        const { requireTitle } = require('../src/utils/titleLogic');
        await setContender(f.pool, { guildId: G, title: await requireTitle(G, US), subject: { type: 'character', id: W.Punk }, subjectDivision: 'mens', earnedVia: 'admin_award', awardedBy: 'admin1' });
        i = await click(`ui:pe:v:${pid}`, priv(ADM));
        assert.match(text(i), /#1 contenders[\s\S]*\*\*Punk\*\* for the United States Championship/);
        // build-up posts: only new matches each time
        i = await click(`ui:pe:an:${pid}`, priv(ADM));
        assert.match(text(i), /2 matches announced/);
        assert.ok(posts('news').some((p) => /OFFICIAL FOR WRESTLEMANIA[\s\S]*Kevin vs Drew[\s\S]*Cody vs Seth/.test(p)));
        i = await click(`ui:pe:an:${pid}`, priv(ADM));
        assert.match(text(i), /already announced/);
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [W.Sami, W.Punk] });
        i = await click(`ui:pe:an:${pid}`, priv(ADM));
        assert.match(text(i), /1 match announced/);
        // make it the show
        i = await click(`ui:pe:ws:${pid}`, priv(ADM));
        assert.strictEqual((await q(`SELECT name FROM card_shows WHERE guild_id = $1 AND brand = 'raw'`, [G]))[0].name, 'WrestleMania');
        // press conference (AI draft)
        i = await click(`ui:pe:pc:${pid}`, priv(ADM));
        assert.match(text(i), /press conference/);
        assert.match(lastPrompt, /Jimmy Jefferson[\s\S]*Press conference for WrestleMania[\s\S]*Kevin vs Drew[\s\S]*Punk \(.*main-eventer/);
        // members can look but not edit
        i = await click(`ui:pe:v:${pid}`, priv(P('uCody')));
        assert.ok(!ids(i).includes(`ui:pe:an:${pid}`));
        i = await click(`ui:pe:an:${pid}`, priv(P('uCody')));
        assert.match(text(i), /admins|staff/i);
    });

    await t('📱 social posts and interviews earn momentum', async () => {
        await M.saveSettings(G, { daily_cap: 100 });
        const before = (await M.scores(G)).get(W.Sami) || 0;
        const r = await M.award(G, W.Sami, (await M.settings(G)).social, 'social', { ref: 'social:1' });
        assert.strictEqual(r.points, 2);
        const again = await M.award(G, W.Sami, 2, 'social', { ref: 'social:1' });
        assert.strictEqual(again.points, 0, 'counted once');
        assert.strictEqual((await M.scores(G)).get(W.Sami), before + 2);
        const src = require('fs').readFileSync(require.resolve('../src/utils/aiStudio'), 'utf8');
        assert.match(src, /'social', \{ reason: 'Social media post'/);
        assert.match(src, /'interview', \{ reason: 'Answered an interview'/);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
