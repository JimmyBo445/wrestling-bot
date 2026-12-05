const { pool, withTransaction } = require('../db/pool');
const { UserError } = require('./errors');
const { MATCH_CONFIG, isTeamMatch, matchLabel, FINISHES } = require('./constants');
const { requireCharacter } = require('./characterUtils');
const { findTeamForCharacters } = require('./teamUtils');
const { requireTitle, getCurrentReign, applyTitleResult, undoMatchEffect, reignMatchesSubject } = require('./titleLogic');
const { setContender } = require('./contenderLogic');
const { getGuildSettings } = require('./ensureGuild');
const { logAudit } = require('./audit');
const { DIVISION_LABELS } = require('./discordHelpers');
const { linkMatchToCard } = require('./cardService');
const { advanceFromMatch, revertTournamentMatch } = require('./tournamentUtils');

/**
 * Cooldown (regular singles only: never title, contender, or tag matches).
 * Returns hours left (a whole number >= 1) or 0 if the matchup is allowed.
 */
async function singlesCooldownHoursLeft(guildId, charA, charB, settings, client = pool) {
    const hours = settings.singles_cooldown_hours;
    if (!hours || hours <= 0) return 0;
    const byCharacter = settings.cooldown_scope === 'character';
    const { rows } = await client.query(
        `SELECT m.created_at
         FROM matches m
         JOIN match_participants a ON a.match_id = m.id
         JOIN match_participants b ON b.match_id = m.id AND b.id <> a.id
         JOIN characters ca ON ca.id = a.character_id
         JOIN characters cb ON cb.id = b.character_id
         WHERE m.guild_id = $1 AND m.match_type = 'singles'
           AND NOT m.is_title_match AND NOT m.is_contender_match
           AND ${byCharacter ? 'ca.id = $2 AND cb.id = $3' : 'ca.owner_id = $2 AND cb.owner_id = $3'}
         ORDER BY m.created_at DESC LIMIT 1`,
        [guildId, byCharacter ? charA.id : charA.owner_id, byCharacter ? charB.id : charB.owner_id]
    );
    if (!rows.length) return 0;
    const elapsed = (Date.now() - new Date(rows[0].created_at).getTime()) / 36e5;
    return elapsed < hours ? Math.ceil(hours - elapsed) : 0;
}

/**
 * Validates and records a match. Everything is checked BEFORE anything is written,
 * and all writes happen in one transaction (a failure leaves no half-saved match).
 *
 * input: {
 *   guildId, matchType, slotCharacterIds: [..] (in config order),
 *   winnerIndex (single mode, 0-based) | winningTeam (team mode, 1|2),
 *   resultType, notes, titleValue, contenderTitleValue, actor, overrideCooldown
 * }
 */
async function logMatch(input) {
    const {
        guildId, matchType, slotCharacterIds, winnerIndex = null, winningTeam = null,
        resultType = 'decisive', notes = null,
        actor, overrideCooldown = false, stipulation = null, finish = null, score = null
    } = input;
    let { contenderTitleValue = null, titleValue = null } = input;
    let fromCard = false;
    const config = MATCH_CONFIG[matchType];
    if (!config) throw new UserError('Unknown match type.');
    // 3.20: a match planned on the card as a #1 contender match counts as one when it's logged (even with /match log)
    if (!titleValue && !contenderTitleValue && resultType === 'decisive') {
        const slot = await require('./cardService').findCardSlot(guildId, matchType, slotCharacterIds).catch(() => null);
        if (slot?.contender_title_id) { contenderTitleValue = String(slot.contender_title_id); fromCard = true; }
    }
    // 3.21: a Walkover (the other side didn't show) never moves a belt or a #1 contender spot
    let walkoverDropped = null;
    if (finish === 'walkover') {
        if (resultType !== 'decisive') throw new UserError('A Walkover needs a winner.');
        if (config.winnerMode === 'team') throw new UserError('A Walkover is for singles and multi-person matches, not tag matches.');
        walkoverDropped = titleValue ? 'title' : contenderTitleValue ? 'contender' : null;
        titleValue = null; contenderTitleValue = null; fromCard = false;
    }
    if (titleValue && contenderTitleValue) throw new UserError('A match can be a title match or a #1 contender match, not both.');
    if (notes && notes.length > 300) throw new UserError('Notes are limited to 300 characters.');
    const stip = stipulation ? String(stipulation).trim() : null;
    if (stip && stip.length > 40) throw new UserError('Keep the stipulation under 40 characters (for example "Ladder Match").');
    const scoreText = score ? String(score).trim() : null;
    if (scoreText && scoreText.length > 20) throw new UserError('Keep the score short (for example "3-2" for an Iron Man match).');
    if (finish && !FINISHES.some((f) => f.value === finish)) throw new UserError('Unknown finish type.');

    // ---- who is in it ----
    if (new Set(slotCharacterIds.map(String)).size !== slotCharacterIds.length) {
        throw new UserError('The same character can\'t be booked twice in one match.');
    }
    const characters = [];
    for (const v of slotCharacterIds) characters.push(await requireCharacter(guildId, v, { statuses: ['approved'], claimed: true }));
    // 3.15: 🟣 LuchaDerpy characters only wrestle each other (their records stay separate from Men's)
    const ld = characters.filter((c) => c.division === 'luchaderpy');
    if (ld.length && ld.length !== characters.length) {
        throw new UserError(`🟣 LuchaDerpy characters can only be in LuchaDerpy matches. ${characters.filter((c) => c.division !== 'luchaderpy').map((c) => `**${c.name}**`).join(', ')} ${characters.length - ld.length > 1 ? 'aren\'t' : 'isn\'t'} LuchaDerpy.`);
    }

    const teamMode = isTeamMatch(matchType);
    const sideTeams = {}; // 1/2 -> team row or null
    if (teamMode) {
        for (const side of [1, 2]) {
            const ids = characters.filter((_, i) => config.slots[i].team === side).map((c) => c.id);
            sideTeams[side] = await findTeamForCharacters(guildId, ids);
        }
        if (sideTeams[1] && sideTeams[2] && sideTeams[1].id === sideTeams[2].id) {
            throw new UserError('Both sides can\'t be the same team.');
        }
    }

    // ---- who won ----
    let winnerIdx = [];
    if (resultType === 'decisive') {
        if (config.winnerMode === 'single') {
            if (winnerIndex === null || winnerIndex < 0 || winnerIndex >= config.slots.length) {
                throw new UserError(`Winner must be a number from 1 to ${config.slots.length}.`);
            }
            winnerIdx = [winnerIndex];
        } else {
            if (![1, 2].includes(winningTeam)) throw new UserError('Winning team must be 1 or 2.');
            config.slots.forEach((s, i) => { if (s.team === winningTeam) winnerIdx.push(i); });
        }
    }
    const winnerSubject = (() => {
        if (!winnerIdx.length) return null;
        if (teamMode) return sideTeams[winningTeam] ? { type: 'team', id: String(sideTeams[winningTeam].id) } : null;
        return { type: 'character', id: String(characters[winnerIdx[0]].id) };
    })();
    const participantSubjects = teamMode
        ? [1, 2].filter((s) => sideTeams[s]).map((s) => ({ type: 'team', id: String(sideTeams[s].id) }))
        : characters.map((c) => ({ type: 'character', id: String(c.id) }));

    const settings = await getGuildSettings(guildId);
    const isRegularSingles = matchType === 'singles' && !titleValue && !contenderTitleValue;

    // ---- cooldown (regular singles only) ----
    let cooldownOverridden = false;
    if (isRegularSingles) {
        const left = await singlesCooldownHoursLeft(guildId, characters[0], characters[1], settings);
        if (left) {
            if (!overrideCooldown) {
                const who = settings.cooldown_scope === 'character' ? 'These two characters' : 'These two players';
                throw new UserError(`${who} already had a regular singles match recently. Wait about **${left}h** (cooldown is ${settings.singles_cooldown_hours}h), or set \`override_cooldown\` to true to book it anyway. The cooldown doesn't apply to title, #1 contender or tag matches.`);
            }
            cooldownOverridden = true;
        }
    }

    // ---- title / contender rules ----
    let title = null;
    let contenderTitle = null;
    if (titleValue) {
        title = await requireTitle(guildId, titleValue);
        await validateTitleMatch({ title, characters, config, matchType, teamMode, sideTeams, resultType });
    }
    if (contenderTitleValue) {
        contenderTitle = await requireTitle(guildId, contenderTitleValue);
        if (resultType !== 'decisive') throw new UserError('A #1 contender match needs a winner (not a draw or no contest).');
        try {
            validateContenderMatch({ contenderTitle, characters, teamMode, sideTeams, matchType });
        } catch (err) {
            if (!fromCard) throw err;
            contenderTitle = null; // planned on the card but no longer fits (e.g. not registered teams): log it as a normal match
        }
    }

    // ---- write it all ----
    let effect = null;
    const matchId = await withTransaction(async (client) => {
        const { rows } = await client.query(
            `INSERT INTO matches (guild_id, match_type, result_type, is_title_match, is_contender_match, title_id,
                                  contender_title_id, logged_by, notes, cooldown_overridden, stipulation, finish, score)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
            [guildId, matchType, resultType, Boolean(title), Boolean(contenderTitle), title?.id || null,
                contenderTitle?.id || null, actor, notes, cooldownOverridden, stip, finish, scoreText]
        );
        const mId = rows[0].id;

        for (let i = 0; i < config.slots.length; i++) {
            const side = config.slots[i].team;
            await client.query(
                `INSERT INTO match_participants (match_id, character_id, team_number, team_id, is_winner, owner_id, division)
                 VALUES ($1, $2, $3, $4, $5, $6, $7)`,
                [mId, characters[i].id, side, side && sideTeams[side] ? sideTeams[side].id : null, winnerIdx.includes(i) ? true : (finish === 'walkover' ? null : false), characters[i].owner_id, characters[i].division]
            );
        }

        if (title) {
            const usedRematches = await useRematchRights(client, { title, matchId: mId, characters, teamMode, sideTeams });
            if (resultType === 'decisive') {
                const memberIds = winnerIdx.map((i) => characters[i].id);
                effect = await applyTitleResult(client, {
                    guildId, title, matchId: mId, subject: winnerSubject, memberIds,
                    participants: participantSubjects, actor
                });
            } else {
                effect = { kind: 'title', title_id: String(title.id), type: 'none' };
            }
            if (usedRematches.length) effect.used_rematch_ids = usedRematches;
            if (effect.type === 'title_change' && settings.rematch_enabled) {
                const rid = await createRematchRight(client, { guildId, title, matchId: mId, dethroned: effect.dethroned, days: settings.rematch_days });
                if (rid) effect.rematch_id = rid;
            }
        } else if (contenderTitle) {
            const winnerChar = characters[winnerIdx[0]];
            const set = await setContender(client, {
                guildId, title: contenderTitle, subject: winnerSubject, subjectDivision: winnerChar.division,
                earnedVia: 'contender_match', awardedBy: actor, sourceMatchId: mId
            });
            effect = { kind: 'contender', title_id: String(contenderTitle.id), contender_id: set.id, revoked_ids: set.revokedIds };
        }
        if (effect) await client.query(`UPDATE matches SET title_effect = $1 WHERE id = $2`, [JSON.stringify(effect), mId]);
        return mId;
    });

    await logAudit(guildId, actor, 'match_logged', { matchId, matchType, resultType, title: title?.name, contender: contenderTitle?.name });

    let defenseNumber = null;
    if (effect?.type === 'defense' && effect.reign_id) {
        const { rows } = await pool.query(`SELECT defenses FROM title_reigns WHERE id = $1`, [effect.reign_id]);
        defenseNumber = rows[0]?.defenses || null;
    }
    const { injuryWarnings } = require('./injuryUtils');
    const injuryNotes = await injuryWarnings(characters);
    const card = await linkMatchToCard(guildId, matchId, matchType, characters.map((c) => c.id));
    const tournament = await advanceFromMatch(guildId, matchId, matchType, characters, winnerIdx, resultType);
    let finalStip = stip;
    if (!finalStip && card) {
        const { rows } = await pool.query(`SELECT stipulation FROM matches WHERE id = $1`, [matchId]);
        finalStip = rows[0]?.stipulation || null;
    }
    let rematch = null;
    if (effect?.rematch_id) {
        const { rows } = await pool.query(`SELECT holder_name, expires_on FROM rematch_rights WHERE id = $1`, [effect.rematch_id]);
        rematch = rows[0] ? { name: rows[0].holder_name, expires_on: rows[0].expires_on } : null;
    }

    const out = {
        matchId, matchType, label: config.label, config, characters, winnerIdx, resultType, notes,
        title, contenderTitle, sideTeams, winnerSubject, effect, cooldownOverridden, teamMode, card, defenseNumber, injuryNotes,
        stipulation: finalStip, finish, score: scoreText, rematch, tournament, walkoverDropped
    };
    require('./aiDrafts').afterMatch(guildId, out); // 3.22: title change / upset → AI draft for staff (only when AI is set up)
    require('./titlePosts').afterMatch(guildId, out); // 4.4: #ANDNEW / #ANDSTILL / #1 CONTENDER / bounty prompts
    await require('./momentum').onMatch(guildId, out); // 4.5: winners get momentum
    return out;
}

/** Marks any active rematch rights as used when their holder appears in a title match for that belt. */
async function useRematchRights(client, { title, matchId, characters, teamMode, sideTeams }) {
    const charIds = characters.map((c) => String(c.id));
    const teamIds = teamMode ? [1, 2].map((s) => sideTeams[s]?.id).filter(Boolean).map(String) : [];
    const { rows } = await client.query(
        `UPDATE rematch_rights SET status = 'used', used_match_id = $2
         WHERE title_id = $1 AND status = 'active'
           AND ((character_id IS NOT NULL AND character_id::text = ANY($3::text[]))
             OR (team_id IS NOT NULL AND team_id::text = ANY($4::text[])))
         RETURNING id`,
        [title.id, matchId, charIds, teamIds]);
    return rows.map((r) => String(r.id));
}

/** The champion who just lost is owed a rematch for a while. */
async function createRematchRight(client, { guildId, title, matchId, dethroned, days }) {
    if (!dethroned || (!dethroned.character_id && !dethroned.team_id)) return null;
    const { rows } = await client.query(
        `INSERT INTO rematch_rights (guild_id, title_id, character_id, team_id, holder_name, source_match_id, expires_on)
         VALUES ($1,$2,$3,$4,$5,$6, CURRENT_DATE + $7::int) RETURNING id`,
        [guildId, title.id, dethroned.team_id ? null : dethroned.character_id, dethroned.team_id, dethroned.name, matchId, days || 30]);
    return String(rows[0].id);
}

async function validateTitleMatch({ title, characters, matchType, teamMode, sideTeams, resultType }) {
    const wrong = characters.filter((c) => c.division !== title.division);
    if (wrong.length) {
        throw new UserError(`The **${title.name}** is a ${DIVISION_LABELS[title.division]} title, but ${wrong.map((c) => `**${c.name}**`).join(', ')} ${wrong.length > 1 ? 'are' : 'is'} in a different division.`);
    }
    if (title.is_tag_title) {
        if (!teamMode) throw new UserError(`The **${title.name}** is a tag title. Use a tag match type (2v2, 3v3, 6-man or 8-man).`);
        for (const side of [1, 2]) {
            if (!sideTeams[side]) {
                throw new UserError(`Team ${side} isn't a registered team (the exact same wrestlers must be on a team made with \`/team create\`). Tag titles belong to registered teams.`);
            }
            if (sideTeams[side].division !== title.division) {
                throw new UserError(`**${sideTeams[side].name}** is in a different division than the **${title.name}**.`);
            }
        }
    } else if (teamMode) {
        throw new UserError(`The **${title.name}** is a singles title, so it can't be defended in a ${matchLabel(matchType)} match. Use singles, triple threat, fatal 4-way or 5-way.`);
    }

    // The champion has to be in the match (unless the belt is vacant)
    const current = await getCurrentReign(title.id);
    if (current && !isVacantStub(current)) {
        const champIn = title.is_tag_title
            ? [1, 2].some((s) => reignMatchesSubject(current, { type: 'team', id: sideTeams[s]?.id }))
            : characters.some((c) => reignMatchesSubject(current, { type: 'character', id: c.id }));
        if (!champIn) {
            const holder = current.team_name || current.character_name || current.reign_char_name || 'the champion';
            throw new UserError(`**${holder}** holds the **${title.name}** but isn't in this match. Add them, or vacate the title first with \`/title manage\`.`);
        }
    }
    void resultType;
}
// A backfilled reign with only free-text name and no character/team link can't be matched to participants.
function isVacantStub(reign) {
    return !reign.character_id && !reign.team_id;
}

function validateContenderMatch({ contenderTitle, characters, teamMode, sideTeams }) {
    const wrong = characters.filter((c) => c.division !== contenderTitle.division);
    if (wrong.length) {
        throw new UserError(`The **${contenderTitle.name}** is a ${DIVISION_LABELS[contenderTitle.division]} title, but ${wrong.map((c) => `**${c.name}**`).join(', ')} ${wrong.length > 1 ? 'are' : 'is'} in a different division.`);
    }
    if (contenderTitle.is_tag_title) {
        if (!teamMode) throw new UserError('A #1 contender match for a tag title must be a tag match.');
        if (!sideTeams[1] || !sideTeams[2]) throw new UserError('Both sides must be registered teams for a tag #1 contender match.');
    } else if (teamMode) {
        throw new UserError('A #1 contender match for a singles title can\'t be a team match.');
    }
}

/**
 * Deletes a match and reverses any title/contender change it caused.
 * Returns a summary of what was undone.
 */
async function undoMatch(guildId, matchId, actor) {
    const summary = await withTransaction(async (client) => {
        const { rows } = await client.query(`SELECT * FROM matches WHERE id = $1 AND guild_id = $2 FOR UPDATE`, [matchId, guildId]);
        const match = rows[0];
        if (!match) throw new UserError(`I couldn't find match #${matchId} on this server.`);
        await undoMatchEffect(client, match);
        await revertTournamentMatch(client, matchId);
        const { rows: parts } = await client.query(
            `SELECT c.name, mp.is_winner FROM match_participants mp JOIN characters c ON c.id = mp.character_id WHERE mp.match_id = $1`, [matchId]);
        await client.query(`DELETE FROM matches WHERE id = $1`, [matchId]);
        return { match, parts };
    });
    await require('./momentum').onUndo(matchId); // 4.5: the momentum from it goes too
    await logAudit(guildId, actor, 'match_undone', {
        matchId, matchType: summary.match.match_type, participants: summary.parts.map((p) => p.name), effect: summary.match.title_effect?.type || null
    });
    return summary;
}

/**
 * Edits a match: notes always; winner/result only for plain matches
 * (title and #1 contender matches must be undone and re-logged so belts stay correct).
 */
async function editMatch(guildId, matchId, actor, { notes, winnerIndex = null, winningTeam = null, resultType = null, stipulation = null, finish = null, score = null }) {
    return withTransaction(async (client) => {
        const { rows } = await client.query(`SELECT * FROM matches WHERE id = $1 AND guild_id = $2 FOR UPDATE`, [matchId, guildId]);
        const match = rows[0];
        if (!match) throw new UserError(`I couldn't find match #${matchId} on this server.`);
        const changes = {};
        const wantsResultChange = winnerIndex !== null || winningTeam !== null || resultType !== null;

        if (wantsResultChange) {
            if (match.is_title_match || match.is_contender_match) {
                throw new UserError('Title and #1 contender matches affect belts, so the result can\'t be edited. Press 🛠 under the result to undo it, then log it again. (Notes can still be edited.)');
            }
            const config = MATCH_CONFIG[match.match_type];
            const newResult = resultType || match.result_type;
            const { rows: parts } = await client.query(`SELECT id, team_number FROM match_participants WHERE match_id = $1 ORDER BY id`, [matchId]);
            let winners = [];
            if (newResult === 'decisive') {
                if (config.winnerMode === 'single') {
                    if (winnerIndex === null) throw new UserError(`Say which wrestler won (1-${parts.length}).`);
                    if (winnerIndex < 0 || winnerIndex >= parts.length) throw new UserError(`Winner must be 1-${parts.length}.`);
                    winners = [parts[winnerIndex].id];
                } else {
                    if (![1, 2].includes(winningTeam)) throw new UserError('Say which team won (1 or 2).');
                    winners = parts.filter((p) => p.team_number === winningTeam).map((p) => p.id);
                }
            }
            await client.query(`UPDATE match_participants SET is_winner = (id = ANY($2::bigint[])) WHERE match_id = $1`, [matchId, winners]);
            await client.query(`UPDATE matches SET result_type = $2 WHERE id = $1`, [matchId, newResult]);
            changes.result = newResult;
            changes.winners = winners.length;
        }
        if (notes !== null && notes !== undefined) {
            if (notes.length > 300) throw new UserError('Notes are limited to 300 characters.');
            await client.query(`UPDATE matches SET notes = $2 WHERE id = $1`, [matchId, notes || null]);
            changes.notes = notes;
        }
        if (stipulation !== null && stipulation !== undefined) {
            const v = stipulation.trim() === '-' ? '' : stipulation.trim();
            if (v.length > 40) throw new UserError('Keep the stipulation under 40 characters.');
            await client.query(`UPDATE matches SET stipulation = $2 WHERE id = $1`, [matchId, v || null]);
            changes.stipulation = v;
        }
        if (finish) {
            if (!FINISHES.some((f) => f.value === finish)) throw new UserError('Unknown finish type.');
            await client.query(`UPDATE matches SET finish = $2 WHERE id = $1`, [matchId, finish]);
            changes.finish = finish;
        }
        if (score !== null && score !== undefined) {
            const v = score.trim() === '-' ? '' : score.trim();
            if (v.length > 20) throw new UserError('Keep the score short.');
            await client.query(`UPDATE matches SET score = $2 WHERE id = $1`, [matchId, v || null]);
            changes.score = v;
        }
        if (!Object.keys(changes).length) throw new UserError('Nothing to change. Provide notes, stipulation, finish, score, a new winner, or a new result type.');
        // 3.21: a Walkover leaves the no-show(s) with no loss (is_winner NULL); any other finish is a normal loss
        const { rows: now } = await client.query(`SELECT result_type, finish FROM matches WHERE id = $1`, [matchId]);
        const walkover = now[0].result_type === 'decisive' && now[0].finish === 'walkover';
        if (walkover) {
            if (match.is_title_match || match.is_contender_match) throw new UserError('A title or #1 contender match can\'t be a Walkover (belts don\'t change on a no-show). Undo it with 🛠 and log it again without the title.');
            if (MATCH_CONFIG[match.match_type]?.winnerMode === 'team') throw new UserError('A Walkover is for singles and multi-person matches, not tag matches.');
        }
        await client.query(`UPDATE match_participants SET is_winner = CASE WHEN is_winner IS TRUE THEN true WHEN $2 THEN NULL ELSE false END WHERE match_id = $1`, [matchId, walkover]);
        await client.query(`UPDATE matches SET edited_at = now() WHERE id = $1`, [matchId]);
        await logAudit(guildId, actor, 'match_edited', { matchId, ...changes }, client);
        return { match, changes };
    });
}

module.exports = { logMatch, undoMatch, editMatch, singlesCooldownHoursLeft };
