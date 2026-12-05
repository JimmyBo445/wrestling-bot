// 4.5.1: 👤 Change champion on a reign: pick a registered team or the two wrestlers from lists (no typing names).
const assert = require('assert');
const f = require('./fixtures');
const { click, text, ids } = require('./mock');
const { logMatch } = require('../src/utils/matchService');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const ADM = { admin: true, user: 'admin1', private: true };
const q = async (sql, a) => (await f.pool.query(sql, a)).rows;

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    const cody = await f.makeChar(G, 'u1', 'Cody Rhodes', 'mens');
    const seth = await f.makeChar(G, 'u2', 'Seth Rollins', 'mens');
    const jey = await f.makeChar(G, 'u3', 'Jey Uso', 'mens');
    const jimmy = await f.makeChar(G, 'u4', 'Jimmy Uso', 'mens');
    const tag = (await q(`SELECT id FROM titles WHERE guild_id = $1 AND is_tag_title AND division = 'mens' LIMIT 1`, [G]))[0].id;
    const IC = await f.titleId(G, 'Intercontinental Championship');
    const preBot = async (titleId, name) => (await q(
        `INSERT INTO title_reigns (guild_id, title_id, reign_char_name, won_date, defenses, entered_by) VALUES ($1,$2,$3,'2025-06-01',3,'admin1') RETURNING id`, [G, titleId, name]))[0].id;

    await t('two wrestlers who aren\'t a team: pick Cody, then Seth; both get the reign, and a retain is another defense of it', async () => {
        const reign = await preBot(tag, 'Old Champs');
        await f.pool.query(`UPDATE titles SET is_vacant = false WHERE id = $1`, [tag]);
        let i = await click(`ui:tt:rc:${reign}`, ADM);
        assert.match(text(i), /Pick their tag team, or the two wrestlers/);
        assert.ok(ids(i).includes(`ui:pg:trc:${reign}:mens:0`), '🤼 Pick the two wrestlers');
        assert.ok(ids(i).includes(`ui:tt:rcn:${reign}`), '✏️ Type a name instead');
        i = await click(`ui:pk:trc:${reign}`, { ...ADM, values: [cody] });
        assert.match(text(i), /Now pick their tag partner/);
        i = await click(`ui:pk:trp:${reign}.${cody}`, { ...ADM, values: [cody] });
        assert.match(text(i), /different wrestler/);
        i = await click(`ui:pk:trp:${reign}.${cody}`, { ...ADM, values: [seth] });
        assert.match(text(i), /Cody Rhodes/);
        const m = (await q(`SELECT character_id FROM title_reign_members WHERE reign_id = $1 ORDER BY character_id`, [reign])).map((r) => String(r.character_id));
        assert.deepStrictEqual(m.sort(), [cody, seth].sort());
        const rr = (await q(`SELECT lost_date, defenses FROM title_reigns WHERE id = $1`, [reign]))[0];
        assert.ok(!rr.lost_date && rr.defenses === 3, 'still current, defenses kept');
    });

    await t('a registered team: pick it from the menu (or pick its two wrestlers and it goes to the team)', async () => {
        await f.pool.query(`DELETE FROM title_reigns`);
        const { rows: [team] } = await f.pool.query(`INSERT INTO teams (guild_id, name, division, created_by) VALUES ($1, 'The Bloodline', 'mens', 'admin1') RETURNING id`, [G]);
        for (const c of [jey, jimmy]) await f.pool.query(`INSERT INTO team_members (team_id, character_id) VALUES ($1,$2)`, [team.id, c]);
        let reign = await preBot(tag, 'The Usos (old)');
        let i = await click(`ui:tt:rc:${reign}`, ADM);
        assert.ok(ids(i).includes(`ui:tt:rct:${reign}`), 'team menu');
        assert.match(JSON.stringify(i.responses), /The Bloodline[\s\S]*Jey Uso & Jimmy Uso/);
        i = await click(`ui:tt:rct:${reign}`, { ...ADM, values: [String(team.id)] });
        assert.strictEqual(String((await q(`SELECT team_id FROM title_reigns WHERE id = $1`, [reign]))[0].team_id), String(team.id));
        await f.pool.query(`DELETE FROM title_reigns`);
        reign = await preBot(tag, 'Usos');
        await click(`ui:pk:trp:${reign}.${jimmy}`, { ...ADM, values: [jey] });
        assert.strictEqual(String((await q(`SELECT team_id FROM title_reigns WHERE id = $1`, [reign]))[0].team_id), String(team.id), 'two wrestlers of a team → the team');
        // a retain is a defense of the same reign (both sides of a tag title match must be registered teams)
        const { rows: [t2] } = await f.pool.query(`INSERT INTO teams (guild_id, name, division, created_by) VALUES ($1, 'Cody & Seth', 'mens', 'admin1') RETURNING id`, [G]);
        for (const c of [cody, seth]) await f.pool.query(`INSERT INTO team_members (team_id, character_id) VALUES ($1,$2)`, [t2.id, c]);
        await logMatch({ guildId: G, matchType: 'tag2v2', winningTeam: 1, slotCharacterIds: [jey, jimmy, cody, seth], titleValue: tag, actor: 'admin1', overrideCooldown: true });
        const rows = await q(`SELECT id, defenses FROM title_reigns WHERE title_id = $1`, [tag]);
        assert.strictEqual(rows.length, 1, 'no new reign');
        assert.strictEqual(rows[0].defenses, 4);
    });

    await t('singles belt: pick the wrestler', async () => {
        const reign = await preBot(IC, 'Cody');
        let i = await click(`ui:tt:rc:${reign}`, ADM);
        assert.ok(ids(i).includes(`ui:pg:trs:${reign}:mens:0`));
        i = await click(`ui:pk:trs:${reign}`, { ...ADM, values: [cody] });
        assert.strictEqual(String((await q(`SELECT character_id FROM title_reigns WHERE id = $1`, [reign]))[0].character_id), cody);
        i = await click(`ui:tt:rcn:${reign}`, ADM);
        assert.deepStrictEqual(require('./mock').modalOf(i).inputs, ['champion'], 'typing a name still works');
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
