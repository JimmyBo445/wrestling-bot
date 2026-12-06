const { SlashCommandBuilder, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { pool, withTransaction } = require('../db/pool');
const { ensureUser } = require('../utils/ensureGuild');
const { canAddCharacter, autocompleteCharacters, requireCharacter, assertNameFree } = require('../utils/characterUtils');
const { postPendingCard } = require('../handlers/pendingQueue');
const { validateImageUrl, processUpload, saveCharacterImage, deleteCharacterImage } = require('../utils/imageUrl');
const { getTitlesHeldByCharacter } = require('../utils/teamUtils');
const { requireAdmin, isAdmin, respond, reply, DIVISION_LABELS, NO_MENTIONS } = require('../utils/discordHelpers');
const { UserError } = require('../utils/errors');
const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const unclaim = require('../utils/unclaim');
const divSwap = require('../utils/divisionSwap');
const { logAudit } = require('../utils/audit');
const { characterSummary } = require('../utils/statsQueries');
const { DIVISION_THEME, MAX_CHARACTERS_PER_USER } = require('../utils/constants');

const DIVISION_CHOICES = [
    { name: "Men's", value: 'mens' },
    { name: "Women's", value: 'womens' },
    { name: 'Custom', value: 'custom' },
    { name: "Custom Women's", value: 'custom_womens' }
];
const SLOT_CHOICES = [ // 3.15
    { name: "🟢 Normal slot", value: 'normal' },
    { name: "🟣 LuchaDerpy slot (Men's superstars only)", value: 'luchaderpy' }
];
const ALIGNMENT_CHOICES = [
    { name: 'Face (good guy)', value: 'face' },
    { name: 'Heel (bad guy)', value: 'heel' },
    { name: 'Neutral', value: 'neutral' }
];

const charOpt = (o, desc = 'Character') => o.setName('character').setDescription(desc).setRequired(true).setAutocomplete(true);

const data = new SlashCommandBuilder()
    .setName('character')
    .setDescription('Manage wrestler characters')
    .setDMPermission(false)
    .addSubcommand((sub) => sub.setName('submit')
        .setDescription(`Submit a character for admin approval (max ${MAX_CHARACTERS_PER_USER} per player)`)
        .addStringOption((o) => o.setName('name').setDescription('Character name').setRequired(true).setMaxLength(40))
        .addStringOption((o) => o.setName('division').setDescription('Division').setRequired(true).addChoices(...DIVISION_CHOICES))
        .addAttachmentOption((o) => o.setName('picture').setDescription('Upload a picture (easiest: just attach an image)').setRequired(false))
        .addStringOption((o) => o.setName('image_url').setDescription('Or a link (https) to character art').setRequired(false))
        .addStringOption((o) => o.setName('alignment').setDescription('Face, heel or neutral').setRequired(false).addChoices(...ALIGNMENT_CHOICES))
        .addStringOption((o) => o.setName('bio').setDescription('One-line description shown on their profile').setRequired(false).setMaxLength(120))
        .addStringOption((o) => o.setName('finisher').setDescription('Finishing move, shown on their profile').setRequired(false).setMaxLength(40))
        .addStringOption((o) => o.setName('entrance_theme').setDescription('Entrance theme: song name, or a YouTube / Spotify link').setRequired(false).setMaxLength(200)))
    .addSubcommand((sub) => sub.setName('assign')
        .setDescription('[Admin] Create and auto-approve a character for a player')
        .addUserOption((o) => o.setName('user').setDescription('Owner').setRequired(true))
        .addStringOption((o) => o.setName('name').setDescription('Character name').setRequired(true).setMaxLength(40))
        .addStringOption((o) => o.setName('division').setDescription('Division').setRequired(true).addChoices(...DIVISION_CHOICES))
        .addStringOption((o) => o.setName('slot').setDescription("Normal slot, or the player's 🟣 LuchaDerpy slot (Men's only)").setRequired(true).addChoices(...SLOT_CHOICES))
        .addAttachmentOption((o) => o.setName('picture').setDescription('Upload a picture (easiest: just attach an image)').setRequired(false))
        .addStringOption((o) => o.setName('image_url').setDescription('Or a link (https) to character art').setRequired(false))
        .addStringOption((o) => o.setName('alignment').setDescription('Face, heel or neutral').setRequired(false).addChoices(...ALIGNMENT_CHOICES))
        .addStringOption((o) => o.setName('bio').setDescription('One-line description').setRequired(false).setMaxLength(120))
        .addStringOption((o) => o.setName('finisher').setDescription('Finishing move, shown on their profile').setRequired(false).setMaxLength(40))
        .addStringOption((o) => o.setName('entrance_theme').setDescription('Entrance theme: song name, or a YouTube / Spotify link').setRequired(false).setMaxLength(200)))
    .addSubcommand((sub) => sub.setName('open')
        .setDescription('[Admin] Add open characters (no player yet) that members can request')
        .addStringOption((o) => o.setName('name').setDescription('Name, or several names separated by commas').setRequired(true).setMaxLength(1000))
        .addStringOption((o) => o.setName('division').setDescription('Division').setRequired(true).addChoices(...DIVISION_CHOICES))
        .addIntegerOption((o) => o.setName('overall').setDescription('Overall 1-99 (only when adding one name)').setRequired(false).setMinValue(1).setMaxValue(99))
        .addAttachmentOption((o) => o.setName('picture').setDescription('Picture (only when adding one name)').setRequired(false))
        .addStringOption((o) => o.setName('finisher').setDescription('Finishing move (only when adding one name)').setRequired(false).setMaxLength(40)))
    .addSubcommand((sub) => sub.setName('overall')
        .setDescription('[Admin] Set or change a wrestler\'s overall rating')
        .addStringOption((o) => charOpt(o, 'The wrestler (anyone: taken, open or retired)'))
        .addIntegerOption((o) => o.setName('overall').setDescription('1-99, or 0 to remove it').setRequired(true).setMinValue(0).setMaxValue(99)))
    .addSubcommand((sub) => sub.setName('list')
        .setDescription("List a player's characters")
        .addUserOption((o) => o.setName('user').setDescription('Defaults to you').setRequired(false)))
    .addSubcommand((sub) => sub.setName('profile').setDescription("Show a character's profile card").addStringOption((o) => charOpt(o)))
    .addSubcommand((sub) => sub.setName('edit')
        .setDescription("Change a character's name, art, alignment, bio, finisher or theme (owner or admin)")
        .addStringOption((o) => charOpt(o))
        .addStringOption((o) => o.setName('name').setDescription('New name').setRequired(false).setMaxLength(40))
        .addAttachmentOption((o) => o.setName('picture').setDescription('Upload a picture (easiest: just attach an image)').setRequired(false))
        .addStringOption((o) => o.setName('image_url').setDescription('Or a new art link (https), or - to remove the picture').setRequired(false))
        .addStringOption((o) => o.setName('alignment').setDescription('Face, heel or neutral').setRequired(false).addChoices(...ALIGNMENT_CHOICES))
        .addStringOption((o) => o.setName('bio').setDescription('New description, or - to clear').setRequired(false).setMaxLength(120))
        .addStringOption((o) => o.setName('finisher').setDescription('New finisher, or - to clear').setRequired(false).setMaxLength(40))
        .addStringOption((o) => o.setName('entrance_theme').setDescription('Song name or YouTube / Spotify link, or - to clear').setRequired(false).setMaxLength(200)))
    .addSubcommand((sub) => sub.setName('picture')
        .setDescription('Upload or replace a character\'s picture (owner or admin)')
        .addStringOption((o) => charOpt(o))
        .addAttachmentOption((o) => o.setName('picture').setDescription('The picture (PNG, JPG, WEBP or GIF)').setRequired(true)))
    .addSubcommand((sub) => sub.setName('story')
        .setDescription('Add signature moves, a catchphrase, and a longer story to a character (all optional, owner or admin)')
        .addStringOption((o) => charOpt(o))
        .addStringOption((o) => o.setName('signatures').setDescription('Signature moves, separated by commas, or - to clear').setRequired(false).setMaxLength(160))
        .addStringOption((o) => o.setName('catchphrase').setDescription('Catchphrase or gimmick, or - to clear').setRequired(false).setMaxLength(80))
        .addStringOption((o) => o.setName('finisher').setDescription('Finishing move, or - to clear').setRequired(false).setMaxLength(40))
        .addStringOption((o) => o.setName('story').setDescription('Longer biography shown on the Story page, or - to clear').setRequired(false).setMaxLength(1500)))
    .addSubcommand((sub) => sub.setName('retire')
        .setDescription('[Admin] Retire a character (hides it, keeps all stats, frees a slot)')
        .addStringOption((o) => charOpt(o)))
    .addSubcommand((sub) => sub.setName('restore')
        .setDescription('[Admin] Bring a retired character back')
        .addStringOption((o) => charOpt(o, 'Retired character')))
    .addSubcommand((sub) => sub.setName('remove')
        .setDescription('[Admin] Permanently delete a character that has no match/title history')
        .addStringOption((o) => charOpt(o)))
    .addSubcommand((sub) => sub.setName('give') // 3.15.2: the quick way to hand an existing character to a player
        .setDescription('[Admin] Give an existing character (open or taken) to a player')
        .addStringOption((o) => charOpt(o))
        .addUserOption((o) => o.setName('player').setDescription('Who gets it').setRequired(true))
        .addStringOption((o) => o.setName('slot').setDescription("Men's superstars only. Leave empty and I'll ask: 🟢 Normal or 🟣 LuchaDerpy").setRequired(false).addChoices(...SLOT_CHOICES)))
    .addSubcommand((sub) => sub.setName('take') // 3.15.3: the opposite of give
        .setDescription('[Admin] Take a character off its player (it becomes ⚪ open)')
        .addStringOption((o) => charOpt(o)))
    .addSubcommand((sub) => sub.setName('transfer')
        .setDescription('[Admin] Give a character to a different player (keeps all stats and history)')
        .addStringOption((o) => charOpt(o))
        .addUserOption((o) => o.setName('new_owner').setDescription('Who should own it').setRequired(true))
        .addStringOption((o) => o.setName('slot').setDescription("For a Men's superstar: normal slot or 🟣 LuchaDerpy slot").setRequired(false).addChoices(...SLOT_CHOICES)))
    .addSubcommand((sub) => sub.setName('swap-division')
        .setDescription('[Admin] Move a character to another division (confirms first if titles or teams are affected)')
        .addStringOption((o) => charOpt(o))
        .addStringOption((o) => o.setName('division').setDescription('The new division').setRequired(true).addChoices(...DIVISION_CHOICES)))
    .addSubcommand((sub) => sub.setName('unclaim')
        .setDescription('[Admin] Take a character off its player (stays in the roster, unowned, until you transfer it)')
        .addStringOption((o) => charOpt(o)));

// Which statuses to offer in the dropdown for each subcommand
const STATUS_BY_SUB = {
    profile: ['approved', 'retired'], story: ['approved', 'retired', 'pending'], picture: ['approved', 'retired', 'pending'], edit: ['approved', 'retired', 'pending'], retire: ['approved'],
    restore: ['retired'], remove: ['approved', 'pending', 'retired', 'denied'], transfer: ['approved', 'pending', 'retired'], give: ['approved'], take: ['approved', 'retired'], unclaim: ['approved', 'retired'], 'swap-division': ['approved', 'retired'], overall: ['approved', 'retired']
};

/** Trims; empty text becomes null. */
function cleanText(v) {
    if (v === null || v === undefined) return null;
    const t = String(v).trim();
    return t ? t : null;
}

/** Checks an uploaded attachment (if any) and returns the shrunken picture, or null. */
async function readUpload(interaction) {
    const att = interaction.options.getAttachment('picture');
    if (!att) return null;
    try { return await processUpload(att); } catch (err) { throw new UserError(`Picture problem: ${err.message}`); }
}

async function checkImage(url) {
    if (!url || url === '-') return null;
    const v = await validateImageUrl(url);
    if (!v.ok) throw new UserError(`Image problem: ${v.error}`);
    return url;
}

/** The "Story" button under a profile (only when there is something on the second page). */
function storyButtons(character) {
    const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
    const b = (id, label) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(ButtonStyle.Secondary);
    const buttons = [b(`ui:w:s:${character.id}`, '📊 Stats'), b(`ui:w:o:${character.id}`, '🙋 Who plays them'), b(`ui:w:t:${character.id}`, '🏆 Title history')];
    if (character.lore || character.signatures || character.catchphrase) buttons.push(b(`prof:story:${character.id}`, 'Story & moves'));
    return [new ActionRowBuilder().addComponents(...buttons)];
}

module.exports = {
    data,
    storyButtons,

    async autocomplete(interaction) {
        const focused = interaction.options.getFocused();
        const sub = interaction.options.getSubcommand(false);
        // 3.15.1: one overall per superstar, so the overall search lists each superstar once
        return interaction.respond(await autocompleteCharacters(interaction, focused, { statuses: STATUS_BY_SUB[sub] || ['approved'], lucha: !['overall', 'give', 'picture'].includes(sub), claimed: sub === 'take' }));
    },

    async execute(interaction) {
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        if (sub === 'submit') {
            const name = interaction.options.getString('name').trim();
            const division = interaction.options.getString('division');
            if (!name) throw new UserError('Please give the character a name.');
            await assertNameFree(guildId, name);
            await interaction.deferReply({ flags: 64 });
            const upload = await readUpload(interaction);
            const imageUrl = upload ? null : await checkImage(interaction.options.getString('image_url'));

            const ownerId = await ensureUser(guildId, interaction.user.id);
            if (!(await canAddCharacter(guildId, ownerId))) {
                throw new UserError(`You already have ${MAX_CHARACTERS_PER_USER} characters (approved or pending). Ask an admin to retire one first.`);
            }
            const { rows } = await pool.query(
                `INSERT INTO characters (guild_id, owner_id, name, division, image_url, alignment, bio, finisher, entrance_theme, status, submitted_by)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'pending', $10) RETURNING id`,
                [guildId, ownerId, name, division, imageUrl, interaction.options.getString('alignment'), interaction.options.getString('bio'),
                    cleanText(interaction.options.getString('finisher')), require('../utils/storyUtils').themeCheck(cleanText(interaction.options.getString('entrance_theme'))), interaction.user.id]
            );
            if (upload) await pool.query(`UPDATE characters SET image_url = $1 WHERE id = $2`, [await saveCharacterImage(rows[0].id, upload), rows[0].id]);
            const picNote = (upload || imageUrl) ? await require('../modules/pictures').noteFor(rows[0].id).catch(() => null) : null; // 4.10
            await interaction.editReply({ content: `**${name}** was submitted for approval. An admin will review it.${picNote ? `\n${picNote.replace(' Or press ✂️ **Ask staff to cut it out** in 🙋 My wrestlers.', ' Once approved you can ask staff to cut it out in 🙋 My wrestlers.')}` : ''}` });
            await postPendingCard(interaction.guild, { type: 'character_submission', characterId: rows[0].id, requestedBy: interaction.user.id });
            return;
        }

        if (sub === 'assign') {
            requireAdmin(interaction, 'assign characters directly');
            const targetUser = interaction.options.getUser('user');
            if (targetUser.bot) throw new UserError('Bots can\'t own characters.');
            const name = interaction.options.getString('name').trim();
            await assertNameFree(guildId, name);
            await interaction.deferReply();
            const upload = await readUpload(interaction);
            const imageUrl = upload ? null : await checkImage(interaction.options.getString('image_url'));
            const ownerId = await ensureUser(guildId, targetUser.id);
            const division = interaction.options.getString('division');
            const lucha = interaction.options.getString('slot') === 'luchaderpy'; // 3.15
            const L = require('../utils/lucha');
            if (lucha && division !== 'mens') throw new UserError('Only Men\'s superstars can be used in 🟣 LuchaDerpy. Pick the Men\'s division (or the normal slot).');
            if (lucha) await L.requireLuchaRoom(guildId, ownerId, targetUser.id);
            else if (!(await canAddCharacter(guildId, ownerId))) throw new UserError(`<@${targetUser.id}> already has ${MAX_CHARACTERS_PER_USER} characters.`);
            // 🟣: the Men's superstar is made open, and its 🟣 version goes to the player
            const menOwner = lucha ? await require('../utils/unclaim').placeholderUserId(guildId, interaction.client.user.id) : ownerId;
            const { rows: made } = await pool.query(
                `INSERT INTO characters (guild_id, owner_id, name, division, image_url, alignment, bio, finisher, entrance_theme, status, submitted_by, approved_by, approved_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'approved', $10, $10, now()) RETURNING id`,
                [guildId, menOwner, name, division, imageUrl, interaction.options.getString('alignment'), interaction.options.getString('bio'),
                    cleanText(interaction.options.getString('finisher')), require('../utils/storyUtils').themeCheck(cleanText(interaction.options.getString('entrance_theme'))), interaction.user.id]
            );
            if (upload) await pool.query(`UPDATE characters SET image_url = $1 WHERE id = $2`, [await saveCharacterImage(made[0].id, upload), made[0].id]);
            if (lucha) {
                const l = await L.ensureLucha(guildId, made[0].id, menOwner);
                await pool.query(`UPDATE characters SET owner_id = $1 WHERE id = $2`, [ownerId, l.id]);
            }
            await logAudit(guildId, interaction.user.id, 'character_assigned', { name, owner: targetUser.id, division: lucha ? 'luchaderpy' : division });
            return interaction.editReply({ content: lucha
                ? `Assigned 🟣 **${name}** (LuchaDerpy slot) to <@${targetUser.id}>. **${name}** is also on the Men's roster now, marked 🟣.`
                : `Assigned **${name}** (${DIVISION_LABELS[division]}) to <@${targetUser.id}>.`, allowedMentions: NO_MENTIONS });
        }

        if (sub === 'overall') {
            // 3.13.2: quick way for staff to set/change an overall (also: 🛠 Staff on the wrestler → 🔢 Set overall)
            requireAdmin(interaction, 'set overall ratings');
            let character = await requireCharacter(guildId, interaction.options.getString('character'), { statuses: ['approved', 'retired'] });
            if (character.division === 'luchaderpy' && character.base_character_id) character = await requireCharacter(guildId, character.base_character_id, { statuses: ['approved', 'retired'] });
            const n = interaction.options.getInteger('overall') || null;
            const before = character.overall;
            // 3.15.1: one overall per superstar: the 🟣 LuchaDerpy version always gets the same one
            await pool.query(`UPDATE characters SET overall = $3 WHERE guild_id = $2 AND (id = $1 OR base_character_id = $1)`, [character.id, guildId, n]);
            await logAudit(guildId, interaction.user.id, 'character_overall', { character: Number(character.id), overall: n, before });
            return respond(interaction, {
                content: n ? `🔢 **${character.name}** is now **${n} Overall**${before ? ` (was ${before})` : ''}. The roster channel updates in a few seconds.` : `🔢 Removed **${character.name}**'s overall.`,
                flags: 64, allowedMentions: NO_MENTIONS
            });
        }

        if (sub === 'open') {
            // 3.12: characters with no player yet; members ask for them with 🙋 Request a character
            requireAdmin(interaction, 'add open characters');
            const names = [...new Set(interaction.options.getString('name').split(',').map((n) => n.trim().replace(/\s+/g, ' ')).filter(Boolean))];
            if (!names.length) throw new UserError('Type at least one name.');
            if (names.length > 25) throw new UserError('Add at most 25 names at a time.');
            const tooLong = names.find((n) => n.length > 40);
            if (tooLong) throw new UserError(`**${tooLong.slice(0, 50)}…** is too long (40 characters max).`);
            const division = interaction.options.getString('division');
            const one = names.length === 1;
            await interaction.deferReply({ flags: 64 });
            const upload = one ? await readUpload(interaction) : null;
            const holder = await require('../utils/unclaim').placeholderUserId(guildId, interaction.client.user.id);
            const added = [], skipped = [];
            for (const name of names) {
                try { await assertNameFree(guildId, name); } catch (e) { if (!(e instanceof UserError)) throw e; skipped.push(name); continue; }
                const { rows: made } = await pool.query(
                    `INSERT INTO characters (guild_id, owner_id, name, division, finisher, overall, status, submitted_by, approved_by, approved_at)
                     VALUES ($1, $2, $3, $4, $5, $6, 'approved', $7, $7, now()) RETURNING id`,
                    [guildId, holder, name, division, one ? cleanText(interaction.options.getString('finisher')) : null, one ? interaction.options.getInteger('overall') : null, interaction.user.id]);
                if (upload) await pool.query(`UPDATE characters SET image_url = $1 WHERE id = $2`, [await saveCharacterImage(made[0].id, upload), made[0].id]);
                added.push(name);
            }
            if (added.length) await logAudit(guildId, interaction.user.id, 'character_open_added', { names: added, division });
            const lines = [];
            if (added.length) lines.push(`⚪ Added **${added.length}** open ${DIVISION_LABELS[division]} character${added.length === 1 ? '' : 's'}: ${added.map((n) => `**${n}**`).join(', ')}.`, 'Members can ask for them with 🙋 **Request a character** (roster channel, menu post or 🙋 My Wrestlers). The roster channel updates in a few seconds.');
            if (skipped.length) lines.push(`⚠️ Skipped (that name is already taken): ${skipped.map((n) => `**${n}**`).join(', ')}.`);
            return interaction.editReply({ content: lines.join('\n'), allowedMentions: NO_MENTIONS });
        }

        if (sub === 'list') {
            const targetUser = interaction.options.getUser('user') || interaction.user;
            const ownerId = await ensureUser(guildId, targetUser.id);
            const { rows } = await pool.query(
                `SELECT id, name, division, status, alignment FROM characters
                 WHERE guild_id = $1 AND owner_id = $2 AND status <> 'denied' ORDER BY status, name`, [guildId, ownerId]);
            if (!rows.length) return respond(interaction, { content: `<@${targetUser.id}> has no characters yet.`, flags: 64, allowedMentions: NO_MENTIONS });
            const lines = [];
            for (const r of rows) {
                const s = await characterSummary(r.id);
                const held = await getTitlesHeldByCharacter(r.id);
                lines.push(`**${r.name}** — ${DIVISION_LABELS[r.division]}${r.alignment ? ` · ${r.alignment}` : ''}${r.status !== 'approved' ? ` _(${r.status})_` : ''}\n` +
                    `${s.wins}-${s.losses}${s.draws ? `-${s.draws}` : ''}${held.length ? `  ·  🏆 ${held.map((h) => h.name).join(', ')}` : ''}`);
            }
            const embed = new EmbedBuilder().setTitle(`${targetUser.displayName || targetUser.username}'s Characters`)
                .setColor(0xC0392B).setDescription(lines.join('\n\n')).setFooter({ text: `${rows.filter((r) => ['approved', 'pending'].includes(r.status)).length}/${MAX_CHARACTERS_PER_USER} slots used` });
            return respond(interaction, { embeds: [embed] });
        }

        if (sub === 'profile') {
            const character = await requireCharacter(guildId, interaction.options.getString('character'), { statuses: ['approved', 'retired'] });
            await interaction.deferReply();
            // 4.8.2: the profile IS the trading card now (front first, anyone can flip it)
            const msg = await require('../utils/tradingCards').cardMessage(interaction.guild, character, { side: 'front', pub: true });
            const contractLine = await require('../utils/contractUtils').profileLine(character).catch(() => null);
            return interaction.editReply({ ...msg, content: [msg.content, contractLine].filter(Boolean).join('\n'), components: [...msg.components, ...storyButtons(character)] });
        }

        if (sub === 'story') {
            const character = await requireCharacter(guildId, interaction.options.getString('character'), { statuses: ['approved', 'retired', 'pending'] });
            const mine = character.owner_discord_id === interaction.user.id;
            if (!mine && !isAdmin(interaction)) throw new UserError('You can only edit the story of your own characters (admins can edit anyone\'s).');
            const updates = []; const params = []; const changed = [];
            const set = (col, raw, label) => {
                if (raw === null) return;
                const v = raw.trim() === '-' ? null : cleanText(raw);
                params.push(v); updates.push(`${col} = $${params.length}`); changed.push(v ? label : `${label} cleared`);
            };
            set('signatures', interaction.options.getString('signatures'), 'signatures');
            set('catchphrase', interaction.options.getString('catchphrase'), 'catchphrase');
            set('finisher', interaction.options.getString('finisher'), 'finisher');
            set('lore', interaction.options.getString('story'), 'story');
            if (!updates.length) throw new UserError('Nothing to change: fill in at least one option (signatures, catchphrase, finisher or story).');
            params.push(character.id);
            await pool.query(`UPDATE characters SET ${updates.join(', ')} WHERE id = $${params.length}`, params);
            if (character.division === 'mens') await require('../utils/lucha').syncFromBase(character.id, character); // 3.15: the 🟣 version follows
            if (!mine) await logAudit(guildId, interaction.user.id, 'character_edited', { id: character.id, changed });
            return respond(interaction, { content: `Updated **${character.name}**: ${changed.join(', ')}. See it with \`/character profile\`.`, flags: 64 });
        }

        if (sub === 'edit') {
            const character = await requireCharacter(guildId, interaction.options.getString('character'));
            const mine = character.owner_discord_id === interaction.user.id;
            if (!mine && !isAdmin(interaction)) throw new UserError('You can only edit your own characters (admins can edit anyone\'s).');
            await interaction.deferReply({ flags: 64 });

            const updates = []; const params = []; const changed = [];
            const set = (col, val, label) => { params.push(val); updates.push(`${col} = $${params.length}`); changed.push(label); };
            const name = interaction.options.getString('name');
            if (name !== null && character.division === 'luchaderpy') throw new UserError(`A 🟣 LuchaDerpy character always has its superstar's name. Rename the Men's **${character.name}** instead.`);
            if (name !== null) { if (!name.trim()) throw new UserError('Name can\'t be empty.'); await assertNameFree(guildId, name.trim(), character.id); set('name', name.trim(), 'name'); }
            const upload = await readUpload(interaction);
            const img = interaction.options.getString('image_url');
            if (upload) { set('image_url', await saveCharacterImage(character.id, upload), 'picture'); }
            else if (img !== null) { set('image_url', await checkImage(img), img === '-' ? 'art removed' : 'art'); await deleteCharacterImage(character.id); }
            const align = interaction.options.getString('alignment');
            if (align !== null) set('alignment', align, 'alignment');
            const bio = interaction.options.getString('bio');
            if (bio !== null) set('bio', bio === '-' ? null : bio, 'bio');
            const finisher = interaction.options.getString('finisher');
            if (finisher !== null) set('finisher', finisher === '-' ? null : cleanText(finisher), 'finisher');
            const theme = interaction.options.getString('entrance_theme');
            if (theme !== null) set('entrance_theme', theme === '-' ? null : require('../utils/storyUtils').themeCheck(cleanText(theme)), 'entrance theme'); // 4.4: links only from YouTube or Spotify
            if (!updates.length) throw new UserError('Nothing to change: fill in at least one option (name, picture, image_url, alignment, bio, finisher or entrance_theme).');
            params.push(character.id);
            await pool.query(`UPDATE characters SET ${updates.join(', ')} WHERE id = $${params.length}`, params);
            if (character.division === 'mens') await require('../utils/lucha').syncFromBase(character.id, character); // 3.15: the 🟣 version follows
            if (!mine) await logAudit(guildId, interaction.user.id, 'character_edited', { id: character.id, changed });
            const picNote = changed.some((x) => x === 'picture' || x === 'art') ? await require('../modules/pictures').noteFor(character.id).catch(() => null) : null; // 4.10
            return interaction.editReply({ content: `Updated **${name?.trim() || character.name}**: ${changed.join(', ')}.${picNote ? `\n${picNote}` : ''}` });
        }

        if (sub === 'picture') {
            let character = await requireCharacter(guildId, interaction.options.getString('character'), { statuses: ['approved', 'retired', 'pending'] });
            // 3.18.2: one picture per superstar: a 🟣 LuchaDerpy version always shows its Men's superstar's picture
            if (character.division === 'luchaderpy' && character.base_character_id) character = await requireCharacter(guildId, character.base_character_id, { statuses: ['approved', 'retired', 'pending'] });
            const other = await require('../utils/lucha').otherHalf(character);
            const mine = character.owner_discord_id === interaction.user.id || (other && !other.unclaimed && other.owner_discord_id === interaction.user.id);
            if (!mine && !isAdmin(interaction)) throw new UserError('You can only change the picture of your own characters (admins can change anyone\'s).');
            await interaction.deferReply({ flags: 64 });
            const upload = await readUpload(interaction);
            await pool.query(`UPDATE characters SET image_url = $1 WHERE guild_id = $3 AND (id = $2 OR base_character_id = $2)`, [await saveCharacterImage(character.id, upload), character.id, guildId]);
            if (!mine) await logAudit(guildId, interaction.user.id, 'character_edited', { id: character.id, changed: ['picture'] });
            const picNote = await require('../modules/pictures').noteFor(character.id).catch(() => null); // 4.10
            return interaction.editReply({ content: `Updated the picture for **${character.name}**. See it with \`/character profile\`.${picNote ? `\n${picNote}` : ''}` });
        }

        if (sub === 'retire') {
            requireAdmin(interaction, 'retire characters');
            const character = await requireCharacter(guildId, interaction.options.getString('character'), { statuses: ['approved'] });
            const held = await pool.query(
                `SELECT t.name FROM title_reigns tr JOIN titles t ON t.id = tr.title_id
                 WHERE tr.lost_date IS NULL AND ((tr.team_id IS NULL AND tr.character_id = $1)
                   OR EXISTS (SELECT 1 FROM title_reign_members m WHERE m.reign_id = tr.id AND m.character_id = $1))`, [character.id]);
            if (held.rows.length) {
                throw new UserError(`**${character.name}** currently holds the ${held.rows.map((r) => `**${r.name}**`).join(', ')}. Vacate it first with \`/title manage\`.`);
            }
            const teams = await withTransaction(async (client) => {
                await client.query(`UPDATE characters SET status = 'retired', retired_at = now() WHERE id = $1`, [character.id]);
                await client.query(`UPDATE contenders SET status = 'revoked', resolved_at = now() WHERE character_id = $1 AND status = 'active'`, [character.id]);
                const { rows: mem } = await client.query(
                    `UPDATE team_members SET left_at = now() WHERE character_id = $1 AND left_at IS NULL RETURNING team_id`, [character.id]);
                const disbanded = [];
                for (const { team_id } of mem) {
                    const { rows } = await client.query(`SELECT COUNT(*)::int AS n FROM team_members WHERE team_id = $1 AND left_at IS NULL`, [team_id]);
                    if (rows[0].n < 2) {
                        await client.query(`UPDATE team_members SET left_at = now() WHERE team_id = $1 AND left_at IS NULL`, [team_id]);
                        const { rows: t } = await client.query(`UPDATE teams SET status = 'disbanded', disbanded_at = now() WHERE id = $1 RETURNING name`, [team_id]);
                        await client.query(`UPDATE contenders SET status = 'revoked', resolved_at = now() WHERE team_id = $1 AND status = 'active'`, [team_id]);
                        disbanded.push(t[0].name);
                    }
                }
                return { left: mem.length, disbanded };
            });
            await logAudit(guildId, interaction.user.id, 'character_retired', { id: character.id, name: character.name });
            let msg = `Retired **${character.name}**. Their stats and history are kept, and the owner has a free slot.`;
            if (teams.left) msg += `\nThey were removed from ${teams.left} team(s).`;
            if (teams.disbanded.length) msg += ` Disbanded because it dropped below 2 members: ${teams.disbanded.map((n) => `**${n}**`).join(', ')}.`;
            return respond(interaction, { content: msg, allowedMentions: NO_MENTIONS });
        }

        if (sub === 'restore') {
            requireAdmin(interaction, 'restore characters');
            const character = await requireCharacter(guildId, interaction.options.getString('character'), { statuses: ['retired'] });
            if (!(await canAddCharacter(guildId, character.owner_id))) {
                throw new UserError(`<@${character.owner_discord_id}> already has ${MAX_CHARACTERS_PER_USER} characters. Retire or transfer one first.`);
            }
            await pool.query(`UPDATE characters SET status = 'approved', retired_at = NULL WHERE id = $1`, [character.id]);
            await logAudit(guildId, interaction.user.id, 'character_restored', { id: character.id, name: character.name });
            return respond(interaction, { content: `**${character.name}** is back (owner: <@${character.owner_discord_id}>).`, allowedMentions: NO_MENTIONS });
        }

        if (sub === 'remove') {
            requireAdmin(interaction, 'delete characters');
            const character = await requireCharacter(guildId, interaction.options.getString('character'));
            const { rows } = await pool.query(
                `SELECT (SELECT COUNT(*) FROM match_participants WHERE character_id = $1)::int AS matches,
                        (SELECT COUNT(*) FROM title_reigns WHERE character_id = $1)::int
                          + (SELECT COUNT(*) FROM title_reign_members WHERE character_id = $1)::int AS reigns,
                        (SELECT COUNT(*) FROM contenders WHERE character_id = $1)::int AS contenders,
                        (SELECT COUNT(*) FROM team_members WHERE character_id = $1)::int AS teams`, [character.id]);
            const { matches, reigns, contenders, teams } = rows[0];
            const luchaRow = await require('../utils/lucha').luchaOf(character.id); // 3.15: its 🟣 version goes with it
            if (luchaRow) {
                const { rows: lh } = await pool.query(`SELECT (SELECT COUNT(*) FROM match_participants WHERE character_id = $1)::int + (SELECT COUNT(*) FROM title_reigns WHERE character_id = $1)::int AS n`, [luchaRow.id]);
                if (lh[0].n) throw new UserError(`**${character.name}**'s 🟣 LuchaDerpy version has history, so deleting would break stats. Retire them instead.`);
                if (!luchaRow.unclaimed) throw new UserError(`**${character.name}** is <@${luchaRow.owner_discord_id}>'s 🟣 LuchaDerpy character. Take it off them first.`);
            }
            if (matches || reigns || contenders || teams) {
                const bits = [];
                if (matches) bits.push(`${matches} match${matches > 1 ? 'es' : ''}`);
                if (reigns) bits.push(`${reigns} title reign record${reigns > 1 ? 's' : ''}`);
                if (contenders) bits.push(`${contenders} #1 contender record${contenders > 1 ? 's' : ''}`);
                if (teams) bits.push(`${teams} team membership${teams > 1 ? 's' : ''}`);
                throw new UserError(`**${character.name}** has history (${bits.join(', ')}), so deleting would break stats. Use 🛠 Staff on the wrestler (\`/whois\`) to hide them, or 🛠 Staff on the wrestler (\`/whois\`) to give them to the right owner.`);
            }
            await withTransaction(async (client) => {
                await client.query(`DELETE FROM pending_requests WHERE character_id = $1 OR challenger_character_id = $1 OR character_id IN (SELECT id FROM characters WHERE base_character_id = $1) OR challenger_character_id IN (SELECT id FROM characters WHERE base_character_id = $1)`, [character.id]);
                await client.query(`DELETE FROM signup_entries WHERE character_id IN (SELECT id FROM characters WHERE base_character_id = $1)`, [character.id]);
                await client.query(`DELETE FROM characters WHERE id = $1 AND guild_id = $2`, [character.id, guildId]);
            });
            await logAudit(guildId, interaction.user.id, 'character_removed', { name: character.name, owner: character.owner_discord_id });
            return respond(interaction, { content: `Deleted **${character.name}** (was owned by <@${character.owner_discord_id}>).`, allowedMentions: NO_MENTIONS });
        }

        if (sub === 'swap-division') {
            requireAdmin(interaction, 'change divisions');
            const character = await requireCharacter(guildId, interaction.options.getString('character'), { statuses: ['approved', 'retired'] });
            const to = interaction.options.getString('division');
            if (character.division === to) throw new UserError(`**${character.name}** is already in ${DIVISION_LABELS[to]}.`);
            // 3.15: LuchaDerpy characters are always tied to their Men's superstar
            if (character.division === 'luchaderpy' || to === 'luchaderpy') throw new UserError('LuchaDerpy characters can\'t change division. To use a Men\'s superstar in LuchaDerpy, give it to a player\'s 🟣 LuchaDerpy slot (🛠 Staff on the wrestler → Give to a player).');
            if (await require('../utils/lucha').luchaOf(character.id)) throw new UserError(`**${character.name}** has a 🟣 LuchaDerpy version, so they stay on the Men's roster.`);
            const plan = await divSwap.swapPlan(guildId, character);
            if (!divSwap.hasConflicts(plan)) {
                await divSwap.swapDivision(interaction.client, guildId, character, to, interaction.user.id);
                return respond(interaction, { content: `**${character.name}** moved from ${DIVISION_LABELS[character.division]} to **${DIVISION_LABELS[to]}**. Their record and history came with them.`, allowedMentions: NO_MENTIONS });
            }
            const embed = new EmbedBuilder().setColor(0xe67e22).setTitle(`Move ${character.name} to ${DIVISION_LABELS[to]}?`)
                .setDescription(`Currently ${DIVISION_LABELS[character.division]}. Heads up:\n\n${divSwap.describeSwap(plan, to).join('\n')}`);
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`divswap:${character.id}:${to}:ok`).setLabel('Move anyway').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId(`divswap:${character.id}:${to}:no`).setLabel('Cancel').setStyle(ButtonStyle.Secondary));
            return respond(interaction, { embeds: [embed], components: [row], allowedMentions: NO_MENTIONS });
        }

        if (sub === 'unclaim' || sub === 'take') {
            requireAdmin(interaction, 'unclaim characters');
            const character = await requireCharacter(guildId, interaction.options.getString('character'), { statuses: ['approved', 'retired'] });
            if (character.unclaimed) throw new UserError(`**${character.name}** is already unclaimed. Give them to someone with 🛠 Staff on the wrestler (\`/whois\`).`);
            const plan = await unclaim.unclaimPlan(guildId, character);
            if (!unclaim.hasConflicts(plan)) {
                await unclaim.unclaimCharacter(interaction.client, guildId, character, interaction.user.id, interaction.client.user.id);
                if (sub === 'take') return respond(interaction, { content: `Took ${character.division === 'luchaderpy' ? '🟣 ' : ''}**${character.name}**${character.division === 'luchaderpy' ? ' (LuchaDerpy)' : ''} off <@${character.owner_discord_id}>. It's ⚪ open now. Give it to someone with \`/character give\`.`, allowedMentions: NO_MENTIONS });
                return respond(interaction, { content: `**${character.name}** was taken off <@${character.owner_discord_id}> and is now **unclaimed**. They keep their name, picture and history, but can't be booked until you give them to a player with 🛠 Staff on the wrestler (\`/whois\`).`, allowedMentions: NO_MENTIONS });
            }
            const embed = new EmbedBuilder().setColor(0xe67e22).setTitle(`Unclaim ${character.name}?`)
                .setDescription(`This will take **${character.name}** off <@${character.owner_discord_id}>. Heads up:\n\n${unclaim.describePlan(character, plan).join('\n')}`);
            const row = new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId(`charunclaim:${character.id}:ok`).setLabel('Unclaim anyway').setStyle(ButtonStyle.Danger),
                new ButtonBuilder().setCustomId(`charunclaim:${character.id}:no`).setLabel('Cancel').setStyle(ButtonStyle.Secondary));
            return respond(interaction, { embeds: [embed], components: [row], allowedMentions: NO_MENTIONS });
        }

        if (sub === 'transfer' || sub === 'give') {
            requireAdmin(interaction, 'transfer characters');
            const newOwnerUser = interaction.options.getUser(sub === 'give' ? 'player' : 'new_owner');
            if (newOwnerUser.bot) throw new UserError('Bots can\'t own characters.');
            let character = await requireCharacter(guildId, interaction.options.getString('character'));
            // 3.15: a Men's superstar can go to the player's 🟢 normal slot or their 🟣 LuchaDerpy slot
            const L = require('../utils/lucha');
            const slot = interaction.options.getString('slot');
            if (sub === 'give' && !slot && ['mens', 'luchaderpy'].includes(character.division)) {
                // 3.15.2: no slot picked → ask with buttons
                const { btn, row } = require('../utils/panelKit');
                const { ButtonStyle } = require('discord.js');
                const menId = L.isLucha(character) ? character.base_character_id : character.id;
                return respond(interaction, { content: `Give **${character.name}** to <@${newOwnerUser.id}> as their…`, flags: 64, allowedMentions: NO_MENTIONS,
                    components: [row(btn(`ui:ws:sl:${menId}:${newOwnerUser.id}:n`, '🟢 Normal Men\'s slot', ButtonStyle.Primary), btn(`ui:ws:sl:${menId}:${newOwnerUser.id}:l`, '🟣 LuchaDerpy slot', ButtonStyle.Primary))] });
            }
            if (sub === 'give' && slot === 'luchaderpy' && character.division !== 'mens' && !L.isLucha(character)) throw new UserError(`**${character.name}** is ${DIVISION_LABELS[character.division]}. Only Men's superstars can be used in 🟣 LuchaDerpy. Leave the slot empty.`);
            if (slot === 'luchaderpy' && !L.isLucha(character)) {
                if (character.division !== 'mens') throw new UserError(`**${character.name}** is ${DIVISION_LABELS[character.division]}. Only Men's superstars can be used in 🟣 LuchaDerpy.`);
                const holder = await require('../utils/unclaim').placeholderUserId(guildId, interaction.client.user.id);
                character = await requireCharacter(guildId, (await L.ensureLucha(guildId, character.id, holder)).id);
            } else if (slot === 'normal' && L.isLucha(character)) {
                character = await requireCharacter(guildId, character.base_character_id);
            }
            const newOwnerId = await ensureUser(guildId, newOwnerUser.id);
            if (String(character.owner_id) === String(newOwnerId)) throw new UserError(`<@${newOwnerUser.id}> already has **${character.name}**${L.isLucha(character) ? ' as 🟣 LuchaDerpy' : ''}.`);
            if (L.isLucha(character)) { if (['approved', 'pending'].includes(character.status)) await L.requireLuchaRoom(guildId, newOwnerId, newOwnerUser.id); }
            else if (['approved', 'pending'].includes(character.status) && !(await canAddCharacter(guildId, newOwnerId))) {
                throw new UserError(`<@${newOwnerUser.id}> already has ${MAX_CHARACTERS_PER_USER} characters. Retire or move one of theirs first.`);
            }
            await L.checkSuperstar(character, newOwnerUser.id);
            await pool.query(`UPDATE characters SET owner_id = $1 WHERE id = $2 AND guild_id = $3`, [newOwnerId, character.id, guildId]);
            await logAudit(guildId, interaction.user.id, 'character_transferred', { name: character.name, from: character.owner_discord_id, to: newOwnerUser.id, division: character.division });
            const what = L.isLucha(character) ? `🟣 **${character.name}** (LuchaDerpy)` : `**${character.name}**`;
            return respond(interaction, { content: character.unclaimed ? `Gave ${what} to <@${newOwnerUser.id}>.` : `Moved ${what} from <@${character.owner_discord_id}> to <@${newOwnerUser.id}>.`, allowedMentions: NO_MENTIONS });
        }
    }
};
void reply; void DIVISION_THEME;

// 3.9: Discord lists submit, profile, picture and assign. Edit, story, retire, transfer… are buttons
// on the wrestler's screen (/whois or /fnlw → My Wrestlers); the old subcommands still work inside the bot.
require('../utils/slim').keepSubs(module.exports, { show: ['submit', 'profile', 'picture', 'assign', 'give', 'take', 'open', 'overall'],
    description: '🙋 Your wrestlers: submit, profile card, picture. Staff tools (retire, transfer, unclaim): /whois' });
