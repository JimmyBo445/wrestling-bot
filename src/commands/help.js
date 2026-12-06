const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');
const { isAdmin, respond, EPHEMERAL } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');

// Friendly order and one-line purpose for the overview. Anything not listed still appears at the end.
const ORDER = ['fnlw', 'whois', 'dreammatch', 'legacy', 'character', 'team', 'stats', 'standings', 'championship', 'title', 'booking', 'contract', 'match', 'card', 'directory', 'feud', 'tournament', 'admin', 'staffjimmy'];
// Old command names that were merged into combined commands (so `/help command:injury` can point people to the new home).
const MOVED = {
    leaderboard: '/standings (Leaderboards tab)', rankings: '/standings (Rankings tab)', season: '/standings (Season tab)', roster: '/directory',
    halloffame: '/directory page:Hall of Fame', injury: '/directory page:Injury report',
    contender: '/championship title: → ⚔️ Challenge for it / 🎯 Contenders (staff: /title manage)',
    matchmaking: '/booking request, and /booking signups → 🔎 Suggest opponents', signup: '/booking signups (buttons: open, list, close, add, remove)',
    newsletter: '/admin panel → 📰 Newsletter', report: '/admin panel → 📊 Staff report',
    reign: '/title manage (pick a belt, then 📜 fix a reign)',
    faction: '/team (kind: Faction)'
};
const BLURB = {
    staffjimmy: 'Staff AI assistant (in its own channel): ask about the league, or have it book, post and send interviews. You confirm with ✅ first',
    fnlw: 'Home menu with buttons: champions, next show, results, roster, your wrestlers',
    legacy: 'MITB, Rumble, Face of FNLW MVP and year-end awards. Add wrestler: for one wrestler',
    character: 'Your wrestlers: submit, profile card, picture (edit and story: /fnlw → My Wrestlers)',
    team: 'Tag teams and factions: create one, or view them with buttons',
    standings: 'Power rankings, leaderboards, rankings, season and rivalries as tabs',
    booking: 'Ask for a match, and show signups with a 🔎 Suggest opponents button',
    directory: 'The roster, roster cards, Hall of Fame and the injury report',
    whois: 'Who plays a wrestler, and all of that player\'s wrestlers',
    dreammatch: 'See what any match, #ANDNEW, #ANDSTILL or #1 contender moment would look like (just the picture)',
    stats: 'Pick a wrestler (or a player) to see every stat as tabs',
    leaderboard: 'Leaderboards with category and time dropdowns',
    rankings: 'Division ladders (last 90 days)',
    championship: 'Every title and champion. Add title: to open one belt with buttons',
    title: 'Staff: `/title manage` runs a belt and fixes its history; `/title belt-image` uploads the belt picture',
    contender: '#1 contender challenges and awards',
    matchmaking: 'Find fresh opponents or request a match',
    signup: 'Show signups: players click to say who is available',
    contract: 'Contracts and career earnings (just for fun). Add wrestler: for one contract',
    report: 'Staff report: idle wrestlers, thin divisions, stale titles',
    match: 'Report your card match result (staff: log results; edit and undo are buttons under each result)',
    card: 'Staff: `/card view` shows a card with every tool as buttons; `/card add` adds one match',
    season: 'Yearly standings and a season recap picture',
    injury: 'Injury report: who is out and until when',
    roster: 'Flip through a division A to Z with profile cards',
    faction: 'Factions: groups of 3-8 with a shared record',
    halloffame: 'Hall of Fame: retired legends',
    feud: 'Rivalries: a timeline and heat meter for each feud. Add feud: to open one',
    tournament: 'Tournaments: create one, or view brackets with buttons',
    newsletter: 'Weekly newsletter: add lines, preview, post',
    admin: '`/admin pending` approvals · `/admin panel` every setting as buttons · `/admin data` backups and spreadsheet import'
};

const ADMIN_TAG = /^\[Admin\]\s*/i;
const clean = (d) => String(d || '').replace(ADMIN_TAG, '');
const isAdminSub = (d) => ADMIN_TAG.test(String(d || ''));

const data = new SlashCommandBuilder()
    .setName('help')
    .setDescription('❓ How do I…? Short answers with a menu to go there (all:True lists every command)')
    .setDMPermission(false)
    .addStringOption((o) => o.setName('command').setDescription('Show the details for one command, e.g. match').setRequired(false).setAutocomplete(true))
    .addBooleanOption((o) => o.setName('all').setDescription('List every command instead of the How do I guide').setRequired(false));

/** What this person can see: commands for admins are hidden from everyone else. */
function visibleCommands(interaction) {
    const admin = isAdmin(interaction);
    return [...interaction.client.commands.values()]
        .map((c) => c.data.toJSON())
        .filter((j) => j.name !== 'help')
        .filter((j) => admin || j.default_member_permissions == null)
        .map((j) => {
            const subs = (j.options || []).flatMap((o) => (o.type === 2 ? (o.options || []).map((x) => ({ ...x, name: `${o.name} ${x.name}` })) : o.type === 1 ? [o] : []))
                .filter((s) => admin || !isAdminSub(s.description));
            return { ...j, subs, adminOnly: j.default_member_permissions != null || /^\[Admin\]/i.test(j.description) };
        })
        .filter((j) => !((j.options || []).some((o) => o.type === 1 || o.type === 2) && j.subs.length === 0))
        .sort((a, b) => {
            const ia = ORDER.indexOf(a.name), ib = ORDER.indexOf(b.name);
            return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.name.localeCompare(b.name);
        });
}

module.exports = {
    data,

    async autocomplete(interaction) {
        const typed = String(interaction.options.getFocused()).toLowerCase();
        const list = visibleCommands(interaction).filter((c) => c.name.includes(typed)).slice(0, 25);
        return interaction.respond(list.map((c) => ({ name: `/${c.name}`, value: c.name })));
    },

    async execute(interaction) {
        const admin = isAdmin(interaction);
        const cmds = visibleCommands(interaction);
        const wanted = interaction.options.getString('command')?.replace(/^\//, '').trim().toLowerCase() || null;

        if (wanted) {
            const c = cmds.find((x) => x.name === wanted);
            if (!c && MOVED[wanted]) {
                return respond(interaction, { content: `\`/${wanted}\` was merged into a combined command: **${MOVED[wanted]}**. Try \`/help command:${MOVED[wanted].split(' ')[0].slice(1)}\` for the full list.`, flags: EPHEMERAL });
            }
            if (!c) throw new UserError(`I don't have a \`/${wanted}\` command${admin ? '' : ' that you can use'}. Type \`/help\` to see the list.`);
            const lines = c.subs.length
                ? c.subs.map((s) => `**/${c.name} ${s.name}**${admin && isAdminSub(s.description) ? ' 🔒' : ''}\n${clean(s.description)}`)
                : [`**/${c.name}**\n${clean(c.description)}`];
            const embed = new EmbedBuilder().setTitle(`/${c.name}`).setColor(0xC0392B)
                .setDescription(`${clean(c.description)}\n\n${lines.join('\n\n')}`.slice(0, 4000))
                .setFooter({ text: admin ? '🔒 = admins only' : 'Type / in the chat box to start any command' });
            return respond(interaction, { embeds: [embed], flags: EPHEMERAL });
        }

        // 4.3: plain /help = the "How do I…" guide (commands are still explained with /help command:<name>)
        if (!interaction.options.getBoolean?.('all')) {
            const p = require('../modules/menus').helpPayload(interaction);
            return respond(interaction, { ...p, content: '💡 _Want the list of every command? `/help all:True`_', flags: EPHEMERAL });
        }
        const subList = (subs) => {
            let out = '';
            for (const s of subs) {
                const token = `\`${s.name}\``;
                if ((out + ' ' + token).length > 320) return `${out} …`;
                out = out ? `${out} ${token}` : token;
            }
            return out;
        };
        const fields = cmds.map((c) => ({
            name: `/${c.name}${admin && c.adminOnly ? ' 🔒' : ''}`,
            value: `${BLURB[c.name] || clean(c.description)}${c.subs.length ? `\n${subList(c.subs)}` : ''}`.slice(0, 700)
        }));
        const embed = new EmbedBuilder().setTitle('Wrestling Bot: Help').setColor(0xC0392B)
            .setDescription([
                '**Players:** `/character submit` to add a wrestler (an admin approves it), then `/character profile` for their card. ' +
                'Check records with `/stats`, ladders with `/standings`, ask for matches with `/booking request`, and see who plays who with `/whois`.',
                admin ? '**Admins:** book shows with `/card view` → 🧰 More tools → ⚡ Auto-build or `/card add`, log results with `/match`, and handle approvals with `/admin pending`.' : null,
                '',
                'Tip: **`/fnlw`** opens a home menu with buttons for the most-used things.',
                'Use **`/help command:<name>`** for the full list of one command, or pick a topic below.'
            ].filter((x) => x !== null).join('\n'))
            .addFields(fields.slice(0, 24))
            .setFooter({ text: admin ? '🔒 = admins only' : 'Some commands are only for admins' });
        return respond(interaction, { embeds: [embed], components: [require('../modules/menus').helpMenuRow(interaction)], flags: EPHEMERAL });
    }
};
