// 4.2.2: a champion from before the bot (a reign added by name only) who retains gets a defense on the ORIGINAL reign,
// and that reign is tied to the team from then on. Undo puts it back.
const assert = require('assert');
const f = require('./fixtures');
const { withTransaction } = require('../src/db/pool');
const L = require('../src/utils/titleLogic');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;
async function log(title, winner, members) {
    const matchId = (await q(`insert into matches (guild_id, match_type, logged_by, title_id) values ($1,'tag2v2','admin1',$2) returning id`, [G, title.id]))[0].id;
    const effect = await withTransaction((c) => L.applyTitleResult(c, { guildId: G, title, matchId, subject: winner, memberIds: members, participants: [winner], actor: 'admin1' }));
    return { id: matchId, title_effect: effect };
}
const undo = (m) => withTransaction((c) => L.undoMatchEffect(c, m));
async function oldReign(title, name, { members = [], character = null } = {}) {
    await f.pool.query(`update title_reigns set lost_date = '2026-01-01' where title_id = $1 and lost_date is null`, [title.id]);
    const r = (await q(`insert into title_reigns (guild_id, title_id, reign_char_name, character_id, won_date, defenses, is_backfilled, entered_by)
        values ($1,$2,$3,$4,'2025-06-01',4,true,'admin1') returning id`, [G, title.id, name, character]))[0].id;
    for (const m of members) await f.pool.query(`insert into title_reign_members (reign_id, character_id) values ($1,$2)`, [r, m]);
    await L.setVacancy(f.pool, title.id);
    return String(r);
}
const reigns = async (title) => q(`select id::text, team_id::text, character_id::text, defenses, lost_date from title_reigns where title_id=$1 order by won_date, id`, [title.id]);

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    const [a, b, c, d] = [await f.makeChar(G, 'p0', 'Jey Uso'), await f.makeChar(G, 'p1', 'Jimmy Uso'), await f.makeChar(G, 'p2', 'Cody'), await f.makeChar(G, 'p3', 'Sami')];
    const usos = await f.makeTeam(G, 'The Usos', 'mens', [a, b]);
    const other = await f.makeTeam(G, 'Cody & Sami', 'mens', [c, d]);
    const tag = (await q(`select * from titles where guild_id=$1 and is_tag_title and division='mens' limit 1`, [G]))[0];
    const single = (await q(`select * from titles where guild_id=$1 and not is_tag_title and division='mens' limit 1`, [G]))[0];
    const USOS = { type: 'team', id: usos };

    await t('pre-bot tag champs (by team name) retain → defense on the original reign, not a new one', async () => {
        const r = await oldReign(tag, 'Usos'); // "The" left off, different case is fine too
        const m = await log(tag, USOS, [a, b]);
        assert.strictEqual(m.title_effect.type, 'defense');
        const rs = await reigns(tag);
        assert.strictEqual(rs.filter((x) => !x.lost_date).length, 1);
        const cur = rs.find((x) => !x.lost_date);
        assert.strictEqual(cur.id, r);
        assert.strictEqual(cur.defenses, 5);
        assert.strictEqual(cur.team_id, usos, 'now tied to the team');
        assert.deepStrictEqual((await q(`select character_id::text from title_reign_members where reign_id=$1 order by 1`, [r])).map((x) => x.character_id), [a, b].sort());
        // next defense is an ordinary one
        const m2 = await log(tag, USOS, [a, b]);
        assert.strictEqual(m2.title_effect.type, 'defense');
        assert.ok(!m2.title_effect.linked);
        await undo(m2);
        // undoing the first puts the reign back to name-only
        await undo(m);
        const back = (await reigns(tag)).find((x) => x.id === r);
        assert.strictEqual(back.team_id, null);
        assert.strictEqual(back.defenses, 4);
        assert.strictEqual((await q(`select count(*)::int n from title_reign_members where reign_id=$1`, [r]))[0].n, 0);
    });

    await t('matched by the wrestlers\' names ("Jey & Jimmy Uso") or by the wrestlers saved on the reign', async () => {
        await oldReign(tag, 'Jimmy Uso & Jey Uso');
        let m = await log(tag, USOS, [a, b]);
        assert.strictEqual(m.title_effect.type, 'defense');
        await undo(m);
        const r = await oldReign(tag, 'Bloodline Twins', { members: [a, b] });
        m = await log(tag, USOS, [a, b]);
        assert.strictEqual(m.title_effect.type, 'defense');
        assert.strictEqual((await reigns(tag)).find((x) => x.id === r).team_id, usos);
        assert.deepStrictEqual(m.title_effect.linked.added_members, [], 'members already saved are kept as they were');
        await undo(m);
    });

    await t('a DIFFERENT team beating the pre-bot champs is still a title change', async () => {
        const r = await oldReign(tag, 'The Usos');
        const m = await log(tag, { type: 'team', id: other }, [c, d]);
        assert.strictEqual(m.title_effect.type, 'title_change');
        assert.ok((await reigns(tag)).find((x) => x.id === r).lost_date);
        await undo(m);
        // and a team that only shares one wrestler isn't the champion
        const mixed = await f.makeTeam(G, 'Jey & Cody', 'mens', [a, c]);
        const m3 = await log(tag, { type: 'team', id: mixed }, [a, c]);
        assert.strictEqual(m3.title_effect.type, 'title_change');
        await undo(m3);
    });

    await t('singles: a name-only pre-bot champ who retains keeps the original reign', async () => {
        const r = await oldReign(single, 'cody');
        const m = await log(single, { type: 'character', id: c }, [c]);
        assert.strictEqual(m.title_effect.type, 'defense');
        assert.strictEqual((await reigns(single)).find((x) => x.id === r).character_id, c);
        await undo(m);
        assert.strictEqual((await reigns(single)).find((x) => x.id === r).character_id, null);
        const m2 = await log(single, { type: 'character', id: d }, [d]);
        assert.strictEqual(m2.title_effect.type, 'title_change');
        await undo(m2);
    });

    await t('the pre-bot champs can\'t also be named #1 contender', async () => {
        await oldReign(tag, 'The Usos');
        const { setContender } = require('../src/utils/contenderLogic');
        await assert.rejects(() => withTransaction((cl) => setContender(cl, { guildId: G, title: tag, subject: USOS, subjectDivision: 'mens', earnedVia: 'staff', awardedBy: 'admin1' })), /already hold that title/);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
    await f.pool.end();
    process.exit();
})();
