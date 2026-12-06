// 4.0.0: /liljimmy, connected storylines, 🔥 Storylines, player tips, backstage segments, FNLW Weekly, title shot candidates, team statements.
const assert = require('assert');
const f = require('./fixtures');
const { run, click, text, ids, sent, client, modalOf, lastPayload } = require('./mock');
const ai = require('../src/utils/ai');
const st = require('../src/utils/aiStudio');
const drafts = require('../src/utils/aiDrafts');
const asst = require('../src/utils/aiAssistant');
const { logMatch } = require('../src/utils/matchService');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 8).join('\n       ')); }
}
const ADM = { admin: true, user: 'admin1' };
const priv = (o) => ({ ...o, private: true });
const P = (u) => ({ admin: false, user: u });
const G = 'g1';
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const flush = () => new Promise((r) => setTimeout(r, 400));
const after = (n) => sent.slice(n);

const calls = [];
let script = null; // for /liljimmy: a list of replies to give, in order
ai.setTransport(async (body) => {
    calls.push(body);
    if (body.tools) {
        const r = script.shift();
        return { ...r, usage: { input_tokens: 800, output_tokens: 120 } };
    }
    const p = body.messages[0].content;
    let out = 'AI text.';
    if (/Write exactly 3/.test(p)) out = 'Q one?\nQ two?\nQ three?';
    else if (/Set the scene/.test(p)) out = 'Intro.\n---\nOutro.';
    else if (/social media post/.test(body.system) || /official statement/.test(body.system)) out = `Posted: ${p.split('\n')[0]}`;
    else if (/backstage segments/.test(body.system)) out = '*The locker room door swings open.*\n**W0:** "You\'re next."';
    else if (/FNLW Weekly/.test(body.system)) out = '📺 **The biggest story**: lots happened.';
    else if (/top 3 candidates/.test(p)) out = '**W3** has earned it.';
    return { content: [{ type: 'text', text: out }], usage: { input_tokens: 300, output_tokens: 80 } };
});
ai.setClient(client);

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    const W = [];
    for (let k = 0; k < 8; k++) W.push(String(await f.makeChar(G, `p${k}`, `W${k}`, 'mens')));
    const US = await f.titleId(G, 'United States Championship');
    await f.pool.query(`update guilds set admin_channel_id='staffchan', ai_gm_channel_id='gmchan', ai_promo_channel_id='promochan', ai_social_channel_id='socialchan', ai_dirt_channel_id='dirtchan' where guild_id=$1`, [G]);

    await t('/liljimmy: staff only, hidden by default, only in its channel', async () => {
        const cmd = require('../src/commands/staffjimmy').data.toJSON();
        assert.strictEqual(cmd.default_member_permissions, '32', 'Manage Server');
        let i = await run('staffjimmy', null, { ask: 'hi' }, P('p1'));
        assert.match(text(i), /admin|staff|permission/i);
        i = await run('staffjimmy', null, { ask: 'hi' }, ADM);
        assert.match(text(i), /Pick \/staffjimmy's channel first/);
        await click('ui:ai:chs:assistant', priv({ ...ADM, values: ['otherchan'] }));
        i = await run('staffjimmy', null, { ask: 'hi' }, ADM);
        assert.match(text(i), /works in <#otherchan>/);
        await click('ui:ai:chs:assistant', priv({ ...ADM, values: ['chan1'] }));
    });

    await t('/liljimmy looks things up with tools and answers plainly', async () => {
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[0], W[1]], winnerIndex: 0, actor: 'a' });
        script = [
            { content: [{ type: 'tool_use', id: 't1', name: 'wrestler_details', input: { name: 'W0' } }], stop_reason: 'tool_use' },
            { content: [{ type: 'text', text: 'W0 is 1-0 and beat W1.' }], stop_reason: 'end_turn' }
        ];
        const i = await run('staffjimmy', null, { ask: 'how is W0 doing?' }, ADM);
        assert.match(text(i), /W0 is 1-0 and beat W1/);
        const toolResult = calls.at(-1).messages.at(-1).content[0];
        assert.strictEqual(toolResult.type, 'tool_result');
        assert.match(toolResult.content, /record 1-0/);
        assert.match(toolResult.content, /W0 def\. W1/);
        assert.match(calls.at(-1).system, /staff assistant/);
        assert.ok(calls.at(-1).tools.some((x) => x.name === 'propose_add_match'));
        assert.ok(ids(i).length === 0, 'no actions, no buttons');
    });

    let actionId;
    await t('/liljimmy proposes actions; nothing happens until ✅ Do it', async () => {
        script = [
            { content: [{ type: 'text', text: 'On it.' }, { type: 'tool_use', id: 't2', name: 'propose_add_match', input: { brand: 'raw', match_type: 'singles', wrestlers: ['W2', 'W3'], title: 'United States Championship' } }, { type: 'tool_use', id: 't3', name: 'propose_rumor', input: { rumor: 'W2 wants gold' } }], stop_reason: 'tool_use' },
            { content: [{ type: 'text', text: 'Ready: W2 vs W3 for the US title, and a rumor. Press ✅.' }], stop_reason: 'end_turn' }
        ];
        const i = await run('staffjimmy', null, { ask: 'book W2 vs W3 for the US title on raw and plant a rumor' }, ADM);
        const acts = await q(`select * from ai_actions where kind in ('add_match','rumor') order by id`);
        assert.strictEqual(acts.length, 2);
        assert.ok(acts.every((a) => a.status === 'pending'));
        actionId = acts[0].id;
        assert.ok(ids(i).includes(`ui:la:y:${acts[0].id}`) && ids(i).includes(`ui:la:n:${acts[1].id}`));
        assert.match(JSON.stringify(lastPayload(i).components), /Add to RAW: W2 vs W3 \(Singles, United States Championship\)/);
        assert.strictEqual((await q(`select count(*)::int n from card_draft_matches`))[0].n, 0, 'nothing booked yet');
        const toolResult = calls.at(-1).messages.at(-1).content[0].content;
        assert.match(toolResult, /not done yet/);
        // a wrong name goes back to the AI as an error, not an action
        script = [
            { content: [{ type: 'tool_use', id: 't4', name: 'propose_interview', input: { wrestler: 'Nobody Here' } }], stop_reason: 'tool_use' },
            { content: [{ type: 'text', text: 'I could not find that wrestler.' }], stop_reason: 'end_turn' }
        ];
        await run('staffjimmy', null, { ask: 'interview nobody' }, ADM);
        assert.match(calls.at(-1).messages.at(-1).content[0].content, /Error: I couldn't find a wrestler/);
        // ✅ Do it (players can't)
        const msg = { content: lastPayload(i).content, components: lastPayload(i).components.map((r) => r.toJSON()) };
        const no = await click(`ui:la:y:${actionId}`, { ...P('p1'), message: msg });
        assert.match(text(no), /admin|staff|permission/i);
        const yes = await click(`ui:la:y:${actionId}`, { ...ADM, message: msg });
        assert.match(text(yes), /✅ Added as Men's match 1/);
        assert.match(text(yes), /Still waiting for ✅/);
        assert.ok(ids(yes).includes(`ui:la:y:${acts[1].id}`) && !ids(yes).includes(`ui:la:y:${actionId}`));
        assert.strictEqual((await q(`select count(*)::int n from card_draft_matches where title_id = $1`, [US]))[0].n, 1);
        const again = await click(`ui:la:y:${actionId}`, { ...ADM, message: msg });
        assert.match(text(again), /already handled/);
        const cancel = await click(`ui:la:n:${acts[1].id}`, { ...ADM, message: msg });
        assert.match(text(cancel), /Cancelled: Plant a rumor/);
        assert.strictEqual((await q(`select count(*)::int n from ai_dirt_tips`))[0].n, 0);
    });

    await t('/liljimmy remembers the chat for follow-ups; "reset" clears it', async () => {
        script = [{ content: [{ type: 'text', text: 'Sure.' }], stop_reason: 'end_turn' }];
        await run('staffjimmy', null, { ask: 'and what about W1?' }, ADM);
        const msgs = calls.at(-1).messages;
        assert.ok(msgs.length >= 3 && msgs.some((m) => m.content === 'how is W0 doing?'), 'earlier questions are included');
        const r = await run('staffjimmy', null, { ask: 'reset' }, ADM);
        assert.match(text(r), /Fresh start/);
        assert.ok(!asst.history.has(`${G}:chan1`));
    });

    await t('/liljimmy actions: interview, contender, post', async () => {
        const a = await asst.propose(G, 'admin1', 'propose_contender', { title: 'United States', wrestler_or_team: 'W3' });
        let r = await asst.runAction(client, G, a.id, 'admin1');
        assert.match(r.result, /W3 is the #1 contender for the United States Championship/);
        const b = await asst.propose(G, 'admin1', 'propose_post', { voice: 'breaking_news', what: 'W3 is next' });
        const n = sent.length;
        r = await asst.runAction(client, G, b.id, 'admin1');
        assert.match(r.result, /Posted in <#gmchan>/);
        assert.ok(after(n).some((m) => m.channelId === 'gmchan'));
        const c = await asst.propose(G, 'admin1', 'propose_interview', { wrestler: 'W5', topic: 'big week' });
        r = await asst.runAction(client, G, c.id, 'admin1');
        assert.match(r.result, /Jimmy Jefferson is on his way/);
        await assert.rejects(asst.propose(G, 'admin1', 'propose_add_match', { brand: 'raw', match_type: 'singles', wrestlers: ['W1'] }), /needs 2 wrestlers/);
    });

    let replyPost;
    await t('🔥 a social back-and-forth alerts staff; Lil Jimmy reacts / contract signing / book it', async () => {
        const p1 = await st.draftSocial(G, { characterId: W[6], userId: 'p6', idea: 'W7 is scared', targetName: 'W7' });
        await st.publishSocial(client, G, p1.id, 'p6');
        let n = sent.length;
        const p2 = await st.draftSocial(G, { characterId: W[7], userId: 'p7', idea: 'never', replyTo: p1.id });
        await st.publishSocial(client, G, p2.id, 'p7');
        replyPost = p2.id;
        const alert = after(n).find((m) => m.channelId === 'staffchan');
        assert.ok(alert, 'staff alerted');
        assert.match(alert.payload.content, /(W6|W7)\*\* and \*\*(W6|W7)\*\* are going at it/);
        const cids = JSON.stringify(alert.payload.components);
        for (const x of [`ui:fx:j:${p2.id}`, `ui:fx:c:${p2.id}`, `ui:fx:b:${p2.id}:raw`, `ui:fx:b:${p2.id}:smackdown`]) assert.ok(cids.includes(x), x);
        // once per pair every 3 days
        n = sent.length;
        const p3 = await st.draftSocial(G, { characterId: W[6], userId: 'p6', idea: 'yes you are', replyTo: p2.id }).catch(() => null);
        assert.ok(!p3 || !after(n).some((m) => m.channelId === 'staffchan'));
        let i = await click(`ui:fx:j:${p2.id}`, priv(ADM));
        assert.match(calls.at(-1).messages[0].content, /going back and forth/);
        assert.match(calls.at(-1).messages[0].content, /W6 posted/);
        i = await click(`ui:fx:b:${p2.id}:smackdown`, ADM);
        assert.match(text(i), /Booked \*\*W7 vs W6\*\*|Booked \*\*W6 vs W7\*\*/);
        i = await click(`ui:fx:c:${p2.id}`, ADM);
        assert.match(text(i), /Contract signing called/);
        const p = await click(`ui:fx:b:${p2.id}:raw`, P('p1'));
        assert.match(text(p), /admin|staff|permission/i);
    });

    await t('connected: Dirtsheets, Catch me up and the GM hear about callouts and interviews', async () => {
        const f1 = await st.dirtFacts(G);
        assert.match(f1.text, /W6 called out W7/);
        assert.match(f1.text, /W7 fired back at W6/);
        const D = require('../src/utils/leagueDigest');
        const cu = await D.catchUpFacts(G, 7);
        assert.match(cu.text, /Social media, callouts and interviews:[\s\S]*W6 called out W7/);
        assert.ok(cu.drama >= 2);
    });

    await t('🔥 Storylines: hottest pairs, one-tap actions', async () => {
        let i = await click('ui:ai:h', priv(ADM));
        for (const x of ['ui:ai:hot', 'ui:ai:seg', 'ui:ai:wk', 'ui:ai:ts']) assert.ok(ids(i).includes(x), x);
        i = await click('ui:ai:hot', priv(ADM));
        assert.match(text(i), /1\. W6 vs W7/);
        assert.match(text(i), /📱 \d callouts?/);
        const pair = [W[6], W[7]].sort((a, b) => a - b);
        i = await click('ui:ai:hots', priv({ ...ADM, values: [pair.join(':')] }));
        assert.ok(ids(i).includes(`ui:ai:hp:c:${pair.join('-')}`) && ids(i).includes(`ui:ai:hp:b:${pair.join('-')}:raw`));
        i = await click(`ui:ai:hp:j:${pair.join('-')}`, priv(ADM));
        assert.match(calls.at(-1).messages[0].content, /heated rivalry/);
        i = await click(`ui:ai:hp:b:${pair.join('-')}:raw`, priv(ADM));
        assert.match(text(i), /Booked|already booked/);
    });

    await t('🗣 player tips: anonymous, staff approve, credit "a source close to"', async () => {
        let i = await click('ui:mb:t', P('p2'));
        assert.strictEqual(modalOf(i).id, 'ui:mbm:t');
        i = await click('ui:mbm:t', { ...P('p2'), fields: { rumor: 'A certain tag team is breaking up', credit: 'W2' } });
        assert.match(text(i), /Tip sent/);
        i = await click('ui:mbm:t', { ...P('p2'), fields: { rumor: 'x', credit: 'W3' } });
        assert.match(text(i), /one of your own wrestlers/);
        let f1 = await st.dirtFacts(G);
        assert.doesNotMatch(f1.text, /tag team is breaking up/, 'not until approved');
        i = await click('ui:ai:tips', priv(ADM));
        assert.match(text(i), /player tip from <@p2>, \*\*needs ✅\*\*/);
        const tip = (await q(`select id from ai_dirt_tips where source='player'`))[0].id;
        i = await click('ui:ai:tipok', priv({ ...ADM, values: [String(tip)] }));
        assert.match(text(i), /Approved 1 tip/);
        f1 = await st.dirtFacts(G);
        assert.match(f1.text, /tag team is breaking up \[do NOT name anyone, only hint\] \[credit it to "a source close to W2"\]/);
        await f.pool.query(`insert into ai_dirt_tips (guild_id, body, created_by, source, approved) select 'g1','x','p2','player',false from generate_series(1,2)`);
        i = await click('ui:mbm:t', { ...P('p2'), fields: { rumor: 'fourth' } });
        assert.match(text(i), /3 tips this week/);
    });

    await t('🎬 backstage segment and 📺 FNLW Weekly', async () => {
        let i = await click('ui:ai:seg', priv(ADM));
        assert.strictEqual(modalOf(i).id, 'ui:aim:seg');
        i = await click('ui:aim:seg', priv({ ...ADM, fields: { what: 'W6 confronts W7', who: 'W6, W7' } }));
        assert.match(calls.at(-1).system, /backstage segments/);
        assert.match(calls.at(-1).messages[0].content, /Staff's idea: W6 confronts W7[\s\S]*W6: [\s\S]*W7: /);
        const d = (await q(`select * from ai_drafts order by id desc limit 1`))[0];
        assert.strictEqual(d.kind, 'segment');
        let n = sent.length;
        await click(`ui:aid:p:${d.id}`, priv(ADM));
        const m = after(n).find((x) => x.channelId === 'promochan');
        assert.match(m.payload.embeds[0].data.title, /Backstage/);
        i = await click('ui:ai:wk', priv(ADM));
        assert.match(calls.at(-1).system, /FNLW Weekly/);
        assert.match(calls.at(-1).messages[0].content, /Results this week:[\s\S]*Social media/);
        const w = (await q(`select * from ai_drafts order by id desc limit 1`))[0];
        assert.strictEqual(w.kind, 'weekly');
        n = sent.length;
        await click(`ui:aid:p:${w.id}`, priv(ADM));
        assert.match(after(n).find((x) => x.channelId === 'gmchan').payload.embeds[0].data.title, /FNLW WEEKLY/);
        const g = (await q(`select * from guilds where guild_id=$1`, [G]))[0];
        n = sent.length;
        await drafts.weeklyShow(g, '2026-12-06');
        assert.ok(after(n).some((x) => x.channelId === 'staffchan'), 'Sunday draft goes to staff');
    });

    await t('🏆 title shot candidates: AI makes the case; staff pick a #1 contender', async () => {
        for (let k = 0; k < 3; k++) await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[4], W[5]], winnerIndex: 0, overrideCooldown: true, actor: 'a' });
        let i = await click('ui:ai:ts', priv(ADM));
        assert.ok(ids(i).includes('ui:ai:tss'));
        i = await click('ui:ai:tss', priv({ ...ADM, values: [String(US)] }));
        assert.match(calls.at(-1).messages[0].content, /top 3 candidates[\s\S]*Candidates by record:\n1\. W4: 3-0/);
        assert.match(text(i), /W3\*\* has earned it/);
        assert.ok(ids(i).includes(`ui:ai:tsc:${US}`));
        i = await click(`ui:ai:tsc:${US}`, priv({ ...ADM, values: [`character-${W[4]}`] }));
        assert.match(text(i), /W4\*\* is now the #1 contender/);
        assert.strictEqual((await q(`select character_id::text c from contenders where title_id=$1 and status='active'`, [US]))[0].c, W[4]);
    });

    await t('📢 team statement: only members, posts as the group', async () => {
        await f.pool.query(`insert into teams (guild_id, name, division, created_by) values ($1,'The Bloodline','mens','x')`, [G]);
        const tid = (await q(`select id from teams where name='The Bloodline'`))[0].id;
        await f.pool.query(`insert into team_members (team_id, character_id) values ($1,$2),($1,$3)`, [tid, W[0], W[1]]);
        let i = await click('ui:h:mine', priv(P('p0')));
        assert.ok(ids(i).includes(`ui:so:g:${W[0]}`));
        i = await click('ui:h:mine', priv(P('p2')));
        assert.ok(!ids(i).includes(`ui:so:g:${W[2]}`));
        i = await click(`ui:so:g:${W[0]}`, P('p0'));
        assert.strictEqual(modalOf(i).id, `ui:som:g:${W[0]}:team-${tid}`);
        i = await click(`ui:som:g:${W[0]}:team-${tid}`, priv({ ...P('p0'), fields: { idea: 'we run this' } }));
        assert.match(calls.at(-1).system, /official statement for The Bloodline[\s\S]*members W0, W1/);
        const post = (await q(`select * from ai_social_posts order by id desc limit 1`))[0];
        const n = sent.length;
        await click(`ui:so:p:${post.id}`, priv(P('p0')));
        const m = after(n).find((x) => x.channelId === 'socialchan');
        assert.match(m.payload.embeds[0].data.author.name, /📢 The Bloodline · official statement/);
        const bad = await click(`ui:som:g:${W[2]}:team-${tid}`, priv({ ...P('p2'), fields: { idea: 'x' } }));
        assert.match(text(bad), /isn't in that group/);
    });

    await t('settings: new channels and switches', async () => {
        const i = await click('ui:ai:set', priv(ADM));
        for (const x of ['ui:ai:auto:drama', 'ui:ai:auto:weekly', 'ui:ai:now']) assert.ok(ids(i).includes(x), x);
        assert.match(JSON.stringify(lastPayload(i).components), /📺 FNLW Weekly[\s\S]*🤖 \/staffjimmy/);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await new Promise((r) => setTimeout(r, 300));
    await f.pool.end();
    process.exit();
})();
