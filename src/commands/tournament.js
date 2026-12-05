const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { pool, withTransaction } = require('../db/pool');
const { autocompleteCharacters, requireCharacter } = require('../utils/characterUtils');
const { autocompleteTitles, requireTitle } = require('../utils/titleLogic');
const { requireAdmin, respond, NO_MENTIONS } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { logAudit } = require('../utils/audit');
const { DIVISION_THEME } = require('../utils/constants');
const { renderBracketCard } = require('../cards/bracketCard');
const T = require('../utils/tournamentUtils');

const tourOpt = (o, desc = 'Tournament') => o.setName('tournament').setDescription(desc).setRequired(true).setAutocomplete(true);
const DIVS = Object.entries(DIVISION_THEME).map(([value, t]) => ({ name: t.label, value }));

const data = new SlashCommandBuilder()
    .setName('tournament')
    .setDescription('🏟 Tournaments: brackets and who\'s still in')
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('create').setDescription('[Admin] Create a tournament (4 to 16 wrestlers; 6 to 24 with a triple-threat first round)')
        .addStringOption((o) => o.setName('name').setDescription('e.g. King of the Ring').setRequired(true).setMaxLength(50))
        .addStringOption((o) => o.setName('division').setDescription('Division').setRequired(true).addChoices(...DIVS))
        .addStringOption((o) => o.setName('title').setDescription('Optional: the winner is crowned champion of this singles title').setRequired(false).setAutocomplete(true))
        .addStringOption((o) => o.setName('first_round').setDescription('Format: one-on-one bracket (default), triple-threat first round, or round robin').setRequired(false)
            .addChoices({ name: 'One-on-one', value: 'singles' }, { name: 'Triple threats (e.g. 12 wrestlers: 4 triple threats, semi-finals, final)', value: 'triple' },
                { name: 'Round robin (blocks: win 2, draw 1, loss 0; block winners meet in a final)', value: 'round_robin' })))
    .addSubcommand((s) => {
        s.setName('add').setDescription('[Admin] Add wrestlers to a tournament that has not started').addStringOption((o) => tourOpt(o));
        s.addStringOption((o) => o.setName('wrestler1').setDescription('Wrestler').setRequired(true).setAutocomplete(true));
        for (let i = 2; i <= 8; i++) s.addStringOption((o) => o.setName(`wrestler${i}`).setDescription('Another wrestler').setRequired(false).setAutocomplete(true));
        return s;
    })
    .addSubcommand((s) => s.setName('remove').setDescription('[Admin] Take a wrestler out before the tournament starts')
        .addStringOption((o) => tourOpt(o)).addStringOption((o) => o.setName('wrestler').setDescription('Wrestler').setRequired(true).setAutocomplete(true)))
    .addSubcommand((s) => s.setName('start').setDescription('[Admin] Draw the bracket and begin (random draw, byes if needed)').addStringOption((o) => tourOpt(o)))
    .addSubcommand((s) => s.setName('bracket').setDescription('Show the bracket as a picture').addStringOption((o) => tourOpt(o)))
    .addSubcommand((s) => s.setName('list').setDescription('All tournaments'))
    .addSubcommand((s) => s.setName('advance').setDescription('[Admin] Decide a bracket match without logging a match (forfeit, walkover)')
        .addStringOption((o) => tourOpt(o))
        .addIntegerOption((o) => o.setName('bracket_match').setDescription('Which bracket match').setRequired(true).setAutocomplete(true))
        .addIntegerOption((o) => o.setName('winner').setDescription('Top or bottom wrestler advances').setRequired(true).addChoices({ name: 'Top wrestler', value: 1 }, { name: 'Bottom / second wrestler', value: 2 }, { name: 'Third wrestler (triple threat)', value: 3 })))
    .addSubcommand((s) => s.setName('cancel').setDescription('[Admin] Cancel a tournament').addStringOption((o) => tourOpt(o)));

async function sendBracket(interaction, tour, extra = {}) {
    const buffer = await renderBracketCard(await T.bracketData(interaction.guild, tour));
    // 4.5: a round robin shows its block tables above the knockout picture
    const RR = require('../utils/roundRobin');
    if (RR.isRR(tour) && tour.status !== 'signup') {
        const tables = await RR.standings(pool, tour.id);
        const e = new EmbedBuilder().setColor(0xE8BF4A).setTitle(`🏟 ${tour.name}: block standings`).setDescription('Win 2 · draw 1 · loss 0 · ties: head-to-head. Each block winner goes to the knockout below.');
        for (const b of tables) e.addFields({ name: `Block ${b.letter}`, value: RR.tableText(b).slice(0, 1024), inline: tables.length <= 2 });
        extra = { ...extra, embeds: [...(extra.embeds || []), e] };
    }
    // 3.5: while it's running, the bracket post has a staff-only button to decide matches
    const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
    const components = tour.status === 'active' || extra.active
        ? [new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId(`ui:tn:d:${tour.id}:0`).setLabel('🏁 Decide a match (staff)').setStyle(ButtonStyle.Secondary))] : [];
    delete extra.active;
    return { files: [new AttachmentBuilder(buffer, { name: 'bracket.png' })], components, allowedMentions: NO_MENTIONS, ...extra };
}

module.exports = {
    data,

    async autocomplete(interaction) {
        const focused = interaction.options.getFocused(true);
        const sub = interaction.options.getSubcommand(false);
        if (focused.name === 'tournament') {
            const statuses = { add: ['signup'], remove: ['signup'], start: ['signup'], advance: ['active'], cancel: ['signup', 'active'] }[sub] || null;
            return interaction.respond(await T.autocompleteTournaments(interaction, focused.value, statuses));
        }
        if (focused.name === 'title') return interaction.respond(await autocompleteTitles(interaction, focused.value, { tagOnly: false }));
        if (focused.name === 'bracket_match') {
            const tid = interaction.options.getString('tournament');
            if (!tid || !/^\d+$/.test(tid)) return interaction.respond([]);
            const { rows } = await pool.query(
                `SELECT tm.id, tm.round, tm.slot, a.name AS a, b.name AS b, c.name AS c FROM tournament_matches tm
                 JOIN tournaments t ON t.id = tm.tournament_id
                 JOIN characters a ON a.id = tm.a_id JOIN characters b ON b.id = tm.b_id LEFT JOIN characters c ON c.id = tm.c_id
                 WHERE t.id = $1 AND t.guild_id = $2 AND tm.winner_id IS NULL ORDER BY tm.round, tm.slot LIMIT 25`, [tid, interaction.guildId]);
            return interaction.respond(rows.map((r) => ({ name: `Round ${r.round}, match ${r.slot}: ${[r.a, r.b, r.c].filter(Boolean).join(' vs ')}`.slice(0, 100), value: Number(r.id) })));
        }
        if (focused.name === 'wrestler' && interaction.options.getSubcommand(false) === 'remove') {
            const tid = interaction.options.getString('tournament');
            if (!tid || !/^\d+$/.test(tid)) return interaction.respond([]);
            const { rows } = await pool.query(
                `SELECT c.id, c.name FROM tournament_entrants te JOIN characters c ON c.id = te.character_id
                 WHERE te.tournament_id = $1 AND c.name ILIKE $2 ORDER BY c.name LIMIT 25`, [tid, `%${String(focused.value).replace(/[%_]/g, '')}%`]);
            return interaction.respond(rows.map((r) => ({ name: r.name.slice(0, 100), value: String(r.id) })));
        }
        const t = interaction.options.getString('tournament');
        let division = null;
        if (t && /^\d+$/.test(t)) division = (await pool.query(`SELECT division FROM tournaments WHERE id = $1 AND guild_id = $2`, [t, interaction.guildId])).rows[0]?.division || null;
        return interaction.respond(await autocompleteCharacters(interaction, focused.value, { division }));
    },

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        if (sub === 'create') {
            requireAdmin(interaction, 'create tournaments');
            const division = interaction.options.getString('division');
            const titleVal = interaction.options.getString('title');
            let title = null;
            if (titleVal) {
                title = await requireTitle(guildId, titleVal);
                if (title.is_tag_title) throw new UserError('Tournaments are for singles wrestlers, so pick a singles title.');
                if (title.division !== division) throw new UserError(`The **${title.name}** belongs to a different division.`);
            }
            const format = ['triple', 'round_robin'].includes(interaction.options.getString('first_round')) ? interaction.options.getString('first_round') : 'singles'; // 3.18 / 4.5
            const { rows } = await pool.query(
                `INSERT INTO tournaments (guild_id, name, division, title_id, created_by, format) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
                [guildId, interaction.options.getString('name').trim(), division, title?.id || null, interaction.user.id, format]);
            await logAudit(guildId, interaction.user.id, 'tournament_created', { id: rows[0].id, format });
            const fake = { format };
            return respond(interaction, { content: `🏟️ Tournament **${interaction.options.getString('name').trim()}** created${title ? ` (the winner becomes ${title.name} champion)` : ''}${format === 'triple' ? ', with a **triple-threat first round**' : format === 'round_robin' ? ' as a **round robin** (2 blocks; win 2, draw 1, loss 0; the block winners meet in the final)' : ''}. Add ${T.minFor(fake)} to ${T.maxFor(fake)} wrestlers and start it from \`/tournament view\`.${format === 'triple' ? ' Before you start, 🎯 Pick first-round matches lets you choose who is in which triple threat.' : format === 'round_robin' ? ' Before you start, 🎯 Pick blocks lets you choose 2 or 4 blocks and who is in each.' : ''}` });
        }

        if (sub === 'add' || sub === 'remove') {
            requireAdmin(interaction, 'change tournament entrants');
            const tour = await T.requireTournament(guildId, interaction.options.getString('tournament'), { statuses: ['signup'] });
            if (sub === 'remove') {
                const { rowCount } = await pool.query(`DELETE FROM tournament_entrants WHERE tournament_id = $1 AND character_id = $2`, [tour.id, interaction.options.getString('wrestler')]);
                if (!rowCount) throw new UserError('That wrestler isn\'t in the tournament.');
                return respond(interaction, { content: 'Removed.' });
            }
            const added = []; const skipped = [];
            for (let i = 1; i <= 8; i++) {
                const v = interaction.options.getString(`wrestler${i}`);
                if (v === null) continue;
                const c = await requireCharacter(guildId, v, { statuses: ['approved'], claimed: true });
                if (c.division !== tour.division) throw new UserError(`**${c.name}** is in a different division than this tournament.`);
                const { rows: n } = await pool.query(`SELECT COUNT(*)::int AS n FROM tournament_entrants WHERE tournament_id = $1`, [tour.id]);
                if (n[0].n >= T.maxFor(tour)) throw new UserError(`${T.isTriple(tour) ? 'A tournament with a triple-threat first round' : 'A tournament'} holds at most ${T.maxFor(tour)} wrestlers.`);
                const { rowCount } = await pool.query(`INSERT INTO tournament_entrants (tournament_id, character_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [tour.id, c.id]);
                (rowCount ? added : skipped).push(c.name);
            }
            const { rows: all } = await pool.query(`SELECT c.name FROM tournament_entrants te JOIN characters c ON c.id = te.character_id WHERE te.tournament_id = $1 ORDER BY c.name`, [tour.id]);
            return respond(interaction, { content: `Added ${added.length ? added.map((n) => `**${n}**`).join(', ') : 'nobody new'}${skipped.length ? ` (already in: ${skipped.join(', ')})` : ''}.\n**${all.length}** entered: ${all.map((r) => r.name).join(', ')}`, allowedMentions: NO_MENTIONS });
        }

        if (sub === 'start') {
            requireAdmin(interaction, 'start tournaments');
            const tour = await T.requireTournament(guildId, interaction.options.getString('tournament'), { statuses: ['signup'] });
            await interaction.deferReply();
            const res = await T.startTournament(guildId, tour.id);
            await logAudit(guildId, interaction.user.id, 'tournament_started', { id: tour.id, entrants: res.entrants });
            const fresh = (await pool.query(`SELECT * FROM tournaments WHERE id = $1`, [tour.id])).rows[0];
            return interaction.editReply(await sendBracket(interaction, fresh, {
                content: res.roundRobin
                    ? `🏟️ **${tour.name}** is on! ${res.entrants} wrestlers in ${res.blocks} blocks (${res.blockSizes.map((n, i) => `${require('../utils/roundRobin').letter(i + 1)}: ${n}`).join(', ')}), ${res.blockMatches} block matches. Win 2, draw 1, loss 0. Each block winner goes to the ${res.blocks === 2 ? 'final' : 'semi-finals'}. Log the matches with \`/match log\` or your card and the tables update by themselves.`
                    : res.triple
                    ? `🏟️ **${tour.name}** is on! ${res.entrants} wrestlers. First round: ${[res.triples && `${res.triples} triple threat${res.triples === 1 ? '' : 's'}`, res.singles && `${res.singles} singles match${res.singles === 1 ? '' : 'es'}`, res.byes && `${res.byes} bye${res.byes === 1 ? '' : 's'}`].filter(Boolean).join(', ')}. The winners then go one-on-one. Log each match with \`/match log\` (Triple Threat for the first round) or through your card, and the bracket advances by itself.`
                    : `🏟️ **${tour.name}** is on! ${res.entrants} wrestlers, ${res.rounds} round${res.rounds === 1 ? '' : 's'}${res.byes ? `, ${res.byes} bye${res.byes === 1 ? '' : 's'}` : ''}. Log each match with \`/match log\` (or through your card) and the bracket advances by itself.`
            }));
        }

        if (sub === 'bracket') {
            const tour = await T.requireTournament(guildId, interaction.options.getString('tournament'));
            if (tour.status === 'signup') {
                const { rows } = await pool.query(`SELECT c.name FROM tournament_entrants te JOIN characters c ON c.id = te.character_id WHERE te.tournament_id = $1 ORDER BY c.name`, [tour.id]);
                return respond(interaction, { content: `**${tour.name}** hasn't started. Entered so far (${rows.length}): ${rows.map((r) => r.name).join(', ') || 'nobody yet'}.` });
            }
            await interaction.deferReply();
            return interaction.editReply(await sendBracket(interaction, tour));
        }

        if (sub === 'list') {
            const { rows } = await pool.query(`SELECT * FROM tournaments WHERE guild_id = $1 ORDER BY id DESC LIMIT 15`, [guildId]);
            if (!rows.length) return respond(interaction, { content: 'No tournaments yet. An admin can create one with `/tournament create`.', flags: 64 });
            const lines = rows.map((t) => `**${t.name}** — ${DIVISION_THEME[t.division].label} · ${t.status}${t.winner_name ? ` · 🏆 ${t.winner_name}` : ''}`);
            return respond(interaction, { embeds: [new EmbedBuilder().setTitle('Tournaments').setColor(0xE8BF4A).setDescription(lines.join('\n'))] });
        }

        if (sub === 'advance') {
            requireAdmin(interaction, 'decide bracket matches');
            const tour = await T.requireTournament(guildId, interaction.options.getString('tournament'), { statuses: ['active'] });
            const tmId = interaction.options.getInteger('bracket_match');
            const res = await withTransaction(async (client) => {
                const { rows } = await client.query(`SELECT * FROM tournament_matches WHERE id = $1 AND tournament_id = $2 FOR UPDATE`, [tmId, tour.id]);
                const tm = rows[0];
                if (!tm || tm.winner_id || !tm.a_id || !tm.b_id) throw new UserError('Pick an undecided bracket match from the list.');
                const who = [tm.a_id, tm.b_id, tm.c_id][interaction.options.getInteger('winner') - 1];
                if (!who) throw new UserError('That match has no third wrestler.');
                return T.placeWinner(client, tm, who);
            });
            await logAudit(guildId, interaction.user.id, 'tournament_advanced', { id: tour.id, match: tmId });
            const fresh = (await pool.query(`SELECT * FROM tournaments WHERE id = $1`, [tour.id])).rows[0];
            await interaction.deferReply();
            return interaction.editReply(await sendBracket(interaction, fresh, {
                content: res.finished ? `🏆 **${res.winnerName}** wins **${tour.name}**!${res.crowned ? ` They are the new **${res.crowned}** champion.` : ''}`
                    : res.roundRobin ? `✅ Win recorded in Block ${res.block}.${res.blockDone ? ` Block ${res.block} is finished: **${res.blockWinner}** goes to the knockout!` : ''}` : `Advanced to the ${res.nextRound}.`
            }));
        }

        if (sub === 'cancel') {
            requireAdmin(interaction, 'cancel tournaments');
            const tour = await T.requireTournament(guildId, interaction.options.getString('tournament'), { statuses: ['signup', 'active'] });
            await pool.query(`UPDATE tournaments SET status = 'cancelled' WHERE id = $1`, [tour.id]);
            await logAudit(guildId, interaction.user.id, 'tournament_cancelled', { id: tour.id });
            return respond(interaction, { content: `Cancelled **${tour.name}**.` });
        }
    }
};

// 3.9: Discord lists create and view. Adding wrestlers, start, deciding matches and cancel are buttons on the tournament screen.
{
    const origAuto = module.exports.autocomplete;
    require('../utils/slim').keepSubs(module.exports, {
        show: ['create', {
            json: { name: 'view', description: 'Tournaments and brackets with buttons (staff: add wrestlers, start, decide matches)', options: [
                { type: 3, name: 'tournament', description: 'Open one tournament (leave empty for the list)', required: false, autocomplete: true },
                require('../utils/slim').SHOW] },
            run: (i) => require('../modules/screens').tournamentScreen(i),
            autocomplete: origAuto
        }]
    });
}
