// 4.4.0: story & presentation. Card extras (main event, eliminator, guest roles, fun / typed stipulations),
// angles, turns, fines & suspensions, bounties, injury storylines (opt-in), open challenges, #ANDNEW / #ANDSTILL /
// #1 CONTENDER, Grand Slam, venues, commentary booths, "Previously on…", entrance theme links, profile story.
const assert = require('assert');
const f = require('./fixtures');
const { click, text, ids, modalOf, sent, client, dms } = require('./mock');
const svc = require('../src/utils/cardService');
const { logMatch } = require('../src/utils/matchService');
const ai = require('../src/utils/ai');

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
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));
// 4.6: news posts now draw a graphic first, so wait until the post shows up (up to ~15s)
const waitNews = async (re) => { for (let k = 0; k < 75 && !posts('news').some((p) => re.test(p)); k++) await wait(200); };
const posts = (ch) => sent.filter((m) => m.channelId === ch).map((m) => [m.payload.content, ...(m.payload.embeds || []).map((e) => { const j = e.toJSON ? e.toJSON() : e.data || e; return `${j.title || ''} ${j.description || ''}`; })].join(' '));
const comps = (m) => JSON.stringify((m.payload.components || []).map((r) => (r.toJSON ? r.toJSON() : r)));
let lastPrompt = '';
ai.setTransport(async (body) => { lastPrompt = `${body.system}\n${body.messages[0].content}`; return { content: [{ type: 'text', text: /venue/i.test(body.system) ? 'The Thunderdome, Las Vegas' : '**Ethan King:** OH MY!' }], usage: { input_tokens: 10, output_tokens: 10 } }; });
ai.setClient(client);

(async () => {
    await f.resetDb();
    await f.ensureGuild(G);
    await f.pool.query(`UPDATE guilds SET pending_channel_id = 'approvals', admin_channel_id = 'staffroom', ai_news_channel_id = 'news', commentary_channel_id = 'booth' WHERE guild_id = $1`, [G]);
    const A = await f.makeChar(G, 'u1', 'Cody', 'mens');
    const B = await f.makeChar(G, 'u2', 'Seth', 'mens');
    const C = await f.makeChar(G, 'u3', 'Drew', 'mens');
    const D = await f.makeChar(G, 'u4', 'Punk', 'mens');
    const W1 = await f.makeChar(G, 'u5', 'Rhea', 'womens');
    const IC = await f.titleId(G, 'Intercontinental Championship');
    const US = await f.titleId(G, 'United States Championship');

    await t('menus: 🎭 Story is in the staff list, 🎭 Storylines in Home; members can\'t open Story', async () => {
        let i = await click('ui:h:staff', priv(ADM));
        assert.ok(ids(i).includes('ui:sy:h'));
        i = await click('ui:h:home', priv(P('u1')));
        assert.ok(ids(i).includes('ui:sy:m'));
        i = await click('ui:sy:h', priv(P('u1')));
        assert.match(text(i), /admins and staff|staff/i);
        i = await click('ui:sy:h', priv(ADM));
        assert.match(text(i), /🎭 Story[\s\S]*Angle[\s\S]*Bounties/);
        assert.match(text(i), /<#news>/);
        i = await click('ui:sy:m', priv(P('u1')));
        assert.match(text(i), /Storylines[\s\S]*Open challenges[\s\S]*Bounty board/);
    });

    let draftId;
    await t('🎟 card extras: main event (one per division), eliminator, guest referee, fun and typed stipulations; the card text shows them', async () => {
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [A, B] });
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [C, D] });
        draftId = (await q(`SELECT id FROM card_drafts WHERE guild_id = $1 AND brand = 'raw' AND division = 'mens'`, [G]))[0].id;
        let i = await click(`cardui:mp:${draftId}:1`, priv(ADM));
        assert.ok(ids(i).includes(`ui:cx:v:${draftId}:1`), 'Extras button on the match');
        i = await click(`ui:cx:v:${draftId}:1`, priv(ADM));
        assert.match(text(i), /Extras for match 1/);
        await click(`ui:cx:mn:${draftId}:1`, priv(ADM));
        i = await click(`ui:cx:mn:${draftId}:2`, priv(ADM));
        assert.match(text(i), /main event/);
        const ex = await q(`SELECT position, extras FROM card_draft_matches WHERE draft_id = $1 ORDER BY position`, [draftId]);
        assert.ok(!ex[0].extras?.main && ex[1].extras?.main, 'only one main event per division');
        i = await click(`ui:cx:el:${draftId}:1`, priv({ ...ADM, values: [IC] }));
        assert.match(text(i), /Intercontinental Championship Eliminator/);
        i = await click(`ui:cx:gr:${draftId}:1`, priv({ ...ADM, values: ['referee'] }));
        assert.match(text(i), /special guest/i);
        i = await click(`ui:pk:cxg:${draftId}.1.referee`, priv({ ...ADM, values: [A] }));
        assert.match(text(i), /in this match/, 'someone in the match can\'t be the referee');
        i = await click(`ui:pk:cxg:${draftId}.1.referee`, priv({ ...ADM, values: [W1] }));
        assert.match(text(i), /Special Guest Referee: \*\*Rhea\*\*|Special Guest Referee: Rhea/);
        i = await click(`ui:cx:fs:${draftId}:1`, priv({ ...ADM, values: ['Food Fight'] }));
        i = await click(`ui:cx:st:${draftId}:2`, priv(ADM));
        assert.deepStrictEqual(modalOf(i).inputs, ['stip']);
        await click(`ui:cx:st:${draftId}:2`, priv({ ...ADM, fields: { stip: 'Loser Wears a Tutu' } }));
        const d = (await svc.brandDrafts(G, 'raw')).find((x) => String(x.id) === String(draftId));
        const desc = await svc.describeCard(d);
        assert.match(desc, /Cody vs Seth[\s\S]*Intercontinental Championship Eliminator[\s\S]*Food Fight[\s\S]*Special Guest Referee: Rhea/);
        assert.match(desc, /Drew vs Punk[\s\S]*Loser Wears a Tutu[\s\S]*⭐ Main event/);
        // the extras survive the card being rewritten (move a match)
        await svc.removeMatchFromCard(G, 'raw', 'mens', 3).catch(() => {});
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [A, C], allowTwice: true });
        const again = await q(`SELECT extras FROM card_draft_matches WHERE draft_id = $1 ORDER BY position`, [draftId]);
        assert.ok(again[0].extras?.elim && again[0].extras?.guest?.name === 'Rhea' && again[1].extras?.main);
        await svc.removeMatchFromCard(G, 'raw', 'mens', 3);
        // the card picture's stipulation line
        const data = require('../src/utils/cardExtras').line({ ...again[0], contender_title_id: IC, stipulation: 'Food Fight' }, 'Intercontinental Championship');
        assert.strictEqual(data, 'Intercontinental Championship Eliminator · Food Fight · Special Guest Referee: Rhea');
    });

    await t('🎯 the eliminator winner becomes #1 contender and a #1 CONTENDER post goes out; ⭐ not an eliminator clears it', async () => {
        const r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [A, B], winnerIndex: 0, actor: 'admin1' });
        assert.strictEqual(r.effect?.kind, 'contender');
        await waitNews(/#1 CONTENDER/);
        assert.ok(posts('news').some((p) => /#1 CONTENDER[\s\S]*Cody[\s\S]*Intercontinental Championship Eliminator/.test(p)), posts('news').join('\n'));
        // clearing an eliminator also clears its #1 contender title (a plain stipulation stays)
        await svc.addMatchToCard(G, 'raw', { matchType: 'singles', characterIds: [C, D], allowTwice: true });
        await click(`ui:cx:el:${draftId}:3`, priv({ ...ADM, values: [US] }));
        let s3 = (await q(`SELECT contender_title_id, extras FROM card_draft_matches WHERE draft_id = $1 AND position = 3`, [draftId]))[0];
        assert.ok(s3.contender_title_id && s3.extras?.elim);
        await click(`ui:cx:el:${draftId}:3`, priv({ ...ADM, values: ['none'] }));
        s3 = (await q(`SELECT contender_title_id, extras FROM card_draft_matches WHERE draft_id = $1 AND position = 3`, [draftId]))[0];
        assert.ok(!s3.contender_title_id && !s3.extras);
        await svc.removeMatchFromCard(G, 'raw', 'mens', 3);
    });

    await t('💥 angle: pick type → who → to who → form; heat goes up (a feud starts), news post, story event, profile', async () => {
        let i = await click('ui:sy:a:0', priv(ADM));
        assert.ok(ids(i).includes('ui:sy:at:0'));
        i = await click('ui:sy:at:0', priv({ ...ADM, values: ['runin'] }));
        assert.match(text(i), /who did it/);
        i = await click('ui:pk:sa1:runin.0', priv({ ...ADM, values: [C] }));
        assert.match(text(i), /who did it happen to/);
        i = await click(`ui:pk:sa2:runin.0.${C}`, priv({ ...ADM, values: [D] }));
        assert.deepStrictEqual(modalOf(i).inputs, ['details'], 'no injury field: Punk has not opted in');
        i = await click(`ui:sy:am:runin:0:${C}:${D}`, priv({ ...ADM, fields: { details: 'Right after the main event.' } }));
        assert.match(text(i), /Angle added[\s\S]*Drew[\s\S]*Punk[\s\S]*feud got hotter[\s\S]*Posted in <#news>/);
        const feud = (await q(`SELECT * FROM feuds WHERE guild_id = $1`, [G]))[0];
        assert.ok(feud && feud.boost > 0, 'feud started with heat');
        assert.strictEqual((await q(`SELECT COUNT(*)::int AS n FROM feud_entries WHERE feud_id = $1`, [feud.id]))[0].n, 1);
        assert.ok(posts('news').some((p) => /RUN-IN[\s\S]*Drew[\s\S]*Punk[\s\S]*Right after the main event/.test(p)));
        i = await click(`ui:w:o:${D}`, priv(P('u4')));
        assert.match(text(i), /🎭 Story[\s\S]*Drew/);
    });

    await t('🤕 injury storylines are opt-in; then an angle can injure them (booking only warns); betrayal can turn them', async () => {
        let i = await click(`ui:pk:sij:0`, priv({ ...ADM, values: [B] }));
        assert.match(text(i), /OFF/);
        i = await click(`ui:sy:iw:${B}:on`, priv(ADM));
        assert.match(text(i), /now \*\*ON\*\*/);
        i = await click(`ui:pk:sa2:betrayal.0.${A}`, priv({ ...ADM, values: [B] }));
        assert.deepStrictEqual(modalOf(i).inputs, ['details', 'injury', 'turn']);
        i = await click(`ui:sy:am:betrayal:0:${A}:${B}`, priv({ ...ADM, fields: { injury: '400' } }));
        assert.match(text(i), /1 to 365/);
        i = await click(`ui:sy:am:betrayal:0:${A}:${B}`, priv({ ...ADM, fields: { injury: '14', turn: 'heel' } }));
        assert.match(text(i), /injured for 14 days[\s\S]*Cody is now heel/);
        const inj = await q(`SELECT reason FROM injuries WHERE character_id = $1 AND cleared_at IS NULL`, [B]);
        assert.match(inj[0].reason, /Storyline: Betrayal/);
        assert.strictEqual((await q(`SELECT alignment FROM characters WHERE id = $1`, [A]))[0].alignment, 'heel');
        // an angle can't injure someone who hasn't opted in
        i = await click(`ui:sy:am:beatdown:0:${A}:${C}`, priv({ ...ADM, fields: { injury: '7' } }));
        assert.match(text(i), /hasn't opted in/);
        // booking the injured wrestler only warns
        const r = await svc.addMatchToCard(G, 'smackdown', { matchType: 'singles', characterIds: [B, D] });
        assert.ok(r.warnings.some((w) => /injured/.test(w)));
    });

    await t('🔄 turn: heel/face/neutral, a news post, and commentary gets it in its facts', async () => {
        let i = await click(`ui:pk:stn:0`, priv({ ...ADM, values: [C] }));
        assert.ok(ids(i).includes(`ui:sy:tw:${C}:face`));
        i = await click(`ui:sy:tw:${C}:face`, priv(ADM));
        assert.deepStrictEqual(modalOf(i).inputs, ['reason']);
        i = await click(`ui:sy:tm:${C}:face`, priv({ ...ADM, fields: { reason: 'He saved Cody from a beatdown.' } }));
        assert.match(text(i), /Drew is now face/);
        assert.ok(posts('news').some((p) => /DREW HAS TURNED FACE/.test(p)));
        const c = (await q(`SELECT alignment, turned_at FROM characters WHERE id = $1`, [C]))[0];
        assert.ok(c.alignment === 'face' && c.turned_at);
        i = await click(`ui:w:o:${C}`, priv(P('u3')));
        assert.match(text(i), /Turned face on/);
    });

    await t('⚖️ fines and suspensions are story only: announced, on the profile, never block booking', async () => {
        let i = await click(`ui:pk:sfn:0`, priv({ ...ADM, values: [D] }));
        assert.ok(ids(i).includes(`ui:sy:fk:${D}:suspension`));
        i = await click(`ui:sy:fk:${D}:suspension`, priv(ADM));
        assert.deepStrictEqual(modalOf(i).inputs, ['amount', 'reason']);
        i = await click(`ui:sy:fm:${D}:suspension`, priv({ ...ADM, fields: { amount: '2 weeks', reason: 'attacking a referee' } }));
        assert.match(text(i), /Punk\*\* was suspended for \*\*2 weeks\*\* for attacking a referee/);
        assert.ok(posts('news').some((p) => /OFFICIAL: SUSPENSION[\s\S]*Punk/.test(p)));
        await svc.addMatchToCard(G, 'smackdown', { matchType: 'singles', characterIds: [D, C], allowTwice: true });
        await click(`ui:pk:sfn:0`, priv({ ...ADM, values: [C] }));
        i = await click(`ui:sy:fm:${C}:fine`, priv({ ...ADM, fields: {} }));
        assert.match(text(i), /Drew\*\* was fined by the GM/);
    });

    await t('💰 bounties: staff set one (posted), it shows on the board and profile, and beating the target prompts staff to award it', async () => {
        let i = await click('ui:sy:b', priv(ADM));
        assert.ok(ids(i).includes('ui:pg:sbt:0:all:0'));
        i = await click('ui:pk:sbt:0', priv({ ...ADM, values: [D] }));
        assert.ok(ids(i).includes(`ui:sy:br:${D}`));
        i = await click(`ui:sy:br:${D}`, priv({ ...ADM, values: ['funny'] }));
        assert.deepStrictEqual(modalOf(i).inputs, ['reward']);
        i = await click(`ui:sy:bm:${D}:funny`, priv({ ...ADM, fields: { reward: 'Punk has to carry their bags for a month' } }));
        assert.match(text(i), /Bounty on Punk is up/);
        assert.ok(posts('news').some((p) => /BOUNTY: PUNK[\s\S]*Something funny/.test(p)));
        i = await click('ui:sy:m', priv(P('u1')));
        assert.match(text(i), /Bounty board[\s\S]*Punk/);
        i = await click(`ui:w:o:${D}`, priv(P('u1')));
        assert.match(text(i), /Bounty on their head/);
        sent.length = 0;
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [C, D], winnerIndex: 0, actor: 'admin1', overrideCooldown: true });
        await wait();
        const prompt = sent.find((m) => m.channelId === 'staffroom' && /bounty/.test(m.payload.content));
        assert.ok(prompt, 'staff are asked');
        const b = (await q(`SELECT id FROM bounties WHERE guild_id = $1`, [G]))[0].id;
        assert.match(comps(prompt), new RegExp(`ui:sy:bw:${b}:${C}`));
        i = await click(`ui:sy:bw:${b}:${C}`, { ...ADM, message: { id: 'p1', flags: 0, components: [] } });
        assert.match(JSON.stringify(i.responses), /Drew claimed the bounty on Punk/);
        assert.ok(posts('news').some((p) => /BOUNTY CLAIMED[\s\S]*Drew[\s\S]*Punk/.test(p)));
        i = await click(`ui:sy:bw:${b}:${C}`, { ...ADM, message: { id: 'p1', flags: 0, components: [] } });
        assert.match(JSON.stringify(i.responses), /already closed/);
    });

    await t('📣 open challenge: issue (announced) → someone in the division accepts → staff approve → booked as an Open Challenge', async () => {
        let i = await click('ui:oc:n', priv(P('u1')));
        assert.deepStrictEqual(modalOf(i).inputs, ['note']);
        i = await click(`ui:oc:nm:${A}`, priv({ ...P('u1'), fields: { note: 'Anybody. Anytime.' } }));
        assert.match(text(i), /Challenge issued for Cody/);
        assert.ok(posts('news').some((p) => /OPEN CHALLENGE: CODY/.test(p)));
        i = await click(`ui:oc:nm:${A}`, priv({ ...P('u1'), fields: {} }));
        assert.match(text(i), /already has an open challenge/);
        const ocId = (await q(`SELECT id FROM open_challenges WHERE guild_id = $1`, [G]))[0].id;
        i = await click('ui:oc:a', priv({ ...P('u1'), values: [String(ocId)] }));
        assert.match(text(i), /your own challenge/);
        i = await click('ui:oc:a', priv({ ...P('u5'), values: [String(ocId)] }));
        assert.match(text(i), /Men's wrestler/);
        sent.length = 0;
        i = await click('ui:oc:a', priv({ ...P('u2'), values: [String(ocId)] }));
        assert.match(text(i), /Seth\*\* accepted \*\*Cody/);
        const card = sent.find((m) => m.channelId === 'approvals');
        assert.ok(card && /ui:oc:ok/.test(comps(card)), 'staff get Book it buttons');
        assert.doesNotMatch(comps(card), /luchaderpy/, 'only brands that take Men\'s matches');
        i = await click(`ui:oc:ok:${ocId}:smackdown`, { ...P('u2'), message: { id: card.id, flags: 0, components: [] } });
        assert.match(JSON.stringify(i.responses), /admins|staff/i);
        i = await click(`ui:oc:ok:${ocId}:smackdown`, { ...ADM, message: { id: card.id, flags: 0, components: [] } });
        assert.match(JSON.stringify(i.responses), /Approved and booked|Booked on SmackDown/);
        const slot = await q(`SELECT cdm.extras FROM card_draft_matches cdm JOIN card_drafts cd ON cd.id = cdm.draft_id WHERE cd.brand = 'smackdown' AND cdm.character_ids @> ARRAY[$1::bigint, $2::bigint]`, [A, B]);
        assert.ok(slot[0]?.extras?.oc, 'marked as an open challenge on the card');
        assert.ok(dms.some((d) => d.id === 'u1' && /booked/.test(d.content)));
        assert.strictEqual((await q(`SELECT status FROM open_challenges WHERE id = $1`, [ocId]))[0].status, 'booked');
    });

    await t('🏆 #ANDNEW posts by itself (with the Grand Slam); a defense asks staff about #ANDSTILL', async () => {
        let i = await click('ui:sy:gs', priv(ADM));
        assert.ok(ids(i).includes('ui:sy:gss'));
        i = await click('ui:sy:gss', priv({ ...ADM, values: [US] }));
        assert.match(text(i), /Grand Slam is 1 title/);
        sent.length = 0;
        await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [C, D], winnerIndex: 0, titleValue: US, actor: 'admin1', overrideCooldown: true });
        await waitNews(/#ANDNEW/);
        assert.ok(posts('news').some((p) => /#ANDNEW[\s\S]*Drew[\s\S]*NEW \*\*United States Championship[\s\S]*GRAND SLAM/.test(p)), posts('news').join('\n'));
        sent.length = 0;
        const r = await logMatch({ guildId: G, matchType: 'singles', slotCharacterIds: [C, A], winnerIndex: 0, titleValue: US, actor: 'admin1', overrideCooldown: true });
        await wait();
        assert.ok(!posts('news').some((p) => /#ANDSTILL/.test(p)), 'not automatic');
        const prompt = sent.find((m) => m.channelId === 'staffroom' && /#ANDSTILL/.test(m.payload.content));
        assert.ok(prompt);
        i = await click(`ui:sy:as:${r.matchId}`, { ...ADM, message: { id: prompt.id, flags: 0, components: [] } });
        assert.match(JSON.stringify(i.responses), /#ANDSTILL posted/);
        assert.ok(posts('news').some((p) => /#ANDSTILL[\s\S]*Drew[\s\S]*retained[\s\S]*defense #1/.test(p)));
        i = await click(`ui:w:o:${C}`, priv(P('u3')));
        assert.match(text(i), /Grand Slam champion/);
    });

    await t('🏟 venues: pick, type, let Lil Jimmy pick, clear', async () => {
        let i = await click('ui:sy:vb:raw', priv(ADM));
        assert.ok(ids(i).includes('ui:sy:vs:raw'));
        i = await click('ui:sy:vs:raw', priv({ ...ADM, values: ['Madison Square Garden, New York'] }));
        assert.match(text(i), /RAW is live from \*\*Madison Square Garden/);
        i = await click('ui:sy:vt:smackdown', priv({ ...ADM, fields: { venue: 'The Bingo Hall, Tampa' } }));
        assert.match(text(i), /SmackDown:\*\* The Bingo Hall/);
        i = await click('ui:sy:va:luchaderpy', priv(ADM));
        assert.match(text(i), /Lil Jimmy picked: \*\*The Thunderdome, Las Vegas/);
        i = await click('ui:sy:vc:luchaderpy', priv(ADM));
        assert.match(text(i), /LuchaDerpy has no venue/);
    });

    await t('🎙 commentary: the RAW booth writes from the results, venue, stats and storylines; posts in the commentary channel after ✅', async () => {
        let i = await click('ui:sy:cm', priv(ADM));
        assert.match(text(i), /Ethan King & Magic Man[\s\S]*Demetrius Bartholomew & Paige Kylie[\s\S]*Colby Ladner/);
        i = await click('ui:sy:cb:raw', priv(ADM));
        assert.match(text(i), /commentary recap/i);
        assert.match(lastPrompt, /Ethan King[\s\S]*Magic Man[\s\S]*Madison Square Garden[\s\S]*Results:[\s\S]*Cody def\. Seth[\s\S]*turned face/);
        const d = (await q(`SELECT * FROM ai_drafts WHERE kind = 'commentary' ORDER BY id DESC LIMIT 1`))[0];
        sent.length = 0;
        i = await click(`ui:aid:p:${d.id}`, priv(ADM));
        assert.ok(posts('booth').some((p) => /RAW Commentary · Live from Madison Square Garden/.test(p)), posts('booth').join('\n'));
        // automatic: when a show finishes, the booth's draft goes to the staff channel
        sent.length = 0;
        assert.strictEqual(await require('../src/utils/commentary').autoDraft(G, 'raw'), null, 'same results: no second recap');
        await f.pool.query(`DELETE FROM ai_drafts WHERE kind = 'commentary'`);
        await require('../src/utils/commentary').autoDraft(G, 'raw');
        assert.ok(sent.some((m) => m.channelId === 'staffroom' && /New AI draft/.test(m.payload.content)));
        i = await click('ui:sy:cb:luchaderpy', priv(ADM));
        assert.match(text(i), /no recorded matches/);
        i = await click('ui:sy:ct', priv(ADM));
        assert.match(text(i), /Automatic recaps:\*\* off/);
    });

    await t('🎞 Previously on…: a hype package for a feud, as a draft staff check first', async () => {
        const feud = (await q(`SELECT id FROM feuds WHERE guild_id = $1 LIMIT 1`, [G]))[0].id;
        let i = await click('ui:sy:hp', priv(ADM));
        assert.ok(ids(i).includes('ui:sy:hf'));
        i = await click('ui:sy:hf', priv({ ...ADM, values: [String(feud)] }));
        assert.match(text(i), /hype package/);
        assert.match(lastPrompt, /Previously on FNLW[\s\S]*Drew vs Punk[\s\S]*ran in and attacked/);
        assert.strictEqual((await q(`SELECT voice FROM ai_drafts WHERE kind = 'previously'`))[0].voice, 'previously');
    });

    await t('🎵 entrance theme: song names or YouTube / Spotify links only; profile shows a Listen link', async () => {
        let i = await click(`ui:md:ce:${A}`, priv({ ...P('u1'), fields: { name: 'Cody', alignment: 'heel', bio: '', finisher: '', entrance_theme: 'https://soundcloud.com/x/y' } }));
        assert.match(text(i), /YouTube or Spotify/);
        i = await click(`ui:md:ce:${A}`, priv({ ...P('u1'), fields: { name: 'Cody', alignment: 'heel', bio: '', finisher: '', entrance_theme: 'https://youtu.be/abc123' } }));
        assert.match(text(i), /\[🎵 Listen\]\(https:\/\/youtu\.be\/abc123\)/);
        i = await click(`ui:md:ce:${A}`, priv({ ...P('u1'), fields: { name: 'Cody', alignment: 'heel', bio: '', finisher: '', entrance_theme: 'Kingdom' } }));
        assert.match(text(i), /🎵 Kingdom/);
    });

    await t('📺 Channels: News & announcements and Commentary can be picked', async () => {
        let i = await click('ui:ch:h', priv(ADM));
        assert.match(JSON.stringify(i.responses), /commentary/);
        i = await click('ui:ch:s:commentary', priv({ ...ADM, values: ['booth2'] }));
        assert.strictEqual((await q(`SELECT commentary_channel_id FROM guilds WHERE guild_id = $1`, [G]))[0].commentary_channel_id, 'booth2');
        i = await click('ui:ch:off:news', priv(ADM));
        assert.strictEqual((await q(`SELECT ai_news_channel_id FROM guilds WHERE guild_id = $1`, [G]))[0].ai_news_channel_id, null);
    });

    console.log(`\n${passed} passed, ${failed} failed`);
    await f.pool.end();
    process.exit(failed ? 1 : 0);
})();
