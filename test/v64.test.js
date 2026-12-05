// 3.23.0: Jimmy Jefferson interviews & contract signings, social posts with callouts, The Dirtsheets, Lil Jimmy's mailbag.
const assert = require('assert');
const f = require('./fixtures');
const { click, text, ids, sent, client, modalOf, lastPayload, edited } = require('./mock');
const ai = require('../src/utils/ai');
const st = require('../src/utils/aiStudio');
const drafts = require('../src/utils/aiDrafts');
const { logMatch } = require('../src/utils/matchService');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const ADM = { admin: true, user: 'admin1' };
const priv = (o) => ({ ...o, private: true });
const P = (u) => ({ admin: false, user: u });
const G = 'g1';
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
const flush = () => new Promise((r) => setTimeout(r, 400));
const after = (n) => sent.slice(n);
const payloadText = (m) => JSON.stringify(m.payload);

const calls = [];
ai.setTransport(async (body) => {
    calls.push(body);
    const p = body.messages[0].content;
    let out = 'Generic AI text.';
    if (/Write exactly 3/.test(p)) out = 'How does it feel to be champion?\n2. Who is next for you?\nWhat would Steve Jefferson say?';
    else if (/Set the scene/.test(p)) out = 'Jimmy Jefferson adjusts his Steve Jefferson tie.\n---\nBack to you, Lil Jimmy!';
    else if (/Fix each answer/.test(p)) out = p.split('\n\n').slice(1).join('\n\n').split('\n===\n').map((x) => x.toUpperCase()).join('\n===\n');
    else if (/social media post/.test(body.system)) out = `Posting: ${p.split('\n')[0].replace('Player\'s idea: ', '')}`;
    else if (/Dirtsheets/.test(body.system)) out = '👀 Sources say a certain champion is nervous.';
    else if (/mailbag/.test(p)) out = 'Yo! Title shots gotta be earned, playa. 😎';
    return { content: [{ type: 'text', text: out }], usage: { input_tokens: 500, output_tokens: 100 } };
});
ai.setClient(client);

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    const W = [];
    for (let k = 0; k < 8; k++) W.push(String(await f.makeChar(G, `p${k}`, `W${k}`, 'mens')));
    const US = await f.titleId(G, 'United States Championship');
    await f.pool.query(`update guilds set admin_channel_id='staffchan', ai_gm_channel_id='gmchan' where guild_id=$1`, [G]);

    await t('settings: promo, social and Dirtsheets channels; new main-screen buttons', async () => {
        for (const [k, v] of [['promo', 'promochan'], ['social', 'socialchan'], ['dirt', 'dirtchan']]) {
            const i = await click(`ui:ai:chs:${k}`, priv({ ...ADM, values: [v] }));
            assert.match(text(i), new RegExp(v));
        }
        const i = await click('ui:ai:h', priv(ADM));
        for (const x of ['ui:ai:iv', 'ui:ai:ct', 'ui:ai:tip', 'ui:ai:dirt', 'ui:ai:mb']) assert.ok(ids(i).includes(x), x);
        const s = await click('ui:ai:chk', priv({ ...ADM, values: ['promo'] }));
        assert.ok(ids(s).includes('ui:ai:chs:promo'));
    });

    let ivId;
    await t('🎤 send an interview: the player is pinged in the promo channel with 30 minutes', async () => {
        const n = sent.length;
        const i = await click('ui:aim:iv', priv({ ...ADM, fields: { who: 'w1', topic: 'Just won the US title' } }));
        assert.match(text(i), /Jimmy Jefferson is on his way: \*\*W1\*\*/, text(i));
        assert.match(calls.at(-1).system, /Jimmy Jefferson/);
        assert.match(calls.at(-1).system, /Steve Jefferson/);
        const m = after(n).find((x) => x.channelId === 'promochan');
        assert.ok(m);
        assert.match(m.payload.content, /<@p1> \(\*\*W1\*\*\)/);
        assert.deepStrictEqual(m.payload.allowedMentions.users, ['p1']);
        assert.match(payloadText(m), /Who is next for you\?/);
        ivId = (await q(`select id from ai_interviews order by id desc limit 1`))[0].id;
        assert.ok(JSON.stringify(m.payload.components).includes(`ui:iv:a:${ivId}`));
        const again = await click('ui:aim:iv', priv({ ...ADM, fields: { who: 'W1' } }));
        assert.match(text(again), /already waiting/);
        const amb = await click('ui:aim:iv', priv({ ...ADM, fields: { who: 'W' } }));
        assert.match(text(amb), /More than one wrestler/);
    });

    await t('only that wrestler\'s player can answer; answers post word for word', async () => {
        const no = await click(`ui:iv:a:${ivId}`, P('p2'));
        assert.match(text(no), /isn't asking you/);
        const m = await click(`ui:iv:a:${ivId}`, P('p1'));
        assert.strictEqual(modalOf(m).id, `ui:ivm:a:${ivId}:${W[1]}`);
        assert.deepStrictEqual(modalOf(m).inputs, ['q0', 'q1', 'q2']);
        const r = await click(`ui:ivm:a:${ivId}:${W[1]}`, { ...P('p1'), fields: { q0: 'feels gr8 tbh', q1: 'anybody', q2: '' } });
        assert.match(text(r), /fix your spelling/);
        assert.ok(ids(r).includes(`ui:iv:c:${ivId}:${W[1]}:1`) && ids(r).includes(`ui:iv:c:${ivId}:${W[1]}:0`));
        const n = sent.length;
        const done = await click(`ui:iv:c:${ivId}:${W[1]}:0`, priv(P('p1')));
        assert.match(text(done), /interview is up in <#promochan>/, text(done));
        const post = after(n).find((x) => x.channelId === 'promochan');
        const e = post.payload.embeds[0].data;
        assert.match(e.title, /Jimmy Jefferson with W1/);
        assert.match(e.description, /\*\*W1:\*\* "feels gr8 tbh"/);
        assert.match(e.description, /Steve Jefferson tie/);
        assert.doesNotMatch(e.description, /What would Steve Jefferson say\?\n\*\*W1/);
        assert.strictEqual((await q(`select status from ai_interviews where id=$1`, [ivId]))[0].status, 'posted');
        assert.ok(edited.some((x) => /interview is up/.test(x.p.content || '')), 'the ping lost its button');
        const late = await click(`ui:iv:a:${ivId}`, P('p1'));
        assert.match(text(late), /already over/);
    });

    await t('✨ Clean it up fixes spelling only; no answer in 30 minutes = declined to comment', async () => {
        const a = await st.startInterview(client, G, { characterIds: [W[2]], topic: 'x', createdBy: 'admin1' });
        await click(`ui:ivm:a:${a.id}:${W[2]}`, { ...P('p2'), fields: { q0: 'im the best', q1: 'u', q2: 'ok' } });
        const n = sent.length;
        await click(`ui:iv:c:${a.id}:${W[2]}:1`, priv(P('p2')));
        const post = after(n).find((x) => x.channelId === 'promochan');
        assert.match(post.payload.embeds[0].data.description, /"IM THE BEST"/);
        const b = await st.startInterview(client, G, { characterIds: [W[3]], topic: 'x', createdBy: 'admin1' });
        await f.pool.query(`update ai_interviews set deadline = now() - interval '1 minute' where id=$1`, [b.id]);
        const n2 = sent.length;
        await st.expireInterviews(client);
        const p2 = after(n2).find((x) => x.channelId === 'promochan');
        assert.match(p2.payload.embeds[0].data.description, /W3 declined to comment/);
        const no = await click(`ui:iv:a:${b.id}`, P('p3'));
        assert.match(text(no), /already over/);
    });

    await t('🎟 contract signing: both answer, then it posts with both', async () => {
        const i = await click('ui:aim:ct', priv({ ...ADM, fields: { a: 'W4', b: 'W5', stakes: 'US title at Raw' } }));
        assert.match(text(i), /Contract signing called/);
        const ct = (await q(`select * from ai_interviews order by id desc limit 1`))[0];
        assert.strictEqual(ct.kind, 'contract');
        assert.match(calls.find((c) => /contract signing between/.test(c.messages[0].content)).messages[0].content, /W4.*W5/);
        await click(`ui:ivm:a:${ct.id}:${W[4]}`, { ...P('p4'), fields: { q0: 'Sign it.' } });
        const one = await click(`ui:iv:c:${ct.id}:${W[4]}:0`, priv(P('p4')));
        assert.match(text(one), /once everyone at the table has answered/);
        await click(`ui:ivm:a:${ct.id}:${W[5]}`, { ...P('p5'), fields: { q0: 'Already signed.' } });
        const n = sent.length;
        await click(`ui:iv:c:${ct.id}:${W[5]}:0`, priv(P('p5')));
        const post = after(n).find((x) => x.channelId === 'promochan');
        const e = post.payload.embeds[0].data;
        assert.match(e.title, /Contract signing: W4 vs W5/);
        assert.match(e.description, /\*\*W4:\*\* "Sign it\."[\s\S]*\*\*W5:\*\* "Already signed\."/);
    });

    await t('after a title change, staff get 📨 Send buttons; then 💬 ask the loser to respond', async () => {
        await f.pool.query(`update guilds set ai_auto_titles=false where guild_id=$1`, [G]);
        await f.pool.query(`insert into title_reigns (guild_id, title_id, character_id, won_date) values ($1,$2,$3,'2026-01-01')`, [G, US, W[6]]).catch(() => null);
        let n = sent.length;
        const r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [W[6], W[7]], winnerIndex: 1, titleValue: US, actor: 'a' });
        await flush();
        const sug = after(n).find((x) => x.channelId === 'staffchan');
        assert.ok(sug, 'suggestion sent');
        assert.match(sug.payload.content, /Big moment/);
        const ids2 = JSON.stringify(sug.payload.components);
        assert.ok(ids2.includes(`ui:iv:s:${r.matchId}:${W[7]}`) && ids2.includes(`ui:iv:s:${r.matchId}:${W[6]}`));
        assert.ok(!after(n).some((x) => /Draft/.test(payloadText(x))), 'title drafts were off, only the suggestion');
        const no = await click(`ui:iv:s:${r.matchId}:${W[7]}`, P('p9'));
        assert.match(text(no), /admin|staff|permission/i);
        n = sent.length;
        const yes = await click(`ui:iv:s:${r.matchId}:${W[7]}`, ADM);
        assert.match(text(yes), /Sent\. Jimmy Jefferson is pinging \*\*W7\*\*/);
        const iv = (await q(`select * from ai_interviews order by id desc limit 1`))[0];
        assert.strictEqual(String(iv.match_id), String(r.matchId));
        await click(`ui:ivm:a:${iv.id}:${W[7]}`, { ...P('p7'), fields: { q0: 'Told you so.' } });
        n = sent.length;
        await click(`ui:iv:c:${iv.id}:${W[7]}:0`, priv(P('p7')));
        const note = after(n).find((x) => x.channelId === 'staffchan');
        assert.ok(note && JSON.stringify(note.payload.components).includes(`ui:iv:r:${iv.id}:${W[6]}`), 'respond button for the loser');
        await click(`ui:iv:r:${iv.id}:${W[6]}`, ADM);
        const resp = (await q(`select * from ai_interviews order by id desc limit 1`))[0];
        assert.strictEqual(resp.kind, 'response');
        assert.match(resp.topic, /Told you so/);
        await f.pool.query(`update guilds set ai_auto_titles=true where guild_id=$1`, [G]);
    });

    let postId;
    await t('📱 social posts: owner-only button, preview, callout pings the target with 💬 Respond', async () => {
        let i = await click('ui:h:mine', priv(P('p0')));
        assert.ok(ids(i).includes(`ui:so:n:${W[0]}`), ids(i).join(' '));
        const no = await click(`ui:so:n:${W[0]}`, P('p1'));
        assert.match(text(no), /Only \*\*W0\*\*'s player/);
        i = await click(`ui:so:n:${W[0]}`, P('p0'));
        assert.strictEqual(modalOf(i).id, `ui:som:n:${W[0]}`);
        i = await click(`ui:som:n:${W[0]}`, priv({ ...P('p0'), fields: { idea: 'W1 is a fraud', target: 'W1' } }));
        assert.match(calls.at(-1).system, /You are W0/);
        assert.match(calls.at(-1).messages[0].content, /calling out W1/);
        postId = (await q(`select id from ai_social_posts order by id desc limit 1`))[0].id;
        assert.ok(ids(i).includes(`ui:so:p:${postId}`));
        assert.match(text(i), /Posting: W1 is a fraud/);
        assert.strictEqual(sent.filter((x) => x.channelId === 'socialchan').length, 0, 'nothing public yet');
        const n = sent.length;
        i = await click(`ui:so:p:${postId}`, priv(P('p0')));
        assert.match(text(i), /Posted in <#socialchan>/);
        const m = after(n).find((x) => x.channelId === 'socialchan');
        assert.match(m.payload.content, /W0\*\* is calling out \*\*W1\*\*! <@p1>/);
        assert.deepStrictEqual(m.payload.allowedMentions.users, ['p1']);
        assert.ok(JSON.stringify(m.payload.components).includes(`ui:so:r:${postId}`));
    });

    await t('💬 the called-out player fires back; others can\'t; staff can remove a post', async () => {
        const no = await click(`ui:so:r:${postId}`, P('p2'));
        assert.match(text(no), /Only the wrestler who was called out/);
        let i = await click(`ui:so:r:${postId}`, P('p1'));
        assert.strictEqual(modalOf(i).id, `ui:som:r:${postId}`);
        i = await click(`ui:som:r:${postId}`, priv({ ...P('p1'), fields: { idea: 'come get it' } }));
        assert.match(calls.at(-1).messages[0].content, /replying to this post by W0/);
        const rep = (await q(`select * from ai_social_posts order by id desc limit 1`))[0];
        assert.strictEqual(String(rep.character_id), W[1]);
        const n = sent.length;
        await click(`ui:so:p:${rep.id}`, priv(P('p1')));
        const m = after(n).find((x) => x.channelId === 'socialchan');
        assert.match(m.payload.content, /W1\*\* fired back at \*\*W0\*\*! <@p0>/);
        const x = await click(`ui:so:d:${rep.id}`, P('p0'));
        assert.match(text(x), /admin|staff|permission/i);
        const y = await click(`ui:so:d:${rep.id}`, ADM);
        assert.match(text(y), /Removed/);
        assert.strictEqual((await q(`select status from ai_social_posts where id=$1`, [rep.id]))[0].status, 'removed');
    });

    await t('social: edit, try again, cancel, and 5 posts a day', async () => {
        const p = await st.draftSocial(G, { characterId: W[3], userId: 'p3', idea: 'hello' });
        let i = await click(`ui:som:e:${p.id}`, priv({ ...P('p3'), fields: { body: 'My exact words' } }));
        assert.match(text(i), /My exact words/);
        i = await click(`ui:so:t:${p.id}`, priv(P('p3')));
        assert.match(text(i), /another version/);
        i = await click(`ui:so:x:${p.id}`, priv(P('p3')));
        assert.match(text(i), /Cancelled/);
        await f.pool.query(`insert into ai_social_posts (guild_id, character_id, user_discord_id, idea, status) select 'g1', $1, 'p3', 'x', 'posted' from generate_series(1,5)`, [W[3]]);
        i = await click(`ui:som:n:${W[3]}`, priv({ ...P('p3'), fields: { idea: 'one more' } }));
        assert.match(text(i), /posted 5 times today/);
    });

    await t('📰 Dirtsheets: planted rumors, write now, post marks rumors used; nothing new = no draft', async () => {
        let i = await click('ui:aim:tip', priv({ ...ADM, fields: { rumor: 'A big name is coming to LuchaDerpy', named: 'no' } }));
        assert.match(text(i), /Rumor planted \(hinted only\)\. 1 will go/);
        i = await click('ui:ai:dirt', priv(ADM));
        assert.match(calls.at(-1).system, /Dirtsheets/);
        assert.match(calls.at(-1).messages[0].content, /A big name is coming to LuchaDerpy \[do NOT name anyone/);
        const d = (await q(`select * from ai_drafts order by id desc limit 1`))[0];
        assert.strictEqual(d.kind, 'dirt');
        assert.ok(!ids(i).includes(`ui:aid:v:${d.id}`), 'no voice switch on the Dirtsheets');
        const n = sent.length;
        await click(`ui:aid:p:${d.id}`, priv(ADM));
        const m = after(n).find((x) => x.channelId === 'dirtchan');
        assert.match(m.payload.embeds[0].data.title, /THE DIRTSHEETS/);
        assert.strictEqual((await q(`select count(*)::int n from ai_dirt_tips where used_draft_id is null`))[0].n, 0);
        await f.pool.query(`update matches set created_at = now() - interval '3 days'`);
        await f.pool.query(`update ai_social_posts set created_at = now() - interval '3 days'`); // 4.0: the talk counts too
        await f.pool.query(`update ai_interviews set created_at = now() - interval '3 days'`);
        const g = (await q(`select * from guilds where guild_id=$1`, [G]))[0];
        assert.strictEqual(await drafts.dailyDirt(g, '2026-12-04'), null);
        i = await click('ui:ai:dirt', priv(ADM));
        assert.match(text(i), /Nothing new to gossip about/);
    });

    await t('📬 mailbag: players ask (3 a week), staff answer, ⭐ official, asker is pinged', async () => {
        let i = await click('ui:h:home', priv(P('p5')));
        assert.ok(ids(i).includes('ui:mb:o'));
        i = await click('ui:mb:o', priv(P('p5')));
        assert.ok(ids(i).includes('ui:mb:h') && ids(i).includes('ui:mb:t'));
        i = await click('ui:mb:h', P('p5'));
        assert.strictEqual(modalOf(i).id, 'ui:mbm:q');
        i = await click('ui:mbm:q', { ...P('p5'), fields: { q: 'When do I get my title shot?' } });
        assert.match(text(i), /Sent to Lil Jimmy/);
        await click('ui:mbm:q', { ...P('p5'), fields: { q: 'two' } });
        await click('ui:mbm:q', { ...P('p5'), fields: { q: 'three' } });
        i = await click('ui:mbm:q', { ...P('p5'), fields: { q: 'four' } });
        assert.match(text(i), /3 questions this week/);
        i = await click('ui:ai:mb', priv(ADM));
        assert.match(text(i), /When do I get my title shot/);
        const mid = (await q(`select id from ai_mailbag order by id limit 1`))[0].id;
        i = await click('ui:ai:mbs', priv({ ...ADM, values: [String(mid)] }));
        const d = (await q(`select * from ai_drafts order by id desc limit 1`))[0];
        assert.strictEqual(d.kind, 'mailbag');
        assert.ok(ids(i).includes(`ui:aid:o:${d.id}`));
        i = await click(`ui:aid:o:${d.id}`, priv(ADM));
        assert.match(text(i), /official/);
        const n = sent.length;
        await click(`ui:aid:p:${d.id}`, priv(ADM));
        const m = after(n).find((x) => x.channelId === 'gmchan');
        assert.match(m.payload.content, /<@p5>, Lil Jimmy answered/);
        assert.match(m.payload.embeds[0].data.title, /Mailbag · ✅ OFFICIAL/);
        assert.match(m.payload.embeds[0].data.description, /When do I get my title shot/);
        assert.strictEqual((await q(`select status from ai_mailbag where id=$1`, [mid]))[0].status, 'answered');
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await new Promise((r) => setTimeout(r, 300));
    await f.pool.end();
    process.exit();
})();
