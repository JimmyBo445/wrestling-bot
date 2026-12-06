# Wrestling Bot 3.19.2

A Discord bot for running a fantasy wrestling promotion: characters, matches, tag teams,
#1 contenders, 13 championship titles in four divisions, stats, rankings and visual cards. Works in many
servers at once. Everything is saved permanently in Postgres.

## What it does

**Buttons (3.1):** `/fnlw` opens a home menu with a panel for every area (stats, standings, legacy, teams, tournaments, feuds, contracts, Hall of Fame, injuries, channels). Everyone can look; edit buttons only appear for admins and the staff role (and a wrestler's own player). Every result has ⭐ fan ratings and a 🛠 Staff button.

**Fewer typed commands (3.8–3.9):** most commands are one screen with buttons now. The old subcommands still exist inside the bot (the buttons run them), Discord just doesn't list them.

| Area | Commands (since 3.9 most things are buttons; add `show_everyone:True` to share a screen) |
|---|---|
| **Home** | `/fnlw` home menu · `/whois` who plays who · `/help` |
| **Characters** | `/character submit` `profile` `picture` `assign` (staff). Edit and story: `/fnlw` → 🙋 My Wrestlers. Retire, restore, move division, transfer, unclaim, delete: 🛠 Staff on a wrestler (`/whois`) |
| **Stats & boards** | `/stats wrestler:` (tabs: record, recent, opponents, badges, timeline, titles, head-to-head, tape) or `/stats player:` (🆚 compare) · `/standings board:` power, leaderboards, rankings, season, rivalries |
| **Championships** | `/championship` every title (🏅 Grand slam, 🎯 contenders, 🔁 rematches) · `/championship title:` one belt (history, defenses, lineage, records, ⚔️ challenge for it) |
| **Run belts** (staff) | `/title manage` (log match, contender, vacate, interim, unify, rematches, 📜 fix reigns and defenses with forms, ➕ add old reigns) · `/title belt-image` |
| **Legacy** | `/legacy` honor roll and votes (staff: 🎖 give, 🗳 open a vote, 🏷 award names) · `/legacy wrestler:` (staff: 🗑 take back). Vote posts have 🙋 Nominate, ▶️ Start voting, 🔒 Close |
| **Matches** | `/match report` (players) · `/match log` (staff). Edit / undo / rate: buttons under each result. PLEs: `/fnlw` → Results |
| **Match cards** (staff) | `/card view` (🧰 More tools: new, auto-build, match requests, schedule, upcoming, recap, MOTN vote, clear) · `/card add` |
| **Booking** | `/booking request` · `/booking signups` (🔎 Suggest opponents; staff: open, list, close, finish, add, remove) |
| **Teams & tournaments** | `/team create` · `/team view` · `/tournament create` · `/tournament view` (staff buttons on each screen) |
| **Story (4.4)** | `/staff` → 📂 More → 🎭 Story: 💥 angles, 🔄 turns, ⚖️ fines & suspensions, 💰 bounties, 🤕 injury storylines (opt-in), 🎞 Previously on…, 🏟 venues, 🎙 commentary, 🏆 Grand Slam · Card extras: 🎟 Extras on a card match · Members: `/fnlw` → 📂 More → 🎭 Storylines (📣 open challenges, bounty board) |
| **Trading cards (4.8)** | 🃏 on stats / profile / roster, or `@FNLW card Cody`: a front (design per division) and a stats back |
| **Ask @FNLW (4.7)** | ping the bot: `Miz fins`, `my matches`, `my stats`, `champions`, `Cody vs Seth`, `rules ladder`, `next PLE`, or any question for Lil Jimmy (information only) |
| **Graphics (4.6)** | `/dreammatch` any match or #ANDNEW / #ANDSTILL / #1 CONTENDER picture · TV-style show cards (🧰 Card tools → switch Classic/TV, 🖼 Missing pictures) · #ANDNEW / #ANDSTILL / #1 CONTENDER graphics · 🛠 Manage this belt → 🖼 Belt picture |
| **League (4.5)** | `/tournament create first_round:Round robin` · Momentum: `/fnlw` → 📂 More → 🎭 Storylines (🎤 Cut a promo, 📈 Hot list); staff: 🎭 Story → 📈 Momentum · `/staff` → 📂 More → 🎪 PLE planner |
| **Feuds & contracts** | `/feud` (`feud:` to open one) · `/contract` (`wrestler:` to open one; staff: 📨 offer, 💵 bonuses) |
| **Directory** | `/directory page:` roster list, roster cards, Hall of Fame, injury report |
| **Admin** | `/admin pending` · `/admin panel` (channels, rules, staff role, history channel, newsletter, staff report, monthly awards, audit log, settings, backups, 📌 menu post, 📈 bot usage) · `/admin data` (spreadsheet import) |
| **For members** | 📌 Menu post (buttons for everything, stays at the bottom of its channel) · 📨 My requests (see and cancel what's waiting for staff) |

### How the rules work
- **Stipulations & finishes**: optional on every match. They only decorate and record; they don't change who wins or the belts.
- **Rematch clause**: the champion who loses a belt is owed a rematch for N days (`/admin rematches`). It is used when that wrestler or team appears in the next title match for that belt.
- **Title deadlines** (`/admin deadlines`): `defense_days` only warns the staff channel; `vacate_days` vacates a belt when the champion has not wrestled any match for that many days. Both are off until you set them.
- **Tournaments**: singles only. Log the real matches with `/match log-singles` (or any command that logs a singles match) and the bracket advances; use `/tournament advance` for walkovers. Staff can fix a running bracket with ✏️ Edit bracket on the tournament screen: replace a wrestler, swap two spots, undo a result or change who advanced.
- **Match cards**: one show card per brand (RAW or SmackDown). Each match is filed under its division automatically (everyone in a match must share a division), numbering restarts per division, up to 15 matches per division. ⚡ Auto-build (`/card view` → 🧰 More tools) books every division at once; `/card add` lets you pick every wrestler yourself (for tag matches list Team 1 first, then Team 2). `/card view` has Preview, Post here (one picture per division with the wrestlers pinged underneath) and Edit/Move/Remove/Tape buttons. A wrestler is normally in one match per card; booking them twice asks first with a ✅ Book anyway button. A card match can be a #1 contender match (`contender_for`): the winner becomes #1 contender when it's logged. Auto-build books a #1 contender match for a belt that has no contender. Cards are plans only: log the real result with `/match` afterwards.
- **Characters**: max 4 per player (approved + pending). Players submit, admins approve (`/admin pending` `set-monthly-channel` `monthly-awards` `backup` `milestones` or the buttons in the approval channel). Admins can assign directly.
- **Matches** are logged by admins (no randomness). Singles, tag 2v2/3v3, triple threat, fatal 4-way, 5-way, 6-man (3v3) and 8-man (4v4). Draws and no contests are allowed and don't break a streak.
- **Award votes**: `/legacy vote-open` → `nominate` → `vote-start` → `vote-close`. Secret votes; only the winner is announced and they get the Legacy accolade.
- **PLEs**: `/match log ple:` or `/match ple event:WrestleMania` after the show. History and records note it; a Money in the Bank or Royal Rumble win at a PLE gives the Legacy accolade by itself.
- **Power rankings**: `/standings power`, and posted every Monday in `/admin panel` → 📺 Channels.
- **Legacy**: `/legacy award` gives Money in the Bank, Royal Rumble (per division), Face of FNLW MVP or a year-end award; they show as gold badges on cards and are announced in the Legacy channel (`/admin panel` → 📺 Channels). `/legacy list` is the honor roll.
- **Record book**: `/championship records` (or 📚 Records on a belt panel): longest and shortest reign, most defenses, most reigns.
- **Home menu**: `/fnlw` opens a private menu: 4 big buttons (🏆 Champions · 📅 This week's card · 📊 Results · 🙋 My wrestlers) and a 📂 More menu for everything else. Staff also get 🛠 Staff (or `/staff`): 📥 Waiting on you · 📅 Build a card · 🏆 Titles · 👥 Teams, plus a menu with every other staff tool. Every screen has a 💡 tip saying what it's for.
- **Staff role**: `/admin staff-role role:@Staff` lets that role use the admin tools without the Manage Server permission.
- **Who plays who**: `/whois character:` shows the player behind a wrestler and all of that player's wrestlers (division, record, belts, team). `/whois player:@someone` lists one player's wrestlers. `/directory list` is the whole roster as a text list (wrestlers A to Z per division, or `sort: Grouped by player`); `/directory roster` still flips through the profile pictures.
- **Championship history channel**: `/admin history channel:#history` posts every title's full lineage there ("3x @player", reign, defenses, dates) and keeps it up to date by itself after every title change. `auto:off` makes it wait until you run `/admin history`. Old history can be loaded from a spreadsheet with `/admin import what:Title history`.
- **Title match**: add the `title` option to any log command (or use `/title match`). The bot checks the division, that the champion is in the match, and updates the reign (new champion, defense, or vacant title won). Draws/no contests leave the belt where it is.
- **#1 contender match**: add `contender_for`. The winner becomes #1 contender. A contender's shot is used up when they take part in a title match for that belt.
- **Registered teams**: tag titles belong to registered teams. When the exact wrestlers of a team are booked on one side of a tag match, the match counts for the team. Removing a member or disbanding a team that holds a belt vacates it.
- **Cooldown**: only regular singles matches (not title, contender or tag). Default 24 hours between the same two players; change with `/admin set-cooldown`, or override one booking with `override_cooldown: true`.
- **Win streaks**: at every multiple of the streak threshold (default 3), a prompt appears for admins to pick the title. Win streaks for registered teams use the tag titles.
- **Undo**: `/match undo` deletes a match and reverses what it did. For title matches only the newest title match for that belt can be undone.

## AI features (3.22)
Everything the AI writes is a **draft** that staff check first (✅ Post, 🔄 Try again, 🔁 other voice, ✏️ Edit, ✖ Skip).
- **👔 Lil Jimmy**, the GM: staff type what to announce and he says it his way. Automatic drafts (each can be turned off): a card was posted, a title changed hands or a big upset, every match of a show is logged (a discussion question), Wrestler of the Week on Mondays.
- **🚨 Breaking News**: the same, as a sports-network alert.
- **🗞 Catch me up** (Home, everyone): a private summary of the last day, week or month. 5 a day per player; one summary is shared for 30 minutes.
- **📜 League lore**: history every AI character knows (legends, famous teams, running jokes).
- **💵 Budget**: a monthly cap ($15 by default). When it's used, the AI rests until the 1st; the rest of the bot keeps working.
- **🎤 Jimmy Jefferson interviews and 🎟 contract signings** (staff send them; players answer within 30 minutes in the promo channel), **📱 social posts** with callouts (🙋 My Wrestlers → 📱 Post), **📰 The Dirtsheets** (daily 7pm draft, plant rumors), **📬 Lil Jimmy's mailbag** (Home → 📬 Ask Lil Jimmy).
- **4.0:** **🤖 `/liljimmy`** (staff AI assistant in its own channel: ask about the league or have it do things, with a ✅ confirm), **🔥 Storylines**, feud alerts, **🏢 Lil Jimmy's office** (player tips for the Dirtsheets), **🎬 Backstage segments**, **📺 FNLW Weekly**, **🏆 Title shot candidates**, **📢 Team statements**.
- **4.2:** `/liljimmy` can do anything the bot can: any command, any button (it looks around in a preview mode that can't change anything), read-only league data questions, reading/posting/editing/deleting messages, and registering teams people posted in a channel. Every change still waits for a staff ✅.
Settings: 🛠 Staff → 🤖 AI & Lil Jimmy → ⚙️ Settings & channels. Drafts go to the staff channel (📺 Channels → Staff reminders & bot alerts).

## Setup (first time)

1. **Discord**: https://discord.com/developers/applications → New Application. Bot tab: copy the token (`DISCORD_TOKEN`) and turn on **Server Members Intent**. General Information: copy the Application ID (`CLIENT_ID`). OAuth2 → URL Generator: scopes `bot` + `applications.commands`; permissions Send Messages, Embed Links, Attach Files, Read Message History → open the link to add the bot to your server.
2. **GitHub**: put this folder in a GitHub repository. The included `.gitignore` keeps your secrets and `node_modules` out.
3. **Railway**: New Project → Deploy from GitHub repo. Add a **PostgreSQL** service. On the bot service, Variables: `DISCORD_TOKEN`, `CLIENT_ID`, and `DATABASE_URL` = a Reference to the Postgres service's `DATABASE_URL`.
4. That's it. On startup the bot creates/updates its own tables and registers its slash commands.
5. In Discord: `/admin set-pending-channel` (where approval requests and win-streak prompts appear) and optionally `/admin set-matches-channel`.

## Updating later
See `UPDATE-GUIDE.md`. In short: copy the new files over the old folder, then `git add .`, `git commit`, `git push`. Railway redeploys and the bot upgrades itself.

## Settings (environment variables)
| Variable | Needed | What |
|---|---|---|
| `DISCORD_TOKEN` | yes | Bot token |
| `CLIENT_ID` | recommended | Application ID (falls back to the bot's own ID) |
| `DATABASE_URL` | yes | Postgres address |
| `GUILD_ID` | no | Your server ID: slash-command changes appear instantly in that server |
| `AUTO_DEPLOY_COMMANDS` | no | `false` stops registering commands at startup |
| `DATABASE_SSL` | no | `false` if the database refuses SSL |
| `ANTHROPIC_API_KEY` | for AI | Turns on the AI features (Lil Jimmy, Breaking News, Catch me up). From console.anthropic.com. |
| `AI_MODEL` | no | Which Claude model writes (default `claude-sonnet-5-5`; `claude-haiku-5-5` is cheaper) |

### Typed promos (optional)
By default, promos count for momentum when they're cut with 🎤 **Cut a promo**. If you also want promos people simply type in the promo channel to count:
1. Discord Developer Portal → your bot → **Bot** → switch on **Message Content Intent**.
2. On Railway, add the variable `MESSAGE_CONTENT` = `true` and redeploy.

Do step 1 first. If the variable is set but the intent is off, Discord won't let the bot log in. A typed promo counts for a player's only wrestler, or for the wrestler whose name the promo starts with.

## Manual fallbacks
`npm run migrate` applies database upgrades by hand; `npm run deploy` registers slash commands by hand. Both need `DATABASE_URL`/`DISCORD_TOKEN` in a local `.env` (use the database's **public** address on your own computer). You normally never need them.

## Title catalogue
Men's: World Heavyweight, United States, Intercontinental, Men's Tag Team. Women's: Women's World, Women's Intercontinental, Women's Tag Team. Custom: Prime Time Universal, Showtime, Customs Tag Team. Custom Women's: Golden Global Kingdom, Custom Women's Air Force, Custom Women's Tag Team.
