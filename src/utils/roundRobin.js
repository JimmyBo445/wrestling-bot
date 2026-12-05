// 4.5: round-robin tournaments. Wrestlers are split into blocks (A, B…). Everyone in a block wrestles everyone else
// once: a win is 2 points, a draw 1, a loss 0. Ties are broken by head-to-head (the points between the tied
// wrestlers only), then wins, then name. When a block is finished, its winner goes into the knockout: block
// winners meet in a final (4 blocks: semi-finals, then the final).
// Block matches are stored as round 0 of tournament_matches (with their block number); the knockout is rounds 1+.
const { UserError } = require('./errors');

const RR_MIN_PER_BLOCK = 2;
const RR_MAX = 16;
const isRR = (t) => t?.format === 'round_robin';
const letter = (n) => String.fromCharCode(64 + Number(n || 1)); // 1 → A
const blocksOf = (t) => (Number(t?.blocks) === 4 ? 4 : 2);

/** Splits the entrants into blocks (staff picks first, the rest drawn at random) and creates every block match. */
async function start(client, tour) {
    const { rows: ents } = await client.query(
        `SELECT te.character_id, te.grp FROM tournament_entrants te JOIN characters c ON c.id = te.character_id WHERE te.tournament_id = $1 AND c.status = 'approved'`, [tour.id]);
    const B = blocksOf(tour);
    if (ents.length < B * RR_MIN_PER_BLOCK) throw new UserError(`A round robin with ${B} blocks needs at least ${B * RR_MIN_PER_BLOCK} wrestlers.`);
    const blocks = Array.from({ length: B }, () => []);
    const loose = [];
    for (const e of ents) (blocks[(e.grp || 0) - 1] || loose).push(String(e.character_id));
    for (let i = loose.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [loose[i], loose[j]] = [loose[j], loose[i]]; }
    for (const id of loose) blocks.reduce((s, b) => (b.length < s.length ? b : s), blocks[0]).push(id);
    const short = blocks.findIndex((b) => b.length < RR_MIN_PER_BLOCK);
    if (short >= 0) throw new UserError(`Block ${letter(short + 1)} needs at least ${RR_MIN_PER_BLOCK} wrestlers. Move someone into it with 🎯 Pick blocks.`);
    let slot = 0, n = 0;
    for (let b = 0; b < B; b++) {
        await client.query(`UPDATE tournament_entrants SET grp = $3 WHERE tournament_id = $1 AND character_id = ANY($2::bigint[])`, [tour.id, blocks[b], b + 1]);
        for (let i = 0; i < blocks[b].length; i++) {
            for (let j = i + 1; j < blocks[b].length; j++) {
                await client.query(`INSERT INTO tournament_matches (tournament_id, round, slot, a_id, b_id, block) VALUES ($1, 0, $2, $3, $4, $5)`, [tour.id, ++slot, blocks[b][i], blocks[b][j], b + 1]);
                n++;
            }
        }
    }
    // the knockout for the block winners: 2 blocks = a final, 4 blocks = semi-finals and a final
    const rounds = Math.log2(B);
    for (let r = 1; r <= rounds; r++) for (let s = 1; s <= B / 2 ** r; s++) await client.query(`INSERT INTO tournament_matches (tournament_id, round, slot) VALUES ($1, $2, $3)`, [tour.id, r, s]);
    await client.query(`UPDATE tournaments SET status = 'active' WHERE id = $1`, [tour.id]);
    return { tournament: tour, entrants: ents.length, roundRobin: true, blocks: B, blockSizes: blocks.map((b) => b.length), blockMatches: n, rounds };
}

/** The block tables: [{ block, letter, done, rows: [{ id, name, p, w, d, l, pts }] }], best first. */
async function standings(client, tournamentId) {
    const { rows: ents } = await client.query(
        `SELECT te.character_id AS id, te.grp, c.name FROM tournament_entrants te JOIN characters c ON c.id = te.character_id WHERE te.tournament_id = $1`, [tournamentId]);
    const { rows: ms } = await client.query(`SELECT * FROM tournament_matches WHERE tournament_id = $1 AND round = 0 ORDER BY slot`, [tournamentId]);
    const blockNums = [...new Set(ms.map((m) => m.block))].sort((a, b) => a - b);
    const out = [];
    for (const b of blockNums) {
        const games = ms.filter((m) => m.block === b);
        const ids = [...new Set(games.flatMap((m) => [String(m.a_id), String(m.b_id)]))];
        const table = new Map(ids.map((id) => [id, { id, name: ents.find((e) => String(e.id) === id)?.name || 'TBD', p: 0, w: 0, d: 0, l: 0, pts: 0 }]));
        const played = games.filter((m) => m.winner_id || m.is_draw);
        for (const m of played) {
            const A = table.get(String(m.a_id)), Bx = table.get(String(m.b_id));
            if (!A || !Bx) continue;
            A.p++; Bx.p++;
            if (m.is_draw) { A.d++; Bx.d++; A.pts += 1; Bx.pts += 1; } else {
                const [w, l] = String(m.winner_id) === A.id ? [A, Bx] : [Bx, A];
                w.w++; w.pts += 2; l.l++;
            }
        }
        // head-to-head among wrestlers level on points
        const h2h = (group) => {
            const set = new Set(group.map((r) => r.id));
            const pts = new Map(group.map((r) => [r.id, 0]));
            for (const m of played) {
                if (!set.has(String(m.a_id)) || !set.has(String(m.b_id))) continue;
                if (m.is_draw) { pts.set(String(m.a_id), pts.get(String(m.a_id)) + 1); pts.set(String(m.b_id), pts.get(String(m.b_id)) + 1); } else pts.set(String(m.winner_id), pts.get(String(m.winner_id)) + 2);
            }
            return pts;
        };
        const sorted = [...table.values()].sort((x, y) => y.pts - x.pts);
        const final = [];
        for (let i = 0; i < sorted.length;) {
            let j = i;
            while (j < sorted.length && sorted[j].pts === sorted[i].pts) j++;
            const group = sorted.slice(i, j);
            const hp = h2h(group);
            group.sort((x, y) => hp.get(y.id) - hp.get(x.id) || y.w - x.w || x.name.localeCompare(y.name));
            final.push(...group);
            i = j;
        }
        out.push({ block: b, letter: letter(b), done: played.length === games.length && games.length > 0, rows: final, left: games.length - played.length });
    }
    return out;
}

/** Where block b's winner goes in round 1 of the knockout. */
const knockoutSpot = (b) => ({ slot: Math.ceil(b / 2), col: b % 2 === 1 ? 'a_id' : 'b_id' });

/**
 * Records a block match (winnerId, or null for a draw). When that finishes the block, its winner goes into the
 * knockout. Runs inside a transaction.
 */
async function recordBlock(client, tm, winnerId, { matchId = null } = {}) {
    if (winnerId && ![String(tm.a_id), String(tm.b_id)].includes(String(winnerId))) throw new UserError('That wrestler isn\'t in that block match.');
    await client.query(`UPDATE tournament_matches SET winner_id = $2, is_draw = $3, match_id = COALESCE($4, match_id) WHERE id = $1`, [tm.id, winnerId || null, !winnerId, matchId]);
    const { rows: [tour] } = await client.query(`SELECT * FROM tournaments WHERE id = $1`, [tm.tournament_id]);
    const table = (await standings(client, tm.tournament_id)).find((s) => s.block === tm.block);
    const out = { finished: false, tournament: tour, roundRobin: true, block: letter(tm.block), draw: !winnerId, nextRound: null };
    if (!table?.done) return { ...out, left: table?.left ?? 0 };
    const top = table.rows[0];
    const spot = knockoutSpot(tm.block);
    await client.query(`UPDATE tournament_matches SET ${spot.col} = $3 WHERE tournament_id = $1 AND round = 1 AND slot = $2`, [tm.tournament_id, spot.slot, top.id]);
    return { ...out, blockDone: true, blockWinner: top.name, nextRound: 'the knockout' };
}

/** Undoing a block result: takes its winner back out of the knockout if the block was finished (knockout not played yet). */
async function revertBlock(client, tm) {
    const table = (await standings(client, tm.tournament_id)).find((s) => s.block === tm.block);
    if (table?.done) {
        const spot = knockoutSpot(tm.block);
        const { rows: [ko] } = await client.query(`SELECT * FROM tournament_matches WHERE tournament_id = $1 AND round = 1 AND slot = $2`, [tm.tournament_id, spot.slot]);
        if (ko?.winner_id) throw new UserError('The knockout match for that block has already been decided. Undo that first.');
        if (ko) await client.query(`UPDATE tournament_matches SET ${spot.col} = NULL WHERE id = $1`, [ko.id]);
    }
    await client.query(`UPDATE tournament_matches SET winner_id = NULL, is_draw = false, match_id = NULL WHERE id = $1`, [tm.id]);
}

/** The block tables as text for an embed (one field per block). */
function tableText(s) {
    const lines = s.rows.map((r, i) => `${i === 0 && s.done ? '👑' : `\`${i + 1}.\``} **${r.name}**: ${r.pts} pts _(${r.w}-${r.d}-${r.l})_`);
    return `${lines.join('\n')}\n${s.done ? '✅ Block finished' : `⏳ ${s.left} match${s.left === 1 ? '' : 'es'} left`}`;
}

module.exports = { isRR, letter, blocksOf, start, standings, recordBlock, revertBlock, tableText, RR_MAX, RR_MIN_PER_BLOCK };
