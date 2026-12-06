// 4.2.0: /liljimmy can do anything the bot can: run any command (batched behind one ✅), read the database,
// read channels, and post / edit / delete messages.
const assert = require('assert');
const f = require('./fixtures');
const { run, click, text, client, lastPayload } = require('./mock');
const ai = require('../src/utils/ai');
const C = require('../src/utils/aiCommands');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 8).join('\n       ')); }
}
const G = 'g1';
const ADM = { admin: true, user: 'admin1' };
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;

// ---- a fake Discord server with named channels, members and roles
const posted = []; // { channelId, payload }
const deletedMsgs = [];
const edits = [];
const msg = (id, author, content, chId) => ({
    id, content, author: { id: author, username: `user${author}` }, member: { displayName: `Name${author}` }, embeds: [], attachments: new Map(),
    createdTimestamp: Date.parse('2026-12-01T12:00:00Z'), url: `https://discord.com/channels/g1/${chId}/${id}`,
    edit: async (p) => { edits.push({ id, p }); }, delete: async () => { deletedMsgs.push(id); }
});
const allow = { has: () => true };
function chan(id, name, msgs = []) {
    const c = {
        id, name, type: 0, isTextBased: () => true, isThread: () => false, position: 0, permissionsFor: () => allow,
        send: async (payload) => { posted.push({ channelId: id, payload }); return { id: `p${posted.length}`, url: `u${posted.length}` }; },
        messages: {
            fetch: async (arg) => {
                if (typeof arg === 'string') { const m = msgs.find((x) => x.id === arg); if (!m) throw new Error('Unknown Message'); return m; }
                return new Map([...msgs].reverse().slice(0, arg?.limit || 50).map((m) => [m.id, m]));
            }
        }
    };
    return c;
}
const teamPosts = [msg('m1', 'p0', 'Team name: The Duo — W0 and W1', 'c-teams'), msg('m2', 'p2', 'We are The Pair (W2 + W3)', 'c-teams'), msg('m3', 'bot1', 'Post your team names here!', 'c-teams')];
const chans = new Map([['chan1', chan('chan1', 'liljimmy')], ['c-teams', chan('c-teams', 'tag-team-names', teamPosts)], ['c-owner', chan('c-owner', 'owner-only')]]);
chans.get('c-owner').permissionsFor = () => ({ has: () => false });
const member = (id, admin = true) => ({ id, displayName: `Name${id}`, user: { id, username: `user${id}`, displayName: `Name${id}`, bot: false }, permissions: { has: () => admin }, roles: { cache: new Map() } });
const fakeGuild = {
    id: G, name: 'Test', ownerId: 'owner1',
    members: {
        fetch: async (x) => (typeof x === 'string' ? member(x, x !== 'p1') : new Map((Array.isArray(x.user) ? x.user : [x.user]).map((u) => [u, member(u)]))),
        search: async ({ query }) => new Map(['admin1', 'p0', 'p1'].filter((u) => `user${u}`.includes(query.toLowerCase())).map((u) => [u, member(u)]))
    },
    channels: { cache: chans, fetch: async (id) => chans.get(id) },
    roles: { cache: new Map([['r1', { id: 'r1', name: 'Champions' }]]) }
};
client.guilds.cache.set(G, fakeGuild);
const origFetch = client.channels.fetch;
client.channels.fetch = async (id) => chans.get(id) || origFetch(id);

// ---- Claude's side: a script of replies
const calls = [];
let script = [];
ai.setTransport(async (body) => {
    calls.push(body);
    const r = script.shift() || { content: [{ type: 'text', text: 'Done.' }], stop_reason: 'end_turn' };
    return { ...r, usage: { input_tokens: 500, output_tokens: 100 } };
});
ai.setClient(client);
const use = (...tools) => ({ stop_reason: 'tool_use', content: tools.map(([name, input], k) => ({ type: 'tool_use', id: `tu${calls.length}_${k}`, name, input })) });
const say = (s) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: s }] });
const lastResults = () => calls.at(-1).messages.at(-1).content.map((c) => c.content).join('\n---\n');
const actionIds = (i) => JSON.stringify(lastPayload(i).components || []).match(/ui:la:y:(\d+)/g)?.map((x) => x.split(':')[3]) || [];

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    for (let k = 0; k < 4; k++) await f.makeChar(G, `p${k}`, `W${k}`, 'mens');
    await f.pool.query(`update guilds set ai_assistant_channel_id='chan1' where guild_id=$1`, [G]);

    await t('it knows every command (but not itself) and its options', async () => {
        const list = C.listCommands(client);
        assert.match(list, /\/team create: /);
        assert.match(list, /\/title /);
        assert.doesNotMatch(list, /\/staffjimmy/);
        const opts = C.commandOptions(client, 'team');
        assert.match(opts, /\/team create[\s\S]*kind \(text, required, one of: tag \(Tag team\) \| faction \(Faction\)\)/);
        assert.match(opts, /member1 \(text, required, give the name/);
        assert.throws(() => C.commandOptions(client, 'nope'), /There's no \/nope/);
    });

    await t('register teams people posted in a channel: read it, propose all at once, one ✅ makes them', async () => {
        script = [
            use(['read_channel', { channel: '#tag-team-names' }]),
            use(['list_commands', {}], ['command_options', { command: 'team' }]),
            use(['propose_commands', { summary: 'Create 2 tag teams', steps: [
                { command: 'team', subcommand: 'create', options: { kind: 'tag', name: 'The Duo', member1: 'W0', member2: 'W1' } },
                { command: 'team', subcommand: 'create', options: { kind: 'tag', name: 'The Pair', member1: 'W2', member2: 'Nobody' } }] }]),
            use(['propose_commands', { summary: 'Create 2 tag teams', steps: [
                { command: 'team', subcommand: 'create', options: { kind: 'tag', name: 'The Duo', member1: 'W0', member2: 'W1' } },
                { command: 'team', subcommand: 'create', options: { kind: 'Tag team', name: 'The Pair', member1: 'w2', member2: 'W3' } }] }]),
            say('Found 2 teams in #tag-team-names. Press ✅ to create them.')
        ];
        const i = await run('staffjimmy', null, { ask: 'register the teams people posted in #tag-team-names' }, ADM);
        // what the tools told Claude along the way
        const readOut = calls[1].messages.at(-1).content[0].content;
        assert.match(readOut, /\[m1\] Namep0 \(<@p0>\)[^\n]*The Duo — W0 and W1/);
        assert.match(readOut, /\[m3\][^\n]*\[this bot\]/);
        const bad = calls[3].messages.at(-1).content[0].content;
        assert.match(bad, /Step 2 \(\/team create\): Nothing matches "Nobody" for member2/);
        assert.match(calls[4].messages.at(-1).content[0].content, /Ready for staff to confirm[\s\S]*1\. \/team create · kind: Tag team · name: The Duo · member1: W0/);
        assert.match(text(i), /Found 2 teams/);
        assert.match(text(i), /📋 \*\*Create 2 tag teams\*\*[\s\S]*2\. \/team create · kind: Tag team · name: The Pair · member1: W2/);
        assert.strictEqual((await q(`select count(*)::int n from teams`))[0].n, 0, 'nothing yet');
        const [id] = actionIds(i);
        posted.length = 0;
        const c = await click(`ui:la:y:${id}`, { message: lastPayload(i) });
        assert.deepStrictEqual((await q(`select name from teams order by name`)).map((r) => r.name), ['The Duo', 'The Pair']);
        assert.match(text(c), /✅ Create 2 tag teams: 2\/2 worked/);
        const shown = posted.filter((p) => p.channelId === 'chan1').map((p) => p.payload.content || '').join('\n');
        assert.match(shown, /▶️ 1\/2 `\/team create · kind: Tag team · name: The Duo/);
        assert.match(shown, /▶️ 2\/2 `\/team create/);
        await assert.rejects(() => require('../src/utils/aiAssistant').runAction(client, G, id, 'admin1', 'chan1'), /already handled/);
    });

    await t('a failing step is reported, the others still run; non-staff can\'t press ✅', async () => {
        script = [use(['propose_commands', { summary: 'Create 2 more teams', steps: [
            { command: 'team', subcommand: 'create', options: { kind: 'tag', name: 'Again', member1: 'W0', member2: 'W2' } },
            { command: 'team', subcommand: 'create', options: { kind: 'tag', name: 'Fresh', member1: 'W1', member2: 'W3' } }] }]), say('Ready.')];
        let i = await run('staffjimmy', null, { ask: 'two more teams' }, ADM);
        const [id] = actionIds(i);
        await f.pool.query(`insert into teams (guild_id, name, division, created_by) values ('g1','Again','mens','x')`); // name taken meanwhile
        await click(`ui:la:y:${id}`, { message: lastPayload(i) });
        const done = (await q(`select result from ai_actions where id=$1`, [id]))[0].result;
        assert.match(done, /☑️ Create 2 more teams: 1\/2 worked\n1\. ⚠️/);
        assert.ok((await q(`select 1 from teams where name='Fresh'`)).length);
        await f.pool.query(`delete from teams where name in ('Again','Fresh')`);
        script = [use(['propose_send_message', { channel: 'liljimmy', text: 'hi' }]), say('ok')];
        i = await run('staffjimmy', null, { ask: 'say hi' }, ADM);
        const p = await click(`ui:la:y:${actionIds(i)[0]}`, { message: lastPayload(i), admin: false, user: 'p1' });
        assert.match(text(p), /Only admins and staff/);
    });

    await t('buttons: browse in preview (nothing changes), then ✅ does it for real', async () => {
        const S = require('../src/utils/aiScreens');
        const duo = (await q(`select id from teams where name='The Duo'`))[0].id;
        await f.pool.query(`update teams set status='active' where id=$1`, [duo]);
        let out = await S.browse(client, G, 'admin1', 'chan1', [{ press: 'ui:h:teams' }]);
        assert.match(out, /The Duo/);
        assert.match(out, /"choose": "ui:tf:o:t"/);
        const path = [{ press: 'ui:h:teams' }, { choose: 'ui:tf:o:t', values: [String(duo)] }, { press: `ui:tf:dq:t:${duo}` }];
        out = await S.browse(client, G, 'admin1', 'chan1', path);
        assert.match(out, /Disband this team\?[\s\S]*"press": "ui:tf:dy:t:\d+"/);
        const full = [...path, { press: `ui:tf:dy:t:${duo}` }];
        // normal traffic during a preview is untouched: a real write goes through
        const [pv] = await Promise.all([S.browse(client, G, 'admin1', 'chan1', full), f.pool.query(`update teams set name = name where id=$1`, [duo])]);
        assert.match(pv, /Step 4 would change something \(database\), so preview stopped/);
        assert.strictEqual((await q(`select status from teams where id=$1`, [duo]))[0].status, 'active', 'preview changed nothing');
        await assert.rejects(() => S.browse(client, G, 'admin1', 'chan1', [{ press: 'ui:h:teams' }, { press: 'ui:made:up' }]), /isn't on the screen/);
        await assert.rejects(() => S.browse(client, G, 'admin1', 'chan1', [{ press: 'ui:la:y:1' }]), /can't press my own ✅/);
        // Discord changes are blocked in preview too
        client.rest = { request: async (o) => `sent ${o.method}` };
        const pv2 = await S.preview(client, async () => {
            const g = await client.rest.request({ method: 'GET' });
            const p = await client.rest.request({ method: 'POST' }).catch((e) => e.message);
            return [g, p];
        });
        assert.deepStrictEqual(pv2.value, ['sent GET', 'Preview only: this would change something on Discord.']);
        assert.strictEqual(pv2.blocked, 'Discord');
        assert.strictEqual(await client.rest.request({ method: 'POST' }), 'sent POST', 'outside preview Discord works normally');
        script = [use(['browse_screens', { steps: path }]), use(['propose_clicks', { summary: 'Disband The Duo', steps: full }]), say('Press ✅ to disband The Duo.')];
        const i = await run('staffjimmy', null, { ask: 'disband the duo' }, ADM);
        assert.match(calls.at(-2).messages.at(-1).content[0].content, /Disband this team\?/);
        assert.strictEqual((await q(`select status from teams where id=$1`, [duo]))[0].status, 'active');
        posted.length = 0;
        const c = await click(`ui:la:y:${actionIds(i)[0]}`, { message: lastPayload(i) });
        assert.match(text(c), /✅ Disband The Duo/);
        assert.strictEqual((await q(`select status from teams where id=$1`, [duo]))[0].status, 'disbanded');
    });

    await t('unknown commands, options and missing required options are caught before ✅', async () => {
        const prep = (st) => C.prepareStep(client, G, 'admin1', 'chan1', st);
        await assert.rejects(() => prep({ command: 'staffjimmy' }), /There's no \/staffjimmy/);
        await assert.rejects(() => prep({ command: 'team', subcommand: 'explode' }), /\/team has no "explode"/);
        await assert.rejects(() => prep({ command: 'team', subcommand: 'create', options: { kind: 'tag', name: 'A', member1: 'W0', member2: 'W1', colour: 'red' } }), /has no option colour/);
        await assert.rejects(() => prep({ command: 'team', subcommand: 'create', options: { kind: 'tag', member1: 'W0', member2: 'W1' } }), /needs name/);
        await assert.rejects(() => prep({ command: 'team', subcommand: 'create', options: { kind: 'trio', name: 'A', member1: 'W0', member2: 'W1' } }), /kind must be one of: tag, faction/);
        const ok = await prep({ command: 'team', subcommand: 'view', options: { group: 'The Pair' } });
        assert.match(ok.shown, /^\/team view · group: The Pair/);
    });

    await t('read-only database questions; changes and the owner-only AI spend are refused', async () => {
        const out = await C.query(client, G, 'admin1', `select name from characters where guild_id='g1' order by name`);
        assert.match(out, /4 row\(s\)\nname\nW0\nW1\nW2\nW3/);
        await assert.rejects(() => C.query(client, G, 'admin1', `delete from characters`), /Only SELECT/);
        await assert.rejects(() => C.query(client, G, 'admin1', `with x as (delete from characters returning *) select * from x`), /Query error/);
        assert.strictEqual((await q(`select count(*)::int n from characters`))[0].n, 4);
        await assert.rejects(() => C.query(client, G, 'admin1', `select * from teams; drop table teams`), /One query at a time/);
        await assert.rejects(() => C.query(client, G, 'admin1', `select sum(cost_usd) from ai_usage`), /only visible to the server owner/);
        assert.match(await C.query(client, G, 'owner1', `select count(*) n from ai_usage`), /1 row/);
        assert.doesNotMatch(await C.tables(client, G, 'admin1'), /ai_usage|ai_cap/);
        assert.match(await C.tables(client, G, 'owner1'), /ai_usage:/);
    });

    await t('messages: post, edit only the bot\'s own, delete; private channels stay private', async () => {
        assert.match(await C.listChannels(client, G, 'admin1'), /#tag-team-names \(c-teams\)/);
        assert.doesNotMatch(await C.listChannels(client, G, 'admin1'), /owner-only/);
        await assert.rejects(() => C.readChannel(client, G, 'admin1', 'owner-only'), /can't see #owner-only/);
        script = [use(['propose_send_message', { channel: 'tag-team-names', text: 'Teams are registered!' }],
            ['propose_edit_message', { channel: 'tag-team-names', message_id: 'm1', text: 'x' }],
            ['propose_edit_message', { channel: 'tag-team-names', message_id: 'm3', text: 'Post your team names here! (closed)' }],
            ['propose_delete_messages', { channel: 'tag-team-names', message_ids: ['m1', 'm2', 'zzz'] }]), say('Ready.')];
        const i = await run('staffjimmy', null, { ask: 'clean up the team channel' }, ADM);
        assert.match(lastResults(), /only lets the bot edit its own messages/);
        const ids = actionIds(i);
        assert.strictEqual(ids.length, 3);
        assert.match(JSON.stringify(lastPayload(i).components), /Delete 2 message\(s\) in #tag-team-names \(by Namep0, Namep2\)/);
        posted.length = 0;
        for (const id of ids) await click(`ui:la:y:${id}`, { message: lastPayload(i) });
        assert.ok(posted.some((p) => p.channelId === 'c-teams' && p.payload.content === 'Teams are registered!'));
        assert.deepStrictEqual(edits.map((e) => [e.id, e.p.content]), [['m3', 'Post your team names here! (closed)']]);
        assert.deepStrictEqual(deletedMsgs, ['m1', 'm2']);
    });

    await t('blank messages → it tells staff to switch on Message Content Intent', async () => {
        chans.set('c-blank', chan('c-blank', 'blank', [msg('b1', 'p0', '', 'c-blank')]));
        assert.match(await C.readChannel(client, G, 'admin1', 'blank'), /Message Content Intent/);
        assert.doesNotMatch(await C.readChannel(client, G, 'admin1', 'tag-team-names'), /Message Content Intent/);
    });

    await t('it is told what it can do, and the old specific actions still work alongside', async () => {
        script = [say('hi')];
        await run('staffjimmy', null, { ask: 'what can you do?' }, ADM);
        const body = calls.at(-1);
        assert.match(body.system, /You can do ANYTHING the bot can do/);
        assert.match(body.system, /WHERE guild_id = 'g1'/);
        const names = body.tools.map((x) => x.name);
        for (const n of ['propose_clicks', 'browse_screens', 'propose_commands', 'query_database', 'read_channel', 'propose_delete_messages', 'propose_add_match', 'propose_interview']) assert.ok(names.includes(n), n);
        const cmd = require('../src/commands/staffjimmy').data.toJSON();
        assert.ok(cmd.options[0].description.length <= 100);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await f.pool.end();
    process.exit();
})();
