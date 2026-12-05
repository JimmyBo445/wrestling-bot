// 4.3.0: the big cleanup. Self-explanatory screens, one approval channel, Report your match on cards,
// a 3-step Start here, new teams with storylines, keep-the-belts, and wrestler pages at a glance.
const assert = require('assert');
const f = require('./fixtures');
const { run, click, text, ids, lastPayload, modalOf, sent, dms } = require('./mock');
const svc = require('../src/utils/cardService');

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
const all = (i) => i.responses.map((r) => [r.p?.content, ...(r.p?.embeds || []).map((e) => JSON.stringify(e.toJSON ? e.toJSON() : e))].join('\n')).join('\n');

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    await f.pool.query(`UPDATE guilds SET pending_channel_id = 'approvals', admin_channel_id = 'staffroom' WHERE guild_id = $1`, [G]);
    const A = await f.makeChar(G, 'u1', 'Jey Uso', 'mens');
    const B = await f.makeChar(G, 'u2', 'Jimmy Uso', 'mens');
    const C = await f.makeChar(G, 'u3', 'Cody', 'mens');
    const D = await f.makeChar(G, 'u4', 'Sami', 'mens');
    const E = await f.makeChar(G, 'u5', 'Kevin', 'mens');

    await t('Home → 📂 More opens the same screen as the old button; staff tools stay staff-only', async () => {
        let i = await click('ui:go:home', priv({ ...P('u1'), values: ['ui:h:stats'] }));
        assert.match(text(i), /Stats/);
        assert.match(text(i), /💡 _Pick a wrestler/, 'section tip');
        i = await click('ui:go:home', priv({ ...P('u1'), values: ['ui:made:up'] }));
        assert.match(text(i), /older version/);
        i = await click('ui:go:staff', priv({ ...P('u1'), values: ['ui:ad:st'] }));
        assert.match(text(i), /Only admins and staff/);
        i = await click('ui:h:champs', priv(P('u1')));
        assert.match(text(i), /💡 _Pick a title/);
    });

    await t('🛠 Staff: Waiting on you, Build a card and Titles open their screens; members are turned away', async () => {
        let i = await click('ui:h:cards', priv(ADM));
        assert.ok(['ui:h:card:raw', 'ui:h:card:smackdown', 'ui:h:card:luchaderpy', 'ui:bk:h'].every((x) => ids(i).includes(x)));
        i = await click('ui:h:titles', priv(ADM));
        assert.match(text(i), /🏆 Titles[\s\S]*Pick a belt/);
        i = await click('ui:h:wait', priv(P('u1')));
        assert.match(text(i), /Only admins and staff/);
        const title = (await q(`select id from titles where guild_id=$1 limit 1`, [G]))[0].id;
        const belt = await click('ui:belt', { ...ADM, values: [String(title)] });
        assert.ok(ids(belt).includes(`ui:tt:t:${title}`), 'staff: 🛠 Manage this belt');
        const pl = await click('ui:belt', { ...P('u1'), values: [String(title)] });
        assert.ok(!ids(pl).includes(`ui:tt:t:${title}`));
    });

    await t('posted cards get a 📝 Report your match button per division; it only shows YOUR match', async () => {
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [A, C] });
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [B, D] });
        const msgs = await require('../src/utils/cardPost').buildCardMessages({ id: G, name: 'T', members: { fetch: async () => new Map() } }, G, 'raw', { ping: false }).catch((e) => e);
        let draftId;
        if (Array.isArray(msgs)) {
            const btns = JSON.stringify(msgs.map((m) => (m.components || []).map((r) => r.toJSON())));
            const m = btns.match(/ui:rp:d:(\d+)/);
            assert.ok(m, 'report button on the card');
            draftId = m[1];
            const prev = await require('../src/utils/cardPost').buildCardMessages({ id: G, name: 'T', members: { fetch: async () => new Map() } }, G, 'raw', { ping: false, reportButton: false });
            assert.doesNotMatch(JSON.stringify(prev.map((x) => x.components || [])), /ui:rp:d/, 'previews have no button');
        } else draftId = (await q(`select id from card_drafts where brand='raw'`))[0].id; // picture rendering unavailable: still test the button
        let i = await click(`ui:rp:d:${draftId}`, P('u1'));
        assert.match(all(i), /Report your match[\s\S]*Jey Uso vs Cody/);
        assert.doesNotMatch(all(i), /Jimmy Uso vs Sami/, 'only their own match');
        i = await click(`ui:rp:d:${draftId}`, P('u5'));
        assert.match(all(i), /Only the wrestlers in these matches can report them/);
    });

    await t('one approval channel: a new wrestler posts there; ❌ Reject asks why and DMs the player', async () => {
        let i = await click('ui:mk:d:custom', priv(P('u6')));
        const m = modalOf(i);
        assert.deepStrictEqual(m.inputs, ['name', 'finisher', 'alignment', 'bio', 'picture']);
        assert.ok(m.json.components.slice(1).every((r) => /optional/i.test(r.label) && r.component.required === false), 'only the name is required');
        assert.strictEqual(m.json.components[0].component.required, true);
        const before = sent.length;
        i = await click('ui:mkm:custom', priv({ ...P('u6'), fields: { name: 'Rocket Rex', finisher: 'Rex Drop', alignment: ['heel'] } }));
        assert.match(all(i), /My requests/);
        const c = (await q(`select id, alignment, finisher, status from characters where name='Rocket Rex'`))[0];
        assert.deepStrictEqual([c.alignment, c.finisher, c.status], ['heel', 'Rex Drop', 'pending']);
        const post = sent.slice(before).find((x) => x.channelId === 'approvals');
        assert.ok(post, 'posted in the approval channel');
        assert.match(JSON.stringify(post.payload.components[0].toJSON()), /✅ Approve.*❌ Reject/);
        const req = (await q(`select id from pending_requests where character_id=$1`, [c.id]))[0].id;
        i = await click(`pending_deny_${req}`, ADM);
        assert.strictEqual(modalOf(i).id, `pending_denyr_${req}`);
        i = await click(`pending_denyr_${req}`, { ...ADM, fields: { reason: 'Name is taken in another league' } });
        assert.match(all(i), /Rejected by <@admin1>: Name is taken/);
        assert.ok(dms.some((d) => d.id === 'u6' && /rejected your new wrestler/.test(d.content) && /Name is taken/.test(d.content)));
        assert.strictEqual((await q(`select status from characters where id=$1`, [c.id]))[0].status, 'denied');
    });

    await t('Start here: 3 steps, and 🗳 Sign up for a show finds the open signup', async () => {
        const p = require('../src/utils/menuPost').payload('FNLW');
        const tx = JSON.stringify(p.embeds[0].toJSON());
        assert.match(tx, /1️⃣[\s\S]*2️⃣[\s\S]*3️⃣/);
        let i = await click('ui:mp:su:mp', P('u1'));
        assert.match(all(i), /No show signups are open right now/);
        await f.pool.query(`insert into signups (guild_id, title, deadline, status) values ($1, 'Friday RAW', '2099-01-01', 'open')`, [G]);
        await f.pool.query(`insert into signups (guild_id, title, deadline, status) values ($1, 'Sunday SD', '2099-01-01', 'open')`, [G]);
        i = await click('ui:mp:su:mp', P('u1'));
        assert.match(JSON.stringify(lastPayload(i).components.map((r) => r.toJSON())), /signup:join:\d+.*Friday RAW|Friday RAW.*signup:join/s);
    });

    await t('➕ New tag team: name, wrestlers by name, optional storyline; shown on the team card', async () => {
        let i = await click('ui:h:teams', priv(ADM));
        assert.ok(ids(i).includes('ui:tf:new:t') && ids(i).includes('ui:tf:new:f'));
        const pl = await click('ui:h:teams', priv(P('u1')));
        assert.ok(!ids(pl).includes('ui:tf:new:t'));
        i = await click('ui:tf:new:t', ADM);
        assert.deepStrictEqual(modalOf(i).inputs, ['name', 'members', 'storyline']);
        i = await click('ui:md:tnew:t', priv({ ...ADM, fields: { name: 'The Usos', members: 'jey uso\nUso', storyline: '' } }));
        assert.match(all(i), /Nothing was made[\s\S]*"Uso" could be Jey Uso, Jimmy Uso/);
        i = await click('ui:md:tnew:t', priv({ ...ADM, fields: { name: 'The Usos', members: 'jey uso\nJimmy Uso', storyline: 'Twin brothers who came up together.' } }));
        assert.match(all(i), /Made \*\*The Usos\*\*: Jey Uso, Jimmy Uso. 📖 Storyline saved/);
        const team = (await q(`select id, storyline from teams where name='The Usos'`))[0];
        assert.strictEqual(team.storyline, 'Twin brothers who came up together.');
        i = await click(`ui:tf:v:t:${team.id}`, priv(ADM));
        assert.match(all(i), /How they got together:\*\* Twin brothers/);
        assert.ok(ids(i).includes(`ui:tf:sl:t:${team.id}`));
        i = await click(`ui:md:tsl:t:${team.id}`, priv({ ...ADM, fields: { storyline: '' } }));
        assert.match(all(i), /Storyline removed/);
        // a faction too
        i = await click('ui:md:tnew:f', priv({ ...ADM, fields: { name: 'Bloodline', members: 'Jey Uso\nJimmy Uso\nKevin', storyline: 'Family first.' } }));
        assert.match(all(i), /Made \*\*Bloodline\*\*/);
        assert.strictEqual((await q(`select storyline from factions where name='Bloodline'`))[0].storyline, 'Family first.');
        // /team create storyline:
        await run('team', 'create', { kind: 'tag', name: 'Cody & Sami', member1: C, member2: D, storyline: 'Old friends.' }, ADM);
        assert.strictEqual((await q(`select storyline from teams where name='Cody & Sami'`))[0].storyline, 'Old friends.');
    });

    await t('a champion team member leaves: staff choose keep the belts (pick a replacement) or vacate', async () => {
        const team = (await q(`select id from teams where name='The Usos'`))[0].id;
        const tag = (await q(`select * from titles where guild_id=$1 and is_tag_title and division='mens' limit 1`, [G]))[0];
        const r = (await q(`insert into title_reigns (guild_id, title_id, team_id, won_date, entered_by) values ($1,$2,$3,'2026-11-01','admin1') returning id`, [G, tag.id, team]))[0].id;
        await f.pool.query(`insert into title_reign_members (reign_id, character_id) values ($1,$2),($1,$3)`, [r, A, B]);
        await require('../src/utils/titleLogic').setVacancy(f.pool, tag.id);
        let i = await click(`ui:tf:rs:t:${team}`, priv({ ...ADM, values: [B] }));
        assert.match(all(i), /This team holds the/);
        assert.ok(ids(i).includes(`ui:tf:rk:t:${team}:${B}`) && ids(i).includes(`ui:tf:rv:t:${team}:${B}`));
        i = await click(`ui:tf:rk:t:${team}:${B}`, priv(ADM));
        assert.match(JSON.stringify(lastPayload(i).components.map((x) => x.toJSON())), /Kevin/);
        assert.doesNotMatch(JSON.stringify(lastPayload(i).components.map((x) => x.toJSON())), /"Jey Uso"/, 'not someone already on the team');
        i = await click(`ui:tf:rp:t:${team}:${B}`, priv({ ...ADM, values: [E] }));
        assert.match(all(i), /Kevin\*\* replaced \*\*Jimmy Uso\*\*[\s\S]*keep the/);
        const reign = (await q(`select lost_date from title_reigns where id=$1`, [r]))[0];
        assert.strictEqual(reign.lost_date, null, 'still champions');
        assert.deepStrictEqual((await q(`select character_id::text from title_reign_members where reign_id=$1 order by character_id`, [r])).map((x) => x.character_id), [A, B, E].sort((x, y) => x - y));
        assert.deepStrictEqual((await q(`select character_id::text from team_members where team_id=$1 and left_at is null order by character_id`, [team])).map((x) => x.character_id), [A, E].sort((x, y) => x - y));
        // vacate path
        i = await click(`ui:tf:rv:t:${team}:${E}`, priv(ADM));
        assert.ok((await q(`select lost_date from title_reigns where id=$1`, [r]))[0].lost_date, 'vacated');
    });

    await t('wrestler page at a glance (record, titles, teams, recent matches, bio, finisher); My teams', async () => {
        await f.pool.query(`update characters set finisher='Uso Splash', bio='One half of the Usos' where id=$1`, [A]);
        let i = await click('ui:w:c', { ...P('u9'), values: [A] });
        const tx = all(i);
        assert.match(tx, /At a glance/);
        assert.match(tx, /Record:/);
        assert.match(tx, /Titles:/);
        assert.match(tx, /Part of:.*Bloodline/);
        assert.match(tx, /Finisher:\*\* Uso Splash/);
        assert.match(tx, /Bio:\*\* One half/);
        i = await click('ui:h:mine', priv(P('u1')));
        assert.match(all(i), /My teams[\s\S]*Bloodline\*\* \(Jey Uso\)/);
    });

    await t('/help is a How do I guide; /help all:True still lists every command', async () => {
        let i = await run('help', null, {}, P('u1'));
        assert.match(all(i), /How do I/);
        i = await run('help', null, { all: true }, P('u1'));
        assert.match(all(i), /\/fnlw/);
        const cmds = require('../src/registerCommands').loadCommandData();
        assert.ok(cmds.some((c) => c.name === 'staff'));
        assert.ok(cmds.every((c) => c.description.length <= 100));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await f.pool.end();
    process.exit();
})();
