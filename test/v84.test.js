// 4.11: /liljimmy → /staffjimmy; Lil Jimmy's personality (GOATs, favorites from stats, staff-only doghouse, moods,
//       running gags, remembering members, fair in everything that counts); smarter routing; sign-ups lookup.
const assert = require('assert');
const f = require('./fixtures');
const { run, text } = require('./mock');

let passed = 0, failed = 0;
async function t(name, fn) {
    try { await fn(); passed++; console.log('  ok  ', name); }
    catch (e) { failed++; console.log('  FAIL', name, '\n      ', (e.stack || e.message).split('\n').slice(0, 7).join('\n       ')); }
}
const G = 'g1';
const ai = require('../src/utils/ai');
const A = require('../src/modules/ask');
const J = require('../src/utils/jimmyPersona');

let calls = [];
let script = null;
ai.setTransport(async (body) => {
    calls.push(body);
    if (script) return script(body);
    return { content: [{ type: 'text', text: 'Jimmy here' }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } };
});
const use = (name, input) => ({ content: [{ type: 'tool_use', id: `t${Math.random()}`, name, input }], stop_reason: 'tool_use', usage: { input_tokens: 5, output_tokens: 5 } });
const say = (x) => ({ content: [{ type: 'text', text: x }], stop_reason: 'end_turn', usage: { input_tokens: 5, output_tokens: 5 } });

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    process.env.ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || 'test-key';
    const cody = await f.makeChar(G, 'u1', 'Cody Rhodes', 'mens');
    const seth = await f.makeChar(G, 'u2', 'Seth Rollins', 'mens');
    const penta = await f.makeChar(G, 'u3', 'Penta', 'mens');
    const bianca = await f.makeChar(G, 'u4', 'Bianca Belair', 'womens');
    const { logMatch } = require('../src/utils/matchService');
    for (let k = 0; k < 3; k++) await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [cody, seth], winnerIndex: 0, actor: 'admin1', overrideCooldown: true });

    await t('/liljimmy is now /staffjimmy (the old file is retired)', async () => {
        const cmd = require('../src/commands/staffjimmy').data.toJSON();
        assert.strictEqual(cmd.name, 'staffjimmy');
        assert.ok(require('../src/commands.retired').has('liljimmy.js'));
        const i = await run('staffjimmy', null, { ask: 'hi' });
        assert.match(text(i), /Pick \/staffjimmy's channel first/);
        assert.match(require('../src/commands/help').ORDER ? require('../src/commands/help').ORDER.join(',') : 'staffjimmy', /staffjimmy/);
    });

    await t('GOATs start as Steve Jefferson, Juggernaut and Super Uso', async () => {
        const l = await J.lists(G);
        assert.deepStrictEqual(l.goat.map((x) => x.name), ['Steve Jefferson', 'Juggernaut', 'Super Uso']);
        await J.lists(G); // seeded once
        assert.strictEqual((await f.pool.query(`SELECT COUNT(*)::int AS n FROM jimmy_people WHERE list = 'goat'`)).rows[0].n, 3);
    });

    await t('staff change the lists through /staffjimmy (jimmy_lists); members can\'t', async () => {
        const R = require('../src/utils/aiAssistant');
        let out = await R.readTool(G, 'jimmy_lists', { action: 'add', list: 'doghouse', name: 'seth', note: 'for that promo' }, { userId: 'admin1' });
        assert.match(out, /Added \*\*Seth Rollins\*\* to 🐶 Doghouse \(for that promo\)/);
        out = await R.readTool(G, 'jimmy_lists', { action: 'add', list: 'goat', name: 'The Rock' }, { userId: 'admin1' });
        assert.match(out, /Added \*\*The Rock\*\* to 🐐 GOATs/); // legends don't need to be on the roster
        await assert.rejects(R.readTool(G, 'jimmy_lists', { action: 'add', list: 'fav', name: 'Nobody Atall' }, { userId: 'admin1' }), /couldn't find/);
        out = await R.readTool(G, 'jimmy_lists', { action: 'remove', list: 'goat', name: 'the rock' }, { userId: 'admin1' });
        assert.match(out, /Removed/);
        assert.ok(R.READ_TOOLS.some((x) => x.name === 'jimmy_lists'));
        assert.ok(!A.ASK_TOOLS_ALLOWED.includes('jimmy_lists'));
        await assert.rejects(A.askTool(G, 'u1', 'jimmy_lists', { action: 'add', list: 'doghouse', name: 'cody' }), /Not available/);
    });

    await t('favorites come from stats (3-match win streak); the doghouse beats a stat', async () => {
        const fav = await J.currentFavorites(G);
        assert.ok(fav.some((x) => x.name === 'Cody Rhodes' && /win streak/.test(x.why)), JSON.stringify(fav));
        await f.pool.query(`INSERT INTO jimmy_people (guild_id, list, name) VALUES ($1,'doghouse','Cody Rhodes')`, [G]);
        assert.ok(!(await J.currentFavorites(G)).some((x) => x.name === 'Cody Rhodes'));
        await f.pool.query(`DELETE FROM jimmy_people WHERE name = 'Cody Rhodes'`);
    });

    await t('the persona: GOATs, favorites, doghouse, mood, gags, fairness rules, and remembering members', async () => {
        await J.remember(G, 'u7', 'how is cody doing', 'Cody is my guy');
        await J.remember(G, 'u7', 'cody stats pls', 'still my guy');
        calls = [];
        const p = await A.answer(G, 'u7', 'yo jimmy who are your goats');
        const sys = calls[0].system;
        for (const x of ['Steve Jefferson', 'Juggernaut', 'Super Uso', '3-match win streak', 'Seth Rollins (for that promo)', 'Big Jimmy\'s Discount Mattresses', 'Kevin', 'wings', 'Your mood today', 'how is cody doing', 'never the real people', 'list is still full', 'no predictions']) {
            assert.ok(sys.includes(x), `system prompt has: ${x}`);
        }
        assert.ok(/GOATs and favorites \(and a doghouse\)/.test(sys), 'GM voice updated');
        assert.ok(!/never play favorites/.test(sys));
        const saved = (await f.pool.query(`SELECT * FROM jimmy_chats WHERE user_id = 'u7' ORDER BY id DESC LIMIT 1`)).rows[0];
        assert.strictEqual(saved.question, 'yo jimmy who are your goats');
        assert.ok(p.embeds);
    });

    await t('mood: grumpy on a dead week, hyped right after a PLE', async () => {
        const slow = await J.mood(G);
        assert.strictEqual(slow.mood, 'grumpy'); assert.match(slow.why, /only 3 matches/);
        await f.pool.query(`UPDATE matches SET created_at = now() - interval '30 days' WHERE guild_id = $1`, [G]);
        assert.match((await J.mood(G)).why, /not a single match/);
        await f.pool.query(`INSERT INTO ples (guild_id, name, show_date, created_by) VALUES ($1,'WrestleJam',CURRENT_DATE - 1,'a')`, [G]);
        const m = await J.mood(G);
        assert.strictEqual(m.mood, 'hyped'); assert.match(m.why, /WrestleJam/);
    });

    await t('questions that just END in "card"/"record"/"rules" aren\'t name lookups anymore', async () => {
        assert.strictEqual(A.route('did penta and bianca sign up for the smackdown card').kind, 'ai');
        assert.strictEqual(A.route('who has the most wins').kind, 'ai');
        assert.strictEqual(A.route('is cody record good this year or not really').kind, 'ai');
        assert.strictEqual(A.route('cody card').kind, 'card');
        assert.strictEqual(A.route("cody's record").kind, 'stats');
        assert.strictEqual(A.route('the miz fins').kind, 'moves');
        assert.strictEqual(A.route('who plays the miz').kind, 'whoplays');
        assert.strictEqual(A.route('ladder rules').kind, 'rules');
    });

    await t('sign-ups: Lil Jimmy can see who signed up', async () => {
        const S = require('../src/utils/signupUtils');
        const { rows: [su] } = await f.pool.query(`INSERT INTO signups (guild_id, title, channel_id, created_by, kind) VALUES ($1,'RAW & SmackDown Week 10','ch1','admin1','main') RETURNING *`, [G]);
        const c = (await f.pool.query(`SELECT * FROM characters WHERE id = $1`, [penta])).rows[0];
        await S.addEntry(su, c);
        const out = await A.askTool(G, 'u1', 'signups', {});
        assert.match(out, /RAW & SmackDown Week 10/); assert.match(out, /Penta/); assert.ok(!/Bianca/.test(out));
        let step = 0;
        calls = [];
        script = () => (++step === 1 ? use('signups', { kind: 'main' }) : say('Penta is in, Bianca ain\'t signed up yet, champ.'));
        const p = await A.answer(G, 'u1', 'did penta and bianca sign up for the smackdown card');
        script = null;
        assert.match(JSON.stringify(p.embeds[0].toJSON()), /Bianca ain't signed up/);
        assert.ok(calls[0].tools.some((x) => x.name === 'signups'));
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
