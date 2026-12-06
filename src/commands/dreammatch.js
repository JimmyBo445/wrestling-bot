// 4.6.1: /dreammatch — "what would it look like?" Draws a match graphic (TV-card style) or an #ANDNEW / #ANDSTILL /
// #1 CONTENDER graphic for ANY situation, real roster or not. Nothing is booked or recorded; it's just the picture.
// Wrestlers and titles can be picked from the list or simply typed (a typed name with no picture shows a silhouette).
const { SlashCommandBuilder, AttachmentBuilder } = require('discord.js');
const { pool } = require('../db/pool');
const { EPHEMERAL, NO_MENTIONS } = require('../utils/discordHelpers');
const { autocompleteCharacters } = require('../utils/characterUtils');
const { autocompleteTitles } = require('../utils/titleLogic');
const { UserError } = require('../utils/errors');
const { STIPULATIONS } = require('../utils/constants');

const TYPES = {
    singles: { label: 'Singles', sides: [1, 1] },
    tag: { label: 'Tag Team (2v2)', sides: [2, 2] },
    tag3: { label: 'Tag Team (3v3)', sides: [3, 3] },
    handicap: { label: '2-on-1 Handicap', sides: [2, 1] },
    triple: { label: 'Triple Threat', ffa: 3 },
    fatal4: { label: 'Fatal 4-Way', ffa: 4 },
    five: { label: '5-Way', ffa: 5 },
    six: { label: '6-Way', ffa: 6 }
};
const SHOWS = [{ name: 'RAW', value: 'raw' }, { name: 'SmackDown', value: 'smackdown' }, { name: 'LuchaDerpy', value: 'luchaderpy' }];
const W_OPTS = ['wrestler1', 'wrestler2', 'wrestler3', 'wrestler4', 'wrestler5', 'wrestler6'];

const wrestlerOpt = (o, name, desc, required = false) => o.setName(name).setDescription(desc).setRequired(required).setAutocomplete(true).setMaxLength(100);
const privOpt = (o) => o.setName('private').setDescription('Only you see it (default: posted in the channel)').setRequired(false);

function graphicSub(s, name, desc) {
    return s.setName(name).setDescription(desc)
        .addStringOption((o) => wrestlerOpt(o, 'wrestler', 'The wrestler (pick or type any name)', true))
        .addStringOption((o) => o.setName('title').setDescription('The title (pick one or type any name)').setRequired(true).setAutocomplete(true).setMaxLength(100))
        .addStringOption((o) => wrestlerOpt(o, 'partner', 'Tag partner (optional)'))
        .addStringOption((o) => o.setName('team_name').setDescription('Tag team name to show instead of "A & B" (optional)').setRequired(false).setMaxLength(40))
        .addStringOption((o) => o.setName('show').setDescription('Colours: RAW, SmackDown, LuchaDerpy or PLE (white & gold)').setRequired(false)
            .addChoices(...SHOWS, { name: 'PLE (white & gold)', value: 'ple' }))
        .addStringOption((o) => o.setName('event').setDescription('Event name in the top corner, e.g. WrestleMania (optional)').setRequired(false).setMaxLength(40))
        .addBooleanOption(privOpt);
}

const data = new SlashCommandBuilder()
    .setName('dreammatch')
    .setDescription('💭 See what any match or title moment would look like (just the picture, nothing is booked)')
    .setDMPermission(false)
    .addSubcommand((s) => {
        s.setName('match').setDescription('Draw any match as a card panel: any wrestlers, any title, any stipulation')
            .addStringOption((o) => o.setName('type').setDescription('Match type').setRequired(true).addChoices(...Object.entries(TYPES).map(([value, t]) => ({ name: t.label, value }))))
            .addStringOption((o) => o.setName('show').setDescription('Which show it looks like').setRequired(true).addChoices(...SHOWS));
        W_OPTS.forEach((n, i) => s.addStringOption((o) => wrestlerOpt(o, n, i < 2 ? `Wrestler ${i + 1} (pick or type any name)` : `Wrestler ${i + 1} (tag / multi-person matches)`, i < 2)));
        return s
            .addStringOption((o) => o.setName('title').setDescription('Title on the line (pick one or type any name)').setRequired(false).setAutocomplete(true).setMaxLength(100))
            .addStringOption((o) => o.setName('stipulation').setDescription('e.g. Ladder Match (pick or type anything)').setRequired(false).setAutocomplete(true).setMaxLength(60))
            .addBooleanOption((o) => o.setName('main_event').setDescription('Put the gold MAIN EVENT tag on it').setRequired(false))
            .addBooleanOption(privOpt);
    })
    .addSubcommand((s) => graphicSub(s, 'andnew', '#ANDNEW: a new champion graphic for anyone, any title'))
    .addSubcommand((s) => graphicSub(s, 'andstill', '#ANDSTILL: a champion-retains graphic for anyone, any title'))
    .addSubcommand((s) => graphicSub(s, 'contender', '#1 CONTENDER graphic for anyone, any title'));

/** A picked wrestler (id from the list) or a typed name → { id, name, imageUrl }. */
async function resolveWrestler(guildId, raw) {
    const v = String(raw || '').trim();
    if (!v) return null;
    const typed = v.startsWith('name:') ? v.slice(5).trim() : v;
    if (/^\d+$/.test(typed)) {
        const { rows } = await pool.query(`SELECT id, name, image_url FROM characters WHERE id = $1 AND guild_id = $2`, [typed, guildId]);
        if (rows[0]) return { id: String(rows[0].id), name: rows[0].name, imageUrl: rows[0].image_url };
    }
    // a typed name: use the roster wrestler if the name matches exactly, otherwise just the name
    const { rows } = await pool.query(`SELECT id, name, image_url FROM characters WHERE guild_id = $1 AND lower(name) = lower($2) AND status IN ('approved','retired') ORDER BY id LIMIT 1`, [guildId, typed]);
    if (rows[0]) return { id: String(rows[0].id), name: rows[0].name, imageUrl: rows[0].image_url };
    return { id: null, name: typed.slice(0, 40), imageUrl: null };
}

async function resolveTitle(guildId, raw) {
    const v = String(raw || '').trim();
    if (!v) return null;
    if (/^\d+$/.test(v)) {
        const { rows } = await pool.query(`SELECT id, name, division FROM titles WHERE id = $1 AND guild_id = $2`, [v, guildId]);
        if (rows[0]) return { id: String(rows[0].id), name: rows[0].name, division: rows[0].division };
    }
    const { rows } = await pool.query(`SELECT id, name, division FROM titles WHERE guild_id = $1 AND lower(name) = lower($2) LIMIT 1`, [guildId, v]);
    if (rows[0]) return { id: String(rows[0].id), name: rows[0].name, division: rows[0].division };
    return { id: null, name: v.slice(0, 60), division: null };
}

async function teamName(guildId, members) {
    if (members.length < 2 || members.some((m) => !m.id)) return null;
    try { return (await require('../utils/teamUtils').findTeamForCharacters(guildId, members.map((m) => m.id)))?.name || null; } catch (_) { return null; }
}

async function drawMatch(interaction) {
    const g = interaction.guildId;
    const type = TYPES[interaction.options.getString('type')];
    const show = interaction.options.getString('show');
    const picked = [];
    for (const n of W_OPTS) { const w = await resolveWrestler(g, interaction.options.getString(n)); if (w) picked.push(w); }
    const need = type.ffa || type.sides[0] + type.sides[1];
    if (picked.length < need) throw new UserError(`A **${type.label}** match needs ${need} wrestlers. You gave ${picked.length}: fill in wrestler1 to wrestler${need}.`);
    if (picked.length > need) throw new UserError(`A **${type.label}** match has ${need} wrestlers, but you gave ${picked.length}. Leave the extra wrestler boxes empty.`);
    const title = await resolveTitle(g, interaction.options.getString('title'));
    const stip = (interaction.options.getString('stipulation') || '').trim();
    const main = interaction.options.getBoolean('main_event');
    let titleImage = null;
    if (title?.id) titleImage = (await pool.query(`SELECT data FROM title_images WHERE title_id = $1`, [title.id]).catch(() => ({ rows: [] }))).rows[0]?.data || null;
    const m = {
        number: 1, label: type.label, title: title?.name || null, titleImage,
        stipulation: [main ? 'Main Event' : null, stip || null].filter(Boolean).join(' · ') || null
    };
    if (type.ffa) Object.assign(m, { mode: 'ffa', entrants: picked });
    else {
        const a = picked.slice(0, type.sides[0]), b = picked.slice(type.sides[0]);
        Object.assign(m, { mode: 'sides', sides: [{ teamName: await teamName(g, a), members: a }, { teamName: await teamName(g, b), members: b }] });
    }
    const buf = await require('../cards/tvCard').renderTvCard({ brand: show, division: show === 'luchaderpy' ? 'luchaderpy' : 'mens', matches: [m] });
    const names = type.ffa ? picked.map((p) => p.name).join(' vs ') : m.sides.map((sd) => sd.teamName || sd.members.map((x) => x.name).join(' & ')).join(' vs ');
    return { buf, file: 'dream-match.png', line: `💭 **Dream match:** ${names}${title ? ` for the ${title.name}` : ''}${stip ? ` (${stip})` : ''}` };
}

async function drawGraphic(interaction, kind) {
    const g = interaction.guildId;
    const champ = await resolveWrestler(g, interaction.options.getString('wrestler'));
    const partner = await resolveWrestler(g, interaction.options.getString('partner'));
    const title = await resolveTitle(g, interaction.options.getString('title'));
    const members = [champ, partner].filter(Boolean);
    const custom = (interaction.options.getString('team_name') || '').trim();
    const team = custom || await teamName(g, members);
    const show = interaction.options.getString('show') || (title?.division === 'luchaderpy' ? 'luchaderpy' : 'raw');
    const buf = await require('../cards/announceCard').renderAnnounceCard({
        kind, theme: show, event: (interaction.options.getString('event') || '').trim() || null,
        titleName: title.name, names: team ? [team] : members.map((x) => x.name), imageUrls: members.map((x) => x.imageUrl)
    });
    const who = team || members.map((x) => x.name).join(' & ');
    const head = { new: '#ANDNEW', still: '#ANDSTILL', contender: '#1 CONTENDER' }[kind];
    return { buf, file: `dream-${kind}.png`, line: `💭 **Dream ${head}:** ${who}${kind === 'contender' ? ` for the ${title.name}` : `, ${title.name}`}` };
}

module.exports = {
    data,
    TYPES,

    async autocomplete(interaction) {
        const f = interaction.options.getFocused(true);
        const typed = String(f.value || '').trim();
        let list = [];
        if (f.name === 'title') list = await autocompleteTitles(interaction, typed);
        else if (f.name === 'stipulation') {
            const fun = require('../utils/cardExtras').FUN_STIPULATIONS.map((x) => (typeof x === 'string' ? x : x.name || x.label)).filter(Boolean);
            list = [...new Set([...STIPULATIONS, ...fun])].filter((x) => x.toLowerCase().includes(typed.toLowerCase())).slice(0, 24).map((x) => ({ name: x.slice(0, 100), value: x.slice(0, 60) }));
        } else list = await autocompleteCharacters(interaction, typed, { statuses: ['approved', 'retired'] });
        // anything typed can be used as-is (dream matches can have anyone)
        if (typed && !list.some((o) => o.name.toLowerCase() === typed.toLowerCase())) {
            const max = f.name === 'stipulation' ? 60 : 100;
            list.unshift({ name: `✏️ Use "${typed.slice(0, 80)}"`, value: (f.name === 'title' || f.name === 'stipulation' ? typed : `name:${typed}`).slice(0, max) });
        }
        return interaction.respond(list.slice(0, 25));
    },

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const priv = interaction.options.getBoolean('private') === true;
        await interaction.deferReply(priv ? { flags: EPHEMERAL } : {});
        const out = sub === 'match' ? await drawMatch(interaction) : await drawGraphic(interaction, sub === 'andnew' ? 'new' : sub === 'andstill' ? 'still' : 'contender');
        return interaction.editReply({
            content: `${out.line}\n-# Just for fun: nothing was booked or recorded.`,
            files: [new AttachmentBuilder(out.buf, { name: out.file })],
            allowedMentions: NO_MENTIONS
        });
    }
};
