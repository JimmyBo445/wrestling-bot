const { EmbedBuilder, ActionRowBuilder } = require('discord.js');
const { pool, withTransaction } = require('../db/pool');
const { buildLeaderboardEmbed, buildRankingsEmbed } = require('../utils/leaderboardQueries');
const { leaderboardComponents } = require('../modules/leaderboard');
const { rankingsComponents } = require('../modules/rankings');
const { setContender } = require('../utils/contenderLogic');
const { requireTitle } = require('../utils/titleLogic');
const { isAdmin, respond, EPHEMERAL, NO_MENTIONS } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { logAudit } = require('../utils/audit');
const { ensureUser } = require('../utils/ensureGuild');
const { canAddCharacter } = require('../utils/characterUtils');
const { PERIODS } = require('../utils/statsQueries');

function resolvedEmbed(interaction, approve, line) {
    const original = interaction.message?.embeds?.[0];
    const base = original ? EmbedBuilder.from(original) : new EmbedBuilder();
    return base.setColor(approve ? 0x2ECC71 : 0xE74C3C).addFields({ name: 'Result', value: line });
}

/** Atomically takes a pending request so two admins can't both resolve it. Returns the row or null. */
async function claimRequest(client, id, guildId, status, actor) {
    const { rows } = await client.query(
        `UPDATE pending_requests SET status = $1, resolved_by = $2, resolved_at = now()
         WHERE id = $3 AND guild_id = $4 AND status = 'pending' RETURNING *`,
        [status, actor, id, guildId]
    );
    return rows[0] || null;
}

const PLAYER_ASKED = ['character_submission', 'character_claim', 'character_switch', 'match_request', 'contender_challenge'];
const ASKED_WHAT = { character_submission: 'new wrestler', character_claim: 'request for a wrestler', character_switch: 'switch', match_request: 'match request', contender_challenge: 'title challenge' };

async function handlePending(interaction) {
    const [, action, idStr] = interaction.customId.split('_');
    const id = parseInt(idStr, 10);
    // 4.3: ❌ Reject on something a player asked for → a short form for the reason (optional), sent to them by DM
    if (action === 'deny' && !interaction.isModalSubmit?.()) {
        const { rows } = await pool.query(`SELECT request_type, status FROM pending_requests WHERE id = $1 AND guild_id = $2`, [id, interaction.guildId]);
        if (rows[0]?.status === 'pending' && PLAYER_ASKED.includes(rows[0].request_type)) {
            const { ModalBuilder, TextInputBuilder, TextInputStyle } = require('discord.js'); // eslint-disable-line
            const t = new TextInputBuilder().setCustomId('reason').setLabel('Why? (optional, sent to the player)').setStyle(TextInputStyle.Paragraph).setRequired(false).setMaxLength(300);
            return interaction.showModal(new ModalBuilder().setCustomId(`pending_denyr_${id}`).setTitle('Reject this request').addComponents(new ActionRowBuilder().addComponents(t)));
        }
    }
    let reason = null;
    if (action === 'denyr') { try { reason = String(interaction.fields.getTextInputValue('reason') || '').trim() || null; } catch (_) { reason = null; } }
    const approve = action === 'approve';
    let line = '';
    // 3.18.4: answer Discord right away. Approving can take longer than Discord's 3-second limit
    // (DMs, sign-up updates), which showed up as "Unknown interaction". The card is edited at the end.
    await interaction.deferUpdate();

    const request = await withTransaction(async (client) => {
        const r = await claimRequest(client, id, interaction.guildId, approve ? 'approved' : 'denied', interaction.user.id);
        if (!r) return null;

        if (r.request_type === 'character_claim' && approve) {
            // a player takes over a wrestler that has no player (3.4)
            const { rows: cRows } = await client.query(
                `SELECT c.id, c.name, c.status, c.division, c.base_character_id, u.is_placeholder FROM characters c JOIN users u ON u.id = c.owner_id WHERE c.id = $1 FOR UPDATE OF c`, [r.character_id]);
            const ch = cRows[0];
            if (!ch || ch.status !== 'approved' || !ch.is_placeholder) throw new UserError('That wrestler already has a player now (or was retired), so this can\'t be approved. Deny it instead.');
            const newOwner = await ensureUser(interaction.guildId, r.requested_by, client);
            const L = require('../utils/lucha');
            if (L.isLucha(ch)) await L.requireLuchaRoom(interaction.guildId, newOwner, r.requested_by, client); // 3.15: the 🟣 slot is extra
            else if (!(await canAddCharacter(interaction.guildId, newOwner, client))) throw new UserError(`<@${r.requested_by}> already has the most wrestlers allowed. Retire one of theirs first, or deny this.`);
            await L.checkSuperstar(ch, r.requested_by, client); // one superstar = one player
            await client.query(`UPDATE characters SET owner_id = $1 WHERE id = $2`, [newOwner, ch.id]);
            line = `${L.isLucha(ch) ? '🟣 ' : ''}${ch.name} moved to <@${r.requested_by}>`;
        } else if (r.request_type === 'character_switch' && approve) {
            // 3.13: give up one character for an open one in the same division
            line = await require('../utils/characterSwitch').applyInTransaction(client, interaction.guildId, r);
        } else if (r.request_type === 'character_submission') {
            await client.query(
                `UPDATE characters SET status = $1, approved_by = $2, approved_at = now() WHERE id = $3`,
                [approve ? 'approved' : 'denied', interaction.user.id, r.character_id]);
        } else if (r.request_type === 'contender_challenge' && approve) {
            const { rows: tRows } = await client.query(`SELECT * FROM titles WHERE id = $1`, [r.title_id]);
            const title = tRows[0];
            const subject = r.team_id ? { type: 'team', id: String(r.team_id) } : { type: 'character', id: String(r.challenger_character_id) };
            const { rows: sRows } = await client.query(
                `SELECT division, name, status FROM ${subject.type === 'team' ? 'teams' : 'characters'} WHERE id = $1`, [subject.id]);
            if (!sRows[0] || !['approved', 'active'].includes(sRows[0].status)) throw new UserError('That wrestler/team is no longer active, so the challenge can\'t be approved. Deny it instead.');
            await setContender(client, { guildId: interaction.guildId, title, subject, subjectDivision: sRows[0].division, earnedVia: 'challenge_approved', awardedBy: interaction.user.id });
            line = `${sRows[0].name} is now #1 contender`;
        }
        return r;
    });

    if (!request) {
        const { rows } = await pool.query(`SELECT status FROM pending_requests WHERE id = $1 AND guild_id = $2`, [id, interaction.guildId]);
        if (interaction.message?.components?.length && rows[0]) await interaction.editReply({ components: [] }).catch(() => {});
        return interaction.followUp({ content: rows[0] ? `That request was already ${rows[0].status}.` : 'That request no longer exists.', flags: EPHEMERAL });
    }

    await logAudit(interaction.guildId, interaction.user.id, `request_${approve ? 'approved' : 'denied'}`, { id, type: request.request_type });
    if (request.request_type === 'character_switch') await require('../utils/characterSwitch').afterDecision(interaction, request, approve);
    if (approve && ['character_submission', 'character_claim'].includes(request.request_type)) {
        const extra = await require('../utils/signupHelp').afterApproval(interaction, request);
        if (extra) line = [line, extra].filter(Boolean).join(' · ');
    } else if (!approve && request.request_type === 'character_claim') {
        try { const u = await interaction.client.users.fetch(request.requested_by); await u.send('Your request to claim a wrestler was denied by staff.'); } catch (_) { /* DMs closed */ }
    }
    // 4.3: tell the player by DM when it's rejected (with the reason), and when a match request / challenge is approved
    if (!approve && PLAYER_ASKED.includes(request.request_type) && request.request_type !== 'character_claim' && request.request_type !== 'character_switch') {
        try { const u = await interaction.client.users.fetch(request.requested_by); await u.send(`❌ Staff rejected your ${ASKED_WHAT[request.request_type]}${request.request_type === 'character_submission' && request.character_id ? ` (**${(await pool.query('SELECT name FROM characters WHERE id = $1', [request.character_id])).rows[0]?.name || '?'}**)` : ''}.${reason ? `\n**Why:** ${reason}` : ''}`); } catch (_) { /* DMs closed */ }
    } else if (!approve && reason && ['character_claim', 'character_switch'].includes(request.request_type)) {
        try { const u = await interaction.client.users.fetch(request.requested_by); await u.send(`**Why it was rejected:** ${reason}`); } catch (_) { /* DMs closed */ }
    }
    const who = approve ? `✅ Approved by <@${interaction.user.id}>` : `❌ Rejected by <@${interaction.user.id}>${reason ? `: ${reason}` : ''}`;
    const result = [who, line].filter(Boolean).join(' · ');
    await interaction.editReply({ embeds: [resolvedEmbed(interaction, approve, result)], components: [], allowedMentions: NO_MENTIONS });

    // let the requester know about decisions that otherwise they'd never see
    if (approve && ['match_request', 'contender_challenge'].includes(request.request_type)) {
        try {
            const u = await interaction.client.users.fetch(request.requested_by);
            await u.send(`✅ Staff approved your ${ASKED_WHAT[request.request_type]}.${request.request_type === 'match_request' ? ' It can now go on a card.' : ''}`);
        } catch (_) { /* DMs closed */ }
    }
}

async function handleStreak(interaction) {
    const parts = interaction.customId.split('_'); // streak_pick_12 | streak_dismiss_12
    const action = parts[1];
    const id = parseInt(parts[2], 10);

    if (action === 'dismiss') {
        const done = await withTransaction((c) => claimRequest(c, id, interaction.guildId, 'dismissed', interaction.user.id));
        if (!done) return respond(interaction, { content: 'That prompt was already handled.', flags: EPHEMERAL });
        return interaction.update({ embeds: [resolvedEmbed(interaction, false, `Dismissed by <@${interaction.user.id}>`).setColor(0x95A5A6)], components: [], allowedMentions: NO_MENTIONS });
    }

    const titleId = interaction.values[0];
    let title; let name;
    const req = await withTransaction(async (client) => {
        const r = await claimRequest(client, id, interaction.guildId, 'approved', interaction.user.id);
        if (!r) return null;
        title = await requireTitle(interaction.guildId, titleId, client);
        const subject = r.team_id ? { type: 'team', id: String(r.team_id) } : { type: 'character', id: String(r.character_id) };
        const { rows } = await client.query(`SELECT division, name FROM ${subject.type === 'team' ? 'teams' : 'characters'} WHERE id = $1`, [subject.id]);
        name = rows[0].name;
        await setContender(client, { guildId: interaction.guildId, title, subject, subjectDivision: rows[0].division, earnedVia: 'win_streak', awardedBy: interaction.user.id });
        return r;
    });
    if (!req) return respond(interaction, { content: 'That prompt was already handled.', flags: EPHEMERAL });
    await logAudit(interaction.guildId, interaction.user.id, 'streak_contender_set', { name, title: title.name });
    return interaction.update({
        embeds: [resolvedEmbed(interaction, true, `🎯 ${name} is now #1 contender for the ${title.name} (picked by <@${interaction.user.id}>)`)],
        components: [], allowedMentions: NO_MENTIONS
    });
}

async function handleButtonInteraction(interaction) {
    const id = interaction.customId || '';

    // ---- contracts: the wrestler's owner answers an offer; admins answer a request ----
    if (interaction.isButton() && id.startsWith('contract:')) {
        const [, action, contractId] = id.split(':');
        const cu = require('../utils/contractUtils');
        const { cardFor } = require('../commands/contract');
        const k = await cu.getContract(contractId, interaction.guildId);
        if (!k) return respond(interaction, { content: 'That contract no longer exists.', flags: EPHEMERAL });
        const ownerAction = ['accept', 'decline'].includes(action);
        const allowed = ownerAction ? (interaction.user.id === k.owner_discord_id || isAdmin(interaction)) : isAdmin(interaction);
        if (!allowed) return respond(interaction, { content: ownerAction ? `Only ${k.char_name}'s owner (or an admin) can answer this offer.` : 'Only admins and staff can answer a contract request.', flags: EPHEMERAL });
        if (!['offered', 'requested'].includes(k.status)) return respond(interaction, { content: 'That one was already answered.', flags: EPHEMERAL });
        await interaction.deferUpdate();
        try {
            if (action === 'accept' || action === 'approve') {
                const signed = await cu.activate(contractId, interaction.guildId);
                const full = await cu.getContract(signed.id, interaction.guildId);
                return await interaction.editReply({
                    content: `✍️ **${k.char_name}** signed a ${k.months}-month deal worth ${cu.money(k.salary)}/month!`,
                    embeds: [], components: [], files: [await cardFor(interaction.guild, full)], allowedMentions: NO_MENTIONS
                });
            }
            await cu.closePending(contractId, interaction.guildId, action === 'decline' ? 'declined' : 'rejected');
            return await interaction.editReply({ content: action === 'decline' ? `❌ ${k.char_name}'s owner declined the offer.` : `❌ The request for ${k.char_name} was rejected.`, embeds: [], components: [], allowedMentions: NO_MENTIONS });
        } catch (err) {
            const known = err instanceof UserError;
            if (!known) console.error('Contract button failed:', err);
            return interaction.followUp({ content: known ? `⚠️ ${err.message}` : '⚠️ Something went wrong on my side. Please try again.', flags: EPHEMERAL }).catch(() => {});
        }
    }

    // ---- title panel buttons and dropdowns (viewers: history/defenses/lineage; admins: the rest) ----
    if (id.startsWith('ui:')) return require('../modules/menus').handle(interaction);
    if (id.startsWith('chmp:')) return require('../modules/titlePanel').handleComponent(interaction);

    // ---- show card buttons and dropdowns (admins only) ----
    if (id.startsWith('cardui:')) {
        if (!isAdmin(interaction)) return respond(interaction, { content: 'Only admins and staff can edit the card.', flags: EPHEMERAL });
        const [, act, a, b, c, d] = id.split(':');
        const cardUi = require('../utils/cardUi');
        const svc = require('../utils/cardService');
        const cardPost = require('../utils/cardPost');
        try {
            if (act === 'pv' || act === 'po') {
                const preview = act === 'pv';
                // 3.15: the LuchaDerpy card goes to its own channel when one is set
                if (!preview && a === 'luchaderpy') {
                    const { rows: g } = await pool.query(`SELECT luchaderpy_card_channel_id FROM guilds WHERE guild_id = $1`, [interaction.guildId]);
                    const chId = g[0]?.luchaderpy_card_channel_id;
                    if (chId && chId !== interaction.channelId) {
                        await interaction.deferReply({ flags: EPHEMERAL });
                        const messages = await cardPost.buildCardMessages(interaction.guild, interaction.guildId, a, { ping: true });
                        const ch = await interaction.client.channels.fetch(chId).catch(() => null);
                        if (!ch?.send) return await interaction.editReply({ content: `⚠️ I couldn't post in <#${chId}>. Check I can see it and send messages there (📺 Channels → 🟣 LuchaDerpy show card).` });
                        await cardPost.sendToChannel(ch, messages);
                        require('../utils/aiDrafts').cardPosted(interaction.guildId, a); // 3.22
                        return await interaction.editReply({ content: `📣 Posted the LuchaDerpy card in <#${chId}>.` });
                    }
                }
                await interaction.deferReply(preview ? { flags: EPHEMERAL } : {});
                const messages = await cardPost.buildCardMessages(interaction.guild, interaction.guildId, a, { ping: !preview, reportButton: !preview });
                if (!preview) require('../utils/aiDrafts').cardPosted(interaction.guildId, a); // 3.22
                return await cardPost.replyWith(interaction, messages, { ephemeral: preview });
            }
            await interaction.deferUpdate();
            const guildId = interaction.guildId;
            const show = (payload) => interaction.editReply(payload);
            if (act === 'bk') return await show(await cardUi.viewMessage(guildId, a));
            if (act === 'pg') return await show(await cardUi.viewMessage(guildId, a, { page: Number(b) }));
            if (act === 'pick') { const [did, pos] = interaction.values[0].split(':'); return await show(await cardUi.matchPanel(guildId, did, Number(pos))); }
            const draftId = a, pos = Number(b);
            if (act === 'mp') return await show(await cardUi.matchPanel(guildId, draftId, pos));
            const draft = await cardUi.getDraftById(guildId, draftId);
            if (act === 'mu' || act === 'md') {
                const to = act === 'mu' ? pos - 1 : pos + 1;
                await svc.moveMatchOnCard(guildId, draft.brand, draft.division, pos, to);
                return await show(await cardUi.matchPanel(guildId, draftId, to, { notice: '✅ Moved.' }));
            }
            if (act === 'rm') return await show(cardUi.removeConfirm(draftId, pos, draft.brand));
            if (act === 'rmy') {
                await svc.removeMatchFromCard(guildId, draft.brand, draft.division, pos);
                return await show(await cardUi.viewMessage(guildId, draft.brand, { notice: `🗑 Removed ${svc.divisionLabel(draft.division)} match ${pos}.` }));
            }
            if (act === 'rc') return await show(await cardUi.recordPanel(guildId, draftId, pos));
            if (act === 'rw') {
                const code = c;
                const slot = (await svc.getDraftMatches(draftId))[pos - 1];
                if (!slot) throw new UserError('That match is gone. Run `/card view` again.');
                if (slot.match_id) return await show(await cardUi.matchPanel(guildId, draftId, pos, { notice: 'That match is already recorded.' }));
                const { MATCH_CONFIG } = require('../utils/constants');
                const cfg = MATCH_CONFIG[slot.match_type];
                const decisive = !['d', 'n'].includes(code);
                if (decisive && !d) return await show(await cardUi.finishPanel(guildId, draftId, pos, code)); // 3.21: how did they win?
                const finish = decisive && d && d !== 'skip' ? d : null;
                const result = await require('../utils/matchService').logMatch({
                    guildId, matchType: slot.match_type, slotCharacterIds: slot.character_ids.map(String),
                    winnerIndex: decisive && cfg.winnerMode === 'single' ? Number(code) - 1 : null,
                    winningTeam: decisive && cfg.winnerMode === 'team' ? Number(code) : null,
                    resultType: decisive ? 'decisive' : code === 'd' ? 'draw' : 'no_contest',
                    titleValue: slot.title_id ? String(slot.title_id) : null, stipulation: slot.stipulation, finish,
                    overrideCooldown: true, actor: interaction.user.id
                });
                const { presentMatch, postToResultsChannel } = require('../utils/matchPresenter');
                const { payload } = await presentMatch(interaction, result);
                const channel = await postToResultsChannel(interaction, payload);
                await require('../utils/showRecap').maybeAutoRecap(interaction, result);
                const wo = result.walkoverDropped ? ` It was a Walkover, so no belt or #1 contender spot changed.` : '';
                return await show(await cardUi.viewMessage(guildId, draft.brand, { notice: `✅ Recorded ${svc.divisionLabel(draft.division)} match ${pos} (#${result.matchId}).${wo} The result picture was posted in <#${channel.id}>. Undo it with the buttons under the result.` }));
            }
            if (act === 'ed') return await show(await cardUi.editPanel(guildId, draftId, pos));
            if (act === 'sl') return await show(await cardUi.editPanel(guildId, draftId, pos, { slot: Number(interaction.values[0]) }));
            if (act === 'wp') return await show(await cardUi.editPanel(guildId, draftId, pos, { slot: Number(c), page: Number(d) }));
            if (act === 'wr') {
                const slotIdx = Number(c);
                const slotRow = (await svc.getDraftMatches(draftId))[pos - 1];
                const out = slotRow?.character_ids[slotIdx];
                const res = await svc.editMatchOnCard(guildId, draft.brand, draft.division, pos, { swapOut: out, swapIn: interaction.values[0] });
                return await show(await cardUi.editPanel(guildId, draftId, pos, { notice: `✅ Swapped.${res.warnings.length ? `\n⚠️ ${res.warnings.join('\n⚠️ ')}` : ''}` }));
            }
            if (act === 'tt' || act === 'st') {
                const v = interaction.values[0];
                const edits = act === 'tt' ? { titleId: v === 'none' ? null : v } : { stipulation: v === 'none' ? null : v };
                const res = await svc.editMatchOnCard(guildId, draft.brand, draft.division, pos, edits);
                return await show(await cardUi.editPanel(guildId, draftId, pos, { notice: `✅ Updated.${res.warnings.length ? `\n⚠️ ${res.warnings.join('\n⚠️ ')}` : ''}` }));
            }
        } catch (err) {
            const known = err instanceof UserError;
            if (!known) console.error('Card button failed:', err);
            const msg = { content: known ? `⚠️ ${err.message}` : '⚠️ Something went wrong on my side. Please try again.', flags: EPHEMERAL };
            return (interaction.deferred || interaction.replied ? interaction.followUp(msg) : respond(interaction, msg)).catch(() => {});
        }
        return;
    }

    // ---- /character unclaim confirmation (admins only) ----
    if (interaction.isButton() && id.startsWith('charunclaim:')) {
        const [, charId, answer] = id.split(':');
        if (!isAdmin(interaction)) return respond(interaction, { content: 'Only admins and staff can answer this.', flags: EPHEMERAL });
        await interaction.deferUpdate();
        if (answer === 'no') return interaction.editReply({ content: 'Cancelled. Nothing changed.', embeds: [], components: [] });
        try {
            const { requireCharacter } = require('../utils/characterUtils');
            const unclaim = require('../utils/unclaim');
            const character = await requireCharacter(interaction.guildId, charId);
            await unclaim.unclaimCharacter(interaction.client, interaction.guildId, character, interaction.user.id, interaction.client.user.id);
            return await interaction.editReply({
                content: `**${character.name}** was taken off <@${character.owner_discord_id}> and is now **unclaimed**. They keep their name, picture and history. Give them to a player any time with 🛠 Staff on the wrestler (\`/whois\`).`,
                embeds: [], components: [], allowedMentions: NO_MENTIONS
            });
        } catch (err) {
            const known = err instanceof UserError;
            if (!known) console.error('Unclaim button failed:', err);
            return interaction.followUp({ content: known ? `⚠️ ${err.message}` : '⚠️ Something went wrong on my side. Please try again.', flags: EPHEMERAL }).catch(() => {});
        }
    }

    // ---- /character swap-division confirmation (admins only) ----
    if (interaction.isButton() && id.startsWith('divswap:')) {
        const [, charId, to, answer] = id.split(':');
        if (!isAdmin(interaction)) return respond(interaction, { content: 'Only admins and staff can answer this.', flags: EPHEMERAL });
        await interaction.deferUpdate();
        if (answer === 'no') return interaction.editReply({ content: 'Cancelled. Nothing changed.', embeds: [], components: [] });
        try {
            const { requireCharacter } = require('../utils/characterUtils');
            const { DIVISION_LABELS } = require('../utils/discordHelpers');
            const character = await requireCharacter(interaction.guildId, charId);
            await require('../utils/divisionSwap').swapDivision(interaction.client, interaction.guildId, character, to, interaction.user.id);
            return await interaction.editReply({ content: `**${character.name}** moved to **${DIVISION_LABELS[to]}**. Their record and history came with them.`, embeds: [], components: [], allowedMentions: NO_MENTIONS });
        } catch (err) {
            const known = err instanceof UserError;
            if (!known) console.error('Division swap button failed:', err);
            return interaction.followUp({ content: known ? `⚠️ ${err.message}` : '⚠️ Something went wrong on my side. Please try again.', flags: EPHEMERAL }).catch(() => {});
        }
    }

    // ---- show signups: anyone can use ----
    if (id.startsWith('signup:')) {
        const parts = id.split(':');
        const [, action, signupId] = parts;
        const su = require('../utils/signupUtils');
        const signup = await su.getSignup(signupId, interaction.guildId);
        if (!signup) return respond(interaction, { content: 'That signup no longer exists.', flags: EPHEMERAL });
        // 3.5: staff buttons on the post. They run the same code as /booking signup-close and signup-done.
        if (action === 'close' || action === 'done') {
            if (!isAdmin(interaction)) return respond(interaction, { content: 'Only admins and staff can close or finish a signup.', flags: EPHEMERAL });
            const { privately } = require('../utils/panelKit');
            return require('../modules/signup').execute(privately(interaction, action, { signup: String(signup.id) }));
        }
        if (signup.status !== 'open') return respond(interaction, { content: '🔒 That signup is closed.', flags: EPHEMERAL });
        // 3.4: "don't see your wrestler?" (request a new one / claim one with no player)
        const help = require('../utils/signupHelp');
        if (help.ACTIONS.includes(action)) return help.handle(interaction, action, signup, parts);
        if (interaction.isButton() && action === 'join') {
            return respond(interaction, { ...(await su.buildPicker(signup, interaction.guildId, interaction.user.id)), flags: EPHEMERAL });
        }
        if (interaction.isButton() && action === 'leave') {
            await su.setEntries(signup, interaction.guildId, interaction.user.id, []);
            await su.refreshSignupPost(interaction.client, signup);
            return respond(interaction, { content: `You're withdrawn from **${signup.title}**.`, flags: EPHEMERAL });
        }
        if (interaction.isStringSelectMenu() && action === 'pick') {
            const chosen = await su.setEntries(signup, interaction.guildId, interaction.user.id, interaction.values);
            await su.refreshSignupPost(interaction.client, signup);
            const msg = chosen.length
                ? `✅ You're signed up for **${signup.title}**: ${chosen.map((c) => `**${c.name}**`).join(', ')}. Press the button again to change it.`
                : `You're withdrawn from **${signup.title}**.`;
            return interaction.update({ content: msg, components: [] });
        }
        return;
    }

    // ---- Match of the Night voting: anyone can vote ----
    if (interaction.isButton() && id.startsWith('motn:')) {
        const [, pollId, matchId] = id.split(':');
        const motn = require('../utils/motn');
        const poll = await motn.castVote(pollId, interaction.guildId, interaction.user.id, matchId);
        const names = await motn.matchNames([matchId]);
        const idx = poll.match_ids.map(String).indexOf(String(matchId)) + 1;
        const total = (await pool.query(`SELECT COUNT(*)::int AS n FROM motn_votes WHERE poll_id = $1`, [poll.id])).rows[0].n;
        const msg = await motn.buildPollMessage(poll);
        await interaction.update({ embeds: msg.embeds, components: msg.components }).catch(() => {});
        return interaction.followUp({ content: `✅ Your vote: **${idx}. ${motn.shortNames(names.get(String(matchId)))}**. (${total} vote${total === 1 ? '' : 's'} so far)`, flags: EPHEMERAL });
    }

    // ---- profile "Story" page: private to whoever clicked ----
    if (interaction.isButton() && id.startsWith('prof:story:')) {
        const { rows } = await pool.query(`SELECT * FROM characters WHERE id = $1 AND guild_id = $2`, [id.split(':')[2], interaction.guildId]);
        const c = rows[0];
        if (!c) return respond(interaction, { content: 'That character no longer exists.', flags: EPHEMERAL });
        const embed = new EmbedBuilder().setTitle(`${c.name} — Story`).setColor(0xE8BF4A);
        if (c.catchphrase) embed.addFields({ name: 'Catchphrase', value: `“${c.catchphrase}”` });
        if (c.finisher) embed.addFields({ name: 'Finisher', value: c.finisher, inline: true });
        if (c.signatures) embed.addFields({ name: 'Signature moves', value: c.signatures.split(',').map((x) => x.trim()).filter(Boolean).map((x) => `• ${x}`).join('\n').slice(0, 1000), inline: true });
        embed.setDescription((c.lore || '_No story written yet. Owners can add one with ✏️ Edit / 📖 Story in `/fnlw` → 🙋 My Wrestlers._').slice(0, 4000));
        return respond(interaction, { embeds: [embed], flags: EPHEMERAL });
    }

    // ---- roster pager: only the person who opened it can flip through ----
    if (interaction.isButton() && id.startsWith('roster:')) {
        const [, division, index, retired, ownerId, side] = id.split(':');
        if (interaction.user.id !== ownerId) {
            return respond(interaction, { content: 'This roster belongs to someone else. Use `/directory` to open your own.', flags: EPHEMERAL });
        }
        await interaction.deferUpdate();
        try {
            const { buildRosterPage } = require('../modules/roster');
            const page = await buildRosterPage(interaction.guild, { division, index: parseInt(index, 10), includeRetired: retired === '1', current: retired === 'c', userId: ownerId, side: side || 'f' });
            return await interaction.editReply(page);
        } catch (err) {
            // never delete the roster message on a failure: tell the user privately instead
            const known = err instanceof UserError;
            if (!known) console.error('Roster page failed:', err);
            return interaction.followUp({ content: known ? `⚠️ ${err.message}` : '⚠️ Something went wrong on my side. Please try again.', flags: EPHEMERAL }).catch(() => {});
        }
    }

    // ---- 4.8.1: roster jump menu / find a wrestler (only the person who opened it) ----
    if (id.startsWith('rosterj:') || id.startsWith('rosterf:') || id.startsWith('rosterm:')) {
        const [kind, division, retired, ownerId] = id.split(':');
        if (interaction.user.id !== ownerId) {
            return respond(interaction, { content: 'This roster belongs to someone else. Use `/directory` to open your own.', flags: EPHEMERAL });
        }
        const R = require('../modules/roster');
        if (kind === 'rosterf') {
            const { ModalBuilder, TextInputBuilder, TextInputStyle, ActionRowBuilder } = require('discord.js');
            return interaction.showModal(new ModalBuilder().setCustomId(`rosterm:${division}:${retired}:${ownerId}`).setTitle('Find a wrestler')
                .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId('name').setLabel('Name (part of it is fine)').setStyle(TextInputStyle.Short).setRequired(true).setMaxLength(60))));
        }
        let index = 0;
        if (kind === 'rosterj') index = parseInt(interaction.values?.[0], 10) || 0;
        else {
            const q = String(interaction.fields.getTextInputValue('name') || '').trim();
            const list = await R.rosterRows(interaction.guildId, division, retired);
            const { scoreName } = require('../modules/ask');
            const best = list.map((r, i) => ({ i, s: scoreName(q, r.name) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s)[0];
            if (!best) return respond(interaction, { content: `No wrestler matching **${q.slice(0, 60)}** in this roster.`, flags: EPHEMERAL });
            index = best.i;
        }
        await interaction.deferUpdate();
        try {
            return await interaction.editReply(await R.buildRosterPage(interaction.guild, { division, index, includeRetired: retired === '1', current: retired === 'c', userId: ownerId }));
        } catch (err) {
            const known = err instanceof UserError;
            if (!known) console.error('Roster jump failed:', err);
            return interaction.followUp({ content: known ? `⚠️ ${err.message}` : '⚠️ Something went wrong on my side. Please try again.', flags: EPHEMERAL }).catch(() => {});
        }
    }

    // ---- public browsing menus: anyone can use ----
    if (interaction.isStringSelectMenu()) {
        if (id.startsWith('lb_cat_') || id.startsWith('lb_period_')) {
            let category; let period;
            if (id.startsWith('lb_cat_')) { category = interaction.values[0]; period = id.slice('lb_cat_'.length); }
            else { period = interaction.values[0]; category = id.slice('lb_period_'.length); }
            if (!(period in PERIODS)) period = 'all';
            const embed = await buildLeaderboardEmbed(interaction.guildId, category, period);
            return interaction.update({ embeds: [embed], components: leaderboardComponents(category, period) });
        }
        if (id === 'rank_div') {
            const division = interaction.values[0];
            await interaction.deferUpdate();
            const { rankingsPayload } = require('../modules/rankings');
            return interaction.editReply(await rankingsPayload(interaction.guild, division));
        }
    }

    // ---- admin-only actions ----
    if (id.startsWith('pending_') || id.startsWith('streak_')) {
        if (!isAdmin(interaction)) {
            return respond(interaction, { content: 'Only admins and staff can do that.', flags: EPHEMERAL });
        }
        if (id.startsWith('pending_')) return handlePending(interaction);
        return handleStreak(interaction);
    }
}

module.exports = { handleButtonInteraction };
