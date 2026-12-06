# Changelog

## 4.11.0 — Lil Jimmy gets a personality · /staffjimmy
- **`/liljimmy` is now `/staffjimmy`** (the staff assistant), so it isn't confused with pinging Lil Jimmy.
- **Lil Jimmy has favorites now, and admits it, but stays a fair GM:**
  - **🐐 GOATs:** Steve Jefferson, Juggernaut and Super Uso. Staff change them any time: `/staffjimmy add The Rock to Jimmy's GOATs`.
  - **⭐ Favorites:** picked from real stats (momentum, 3+ win streaks, new champions). The top two stay; the others rotate weekly. Staff can pin extras.
  - **🐶 Doghouse:** light kayfabe ribbing, **staff only** (`/staffjimmy put Seth in the doghouse for that promo`). Members can't change any of the lists.
  - He only brings up his favorites when someone asks.
  - **Fair where it counts:** records, titles and rules are the same answer for everyone; title shots, spots and characters get dodged for everyone (favorites too); still no predictions; favorites are about wrestlers, never the real players.
- **Goofy stuff:** fake sponsors (Big Jimmy's Discount Mattresses…), Kevin his imaginary intern, getting names a little wrong on purpose (facts always use the right name), a food obsession. Used now and then, not every answer.
- **Moods:** hyped right after a PLE or a busy week, grumpy on a dead week.
- **He remembers you:** what you asked him in the last 7 days ("you again? third Cody question this week"), and what he said recently, so his takes stay consistent (or he flip-flops on purpose). Chats are kept 14 days.
- **Smarter reading:** questions that just end in "card", "record", "rules" or "fins" ("did Penta and Bianca sign up for the SmackDown card") no longer get mistaken for a name lookup. Lil Jimmy can also check **who signed up** for the show.

## 4.10.2 — Full / current roster, smarter picture checks, odd questions
- **🟢 Current roster / 📚 Full roster:** a button on the roster list and on the roster card pages. Current shows only wrestlers somebody plays (as themselves or as their 🟣 LuchaDerpy version); Full shows everyone, unclaimed too. Also `/directory show:Current roster`.
- **Picture checks with @FNLW:** ask about one wrestler (`@FNLW does Cody have a background on his pic`), attach a picture (`@FNLW is this a render?`), ask about yours (`@FNLW is my picture a png`), or get the whole list. Answers say whether it's a clean see-through render, still has a background, or is missing.
- **Odd questions:** when a quick lookup can't make sense of a question (typos, slang, weird wording), Lil Jimmy reads the whole question instead of saying "I couldn't find…". He's also told to work out what people mean, and to check all his lookups before saying he doesn't know.

## 4.10.1 — Ask Lil Jimmy about pictures
- `@FNLW which pictures still have backgrounds` (or "who has no picture", "missing renders"…) answers right away with the picture check: every wrestler whose picture still has a background, and everyone with no picture, by division. Lil Jimmy can also use it when you ask in your own words.

## 4.10.0 — Welcome channel, picture helper, custom wrestler ideas, translation
- **👋 Welcome channel:** pick it in 🛠 Staff → 📺 Channels → 👋 Welcome new members. Lil Jimmy greets every new member there with how to get started and buttons for 🙋 Get a wrestler, 🆕 Make a custom wrestler and ❓ How it works. Questions go to <@1298849753689489423> or <@688219828384694336>. Their names show in the welcome, but they don't get pinged on every join. Only the new member is pinged.
- **✂️ Picture check:** the bot spots pictures that have a background (so the cards can't cut the wrestler out). After uploading one, the member sees a warning. In 🙋 My wrestlers they get **✂️ Ask staff to cut it out**, which sends the picture to the approval channel. Staff press **📤 Upload the cut-out**, upload the PNG right in the form, and the member gets a DM.
- **Staff list:** Card tools → 🖼 Missing pictures → **✂️ Pictures with a background** lists every wrestler whose picture isn't a clean cut-out.
- **🖼 Picture** in My wrestlers now lets you upload the file right in the form (no more `/character picture`).
- **📥 Picture:** a button on every trading card and roster page sends you the picture of that wrestler as a file to save.
- **🎨 Custom wrestler ideas:** press **🎨 Ideas from Lil Jimmy** on the 🆕 Make a custom wrestler screen (or `@FNLW make me a custom wrestler: a cursed 1920s magician`). He drafts a name, bio, finisher, signatures, hometown, catchphrase, entrance music style and 2K look. **🆕 Make this wrestler** opens the form already filled in, ready to change and send to staff.
- **🌐 Translation:** Lil Jimmy answers in the language you write to him in. Reply to any message with `@FNLW translate` (or `translate to Spanish`). Promos written in another language automatically get an **English version** for everyone else.

## 4.9.0 — @FNLW Guru, smarter + member actions
- **Follow-ups:** reply to any @FNLW answer to keep talking. Lil Jimmy remembers the thread (no need to ping again).
- **Shortcut buttons:** "how do I…" answers come with a button that opens the right screen (report a match, sign up, cut a promo, my wrestlers, and more).
- **`@FNLW what did I miss`:** catches you up since you were last around (1–30 days): your own wrestlers' matches and news first, then title changes and big results.
- **Tale of the tape:** `@FNLW Cody vs Seth` now comes with a red-vs-blue poster: overall, record, win %, streak, title reigns, current title, Legacy, finisher and head-to-head. Stats only, no predictions.
- **`@FNLW help me with a promo about Seth`:** a promo draft in your wrestler's voice using real records and history. It's only a draft. Post it yourself with 🎤 Cut a promo to earn momentum.
- **`@FNLW sign me up with Cody`:** signs your own wrestler up on the open sign-up (RAW/SmackDown or LuchaDerpy), same as the ✋ button.
- **`@FNLW request finishers for Cody: …`** (or signatures): goes to the staff approval channel with ✅/❌. Approving updates the wrestler, and the member gets a DM.
- **`@FNLW report this`** with a 2K result screenshot: Jimmy reads it, matches it to your booked match and asks you to confirm. Then it goes to staff like any report, with the screenshot as proof.
- Members still can't do staff things through @FNLW. Every action is limited to their own wrestlers and still needs staff approval where the buttons need it.

## 4.8.2 — The trading card is the profile
- The old character profile picture is replaced by the **trading card** everywhere: `/character profile`, the `/directory` roster pages and the 🖼 Card tab on a wrestler's stats.
- Roster pages: **🔄 Back / 🔄 Front** flips the card right on the page, **📣 Post it** shares it in the channel. Prev / Next / 🔤 jump / 🔍 find stay.
- `/character profile` shows the front (anyone can flip it), plus the 📊 Stats / 🙋 Who plays them / 🏆 Title history buttons as before.

## 4.8.1 — Trading card fixes + faster roster
- **Renders fill the card:** the wrestler now always reaches down to the name plate/logo instead of floating small in the middle (e.g. Abyss). The face only limits the size when it would get huge.
- **Better head-finding** when the face can't be detected (masks, face paint): something held up over the head (a bat, a belt) is no longer mistaken for the head. Every picture is checked again once.
- **One picture at a time:** the card shows the **front** whole (no more cropped side-by-side preview), with **🔄 Flip to the back** / **Flip to the front**. The posted copy can be flipped by anyone. `@FNLW card` works the same way.
- **Roster pages:** **🔤 Jump to a letter** menu and **🔍 Find a wrestler** (type part of a name) — no more pressing Next 194 times.

## 4.8.0 — 🃏 Trading cards
- Every wrestler has a **trading card**: a front and a back, posted as two pictures.
- **Each division has its own front design**: Men's = framed window with flames · Women's = chrome stars · Custom = neon light trails · Custom Women's = synthwave sunset · LuchaDerpy = old-school lucha libre poster. All with the FNLW logo, the division and a **set number** (e.g. 023/120, in the order wrestlers joined).
- **The back** has the stats: overall, face/heel, who plays them, record + win % + last 5, every title (with 2x/3x and tag team names, current ones in gold), Legacy and Hall of Fame, finisher and signatures, billed from / height & weight / debut / bio, rivals (most-faced, with the record against them) and big moments (longest reign, title defenses, PLE record, biggest win).
- **Where:** 🃏 Trading card on a wrestler's stats screen in `/fnlw`, under `/character profile`, on the `/directory` roster pages, or ping `@FNLW card Cody`.
- The button shows it to you first, with **📣 Post it in this channel** to show everyone. The ping posts it straight away.

## 4.7.3 — Lil Jimmy talks back
- Lil Jimmy can be a little R-rated now: crude jokes and some swearing now and then, and if someone cusses at him, he cusses right back (promo-style trash talk). Polite questions still get mostly clean answers.
- Hard limits stay: no slurs or insults about race, religion, gender, sexuality, disability or looks; nothing sexual or graphic; no threats; trash talk aims at the wrestler, not the real person.

## 4.7.2 — Lil Jimmy knows more
- **More league knowledge** when you ping @FNLW with a question: full title lineages, the record book (longest reigns, most defenses, most reigns), league leaders (most wins, best win %), active feuds, tag teams and factions, tournaments, Legacy and the Hall of Fame, recent storyline news (angles, turns, fines), open bounties and open challenges. All read-only, still nothing staff-only.
- **Off-topic questions too:** real wrestling history, sports, movies, games, food, "bear vs shark", random dumb stuff — Jimmy answers from general knowledge, in character. He keeps real WWE and FNLW apart.
- Still: never yes to requests (title shots, spots, characters), never mentions staff, no FNLW match predictions, PG-13, stays out of politics/religion.

## 4.7.1 — Belts on the match cards
- Title matches on the 📺 TV cards now show the **belt picture already uploaded for that title** (🛠 Manage this belt → 🖼 Belt picture, or `/title-extras belt-image`), in the middle between the two sides. In 3-way and bigger matches it sits just above the match name.
- `/dreammatch match` shows it too when you pick a real title.
- Titles with no picture look the same as before (gold title name in the band).

## 4.7.0 — Ask @FNLW
Ping the bot with a question and it answers. **Information only**: talking to the bot can never change anything, for anyone (staff included). Bookings, titles, requests and every staff action stay on `/fnlw`, `/staff` and the commands, with their normal permission checks.
- `@FNLW Miz fins` (or `moves`, `sigs`): finisher, signatures, overall and who plays him.
- `@FNLW my matches`: your matches on the current cards. `@FNLW my stats` / `@FNLW stats Cody`: record, streak, current and past titles.
- `@FNLW who plays Gunther` · `@FNLW champions` · `@FNLW Cody vs Seth` (head-to-head, last meeting, feud) · `@FNLW next PLE` (countdown, qualifiers).
- `@FNLW rules ladder` / `@FNLW rules`: read straight from the **referee bot's rulebook** (same database), so `/rulebook` edits show up right away.
- `@FNLW help`: the list.
- Names are matched loosely: "the miz", "miz", "mizz" all work; if two wrestlers fit, it asks which one.
- **Anything else** is answered by **Lil Jimmy** in character, using only real league data and the rulebook. He can only look things up, and asking him for a title shot, a spot or a character gets a GM dodge ("the list is full", "we'll see") — never a yes.
- Never shown here: popularity, missed matches, switch counts or any other staff-only info. Replies never ping anyone.
- Limits: a few seconds between lookups and 20 seconds between Lil Jimmy questions per person (⏳ means wait). Lil Jimmy answers count toward the monthly AI budget; the lookups are free.
- Works without any extra Discord setting (bots can always read messages that ping them).

## 4.6.2 — Fix: black clothing glitching on renders
- Renders uploaded before 4.6 were saved on the bot's dark background. The new cards cut that background out again, but the match was too loose: black clothing touching the edge of the picture (like a black jacket) got cut out too and showed the card background through it.
- Now only the exact old background colour is removed (it's very dark and slightly blue; black clothing isn't), so jackets, gear and hair stay solid. Background trapped between an arm and the body is still cleared.
- Every picture's face position is checked again once with the new cut-out.
- Re-uploading a render as a see-through PNG (kept as-is since 4.6.0) avoids this completely.

## 4.6.1 — /dreammatch
- `/dreammatch match`: draw any match as a TV-card panel. Pick the show (RAW / SmackDown / LuchaDerpy), the match type (singles, tag 2v2 or 3v3, 2-on-1 handicap, triple threat, fatal 4-way, 5-way, 6-way), the wrestlers, and optionally a title, a stipulation and the gold MAIN EVENT tag.
- `/dreammatch andnew`, `andstill`, `contender`: the #ANDNEW / #ANDSTILL / #1 CONTENDER graphic for anyone and any title. Optional tag partner, team name, colours (including PLE white & gold) and event name.
- Wrestlers, titles and stipulations can be picked from the list **or typed**: anyone, even people who aren't on the roster (no picture → silhouette). Two wrestlers who are a registered team show as the team.
- Nothing is booked or recorded; it's just the picture. Anyone can use it. `private: True` shows it only to you.

## 4.6.0 — New show cards and title graphics
**📺 TV-style show cards (new default)**
- Every match in a division is in **one picture**, stacked as big TV-style panels: renders on each side, the FNLW + show logo in the middle (behind the wrestlers), the match name in a band, names along the bottom.
- RAW is red, SmackDown blue, LuchaDerpy purple. Renders stay full colour.
- Big cards just get taller (10 matches is one long picture). Wrestlers with no picture show as a silhouette.
- **Classic is still there:** 🧰 Card tools → 🗂 **Switch to Classic card** (and 📺 to switch back). Applies to posted cards and the "tonight's card" reminder. Recap pictures stay Classic.

**🙂 Renders are sized by face**
- The bot finds each wrestler's face (a small face finder that runs inside the bot, no outside service) and sizes every render so all faces are the same size and height, however the picture was cropped. It checks each picture once and remembers it.
- No face found (masks!) → it uses the top of the figure as the head.
- Tag partners stand a bit apart so nobody is hidden.

**🖼 Pictures**
- Uploaded renders with a see-through background now **stay see-through** (PNG, up to 1400 px). Older uploads that were flattened onto the dark background are cut out again automatically on the new cards.
- 🧰 Card tools → 🖼 **Missing pictures**: every approved wrestler with no picture, by division.

**🏆 #ANDNEW / #ANDSTILL / #1 CONTENDER graphics**
- The news posts now come with a big graphic: the winner's render, a fire burst, the belt, a chrome headline, the title and the name.
- Colours follow the show the match was on. On a PLE day (🎪 PLE planner date) it's **white & gold** with the PLE's name.
- 🛠 Manage this belt → 🖼 **Belt picture**: upload the real belt (a see-through PNG looks best). It's used on the graphic instead of the drawn gold plate. Type REMOVE in the same form to take it off. (Same picture as `/title-extras belt-image`.)

**Under the hood**
- New: `src/cards/tvCard.js`, `src/cards/announceCard.js`, `src/cards/faceFrame.js`, `src/utils/announceGraphic.js`, logos in `assets/brand/`, fonts Anton / Bebas Neue / Oswald.
- Migration 043: `guilds.card_style`, `render_faces`.
- New packages (face finder): `@vladmandic/face-api`, `@tensorflow/tfjs`, `@tensorflow/tfjs-backend-wasm`. The first deploy takes a little longer to install.

## 4.5.1 — Pick champions from lists
- 👤 **Change champion** on a reign no longer needs typing (🛠 Manage this belt → 📜 Fix a reign… → 👤 Change champion):
  - **Tag belts:** pick a registered tag team from the menu (it shows who's in each), or 🤼 **Pick the two wrestlers** from the roster list one after the other. If those two are a registered team, the reign goes to the team.
  - **Singles belts:** 👤 **Pick the wrestler**.
  - ✏️ **Type a name instead** is still there for champions who were never in the bot.
- The reign keeps its dates and defenses, and both wrestlers get the credit on their pages.

## 4.5.0 — League systems
**🏟 Round-robin tournaments**
- `/tournament create` → format **Round robin**. Wrestlers are split into blocks (2 blocks → final, or 4 blocks → semi-finals and a final).
- 🎯 **Pick blocks** before it starts. Anyone you don't place is drawn into the smallest block.
- Everyone in a block wrestles everyone else once: **win 2, draw 1, loss 0**. Ties are broken by head-to-head, then wins.
- Logged matches (including draws) update the tables by themselves. 🏁 Decide a match has a **Draw** button for block matches.
- When a block is finished, its winner goes into the knockout. Undoing a result takes them back out (until the knockout match is played).
- The tournament screen shows the block tables above the knockout picture.

**📈 Momentum**
- **Earned from:**
  - 🎤 **Cut a promo**: 🎭 Storylines → 🎤. Posted in the promo channel as your wrestler.
  - 📱 social posts and 🎤 answering interviews.
  - Wins (title match wins count more).
- **It slowly fades:** half of it is gone every 14 days.
- **Anti-abuse defaults:**
  - promos need at least 200 characters and must be 6 hours apart to earn points
  - at most 15 a day from talking
  - no copy-paste
  - staff can change every number (🎭 Story → 📈 Momentum → ⚙️).
- **📈 Hot list** for everyone (all or per division), and momentum on each wrestler's page.
- **Staff:** ➕/➖ change someone's momentum (for things done outside the bot), 🏅 **Promo of the Week** (announced, +10), and 🎯 **Title-shot hints** (top momentum per title who aren't champion or #1 contender).
- A 💰 bounty with the **Momentum** reward now pays out momentum.
- Undoing a match takes its momentum back.
- Typed promos in the promo channel count only if the bot can read messages. See the README.

**🎪 PLE planner** (🛠 Staff → 📂 More → 🎪 PLE planner)
- Name, date and brands. A **countdown** shows on Home and in 🎭 Storylines.
- 🏁 **Qualifiers board**: add qualifiers and set who won each.
- 🎯 **#1 contenders** for the PLE's divisions.
- 🏆 **Champions check**: ✅ defending · 🟡 on the card but not defending · ❌ not booked yet.
- 📣 **Announce new matches**: posts "Official for <PLE>" in the news channel, only the matches not announced yet.
- 🎤 **Press conference**: Jimmy Jefferson hosts. It's an AI draft staff check first.
- 📅 **Make it the show**: the brands' next show gets the PLE's name and date.

**Wrestler pages**
- 📋 **Character sheet**: hometown / billed from and height & weight (both optional), on the story form, plus signature moves on the page.
- 🔒 **Only the player and staff see:** 🚫 missed matches (no-shows / walkovers, tracking only) and 🔄 how many times the player switched characters (count only, no limit).
- ⭐ **Popularity** (1–100, staff only): set it in 🛠 Staff on a wrestler. The commentary booths and press conferences treat popular wrestlers as bigger stars, and title-shot hints show it.

## 4.4.0 — Story & presentation
Things now happen *between* the matches. The card looks exactly the same; extras show where the stipulation goes.

**🎟 Card extras** (🛠 Staff → 📅 Build a card → pick a match → 🎟 Extras)
- ⭐ **Main event**, one per division.
- 🎯 **Championship eliminator**: the winner becomes #1 contender automatically.
- 📣 **Open challenge**.
- 🧑‍⚖️ **Special guest referee / enforcer / manager**: any wrestler on the roster.
- 😂 **Fun stipulations** for heated rivalries (Food Fight, Loser Becomes Winner's Butler, Dance Off…), or ✏️ type your own.
- If a match has several extras, the line on the card picture wraps instead of being cut off.

**🎭 Story** (🛠 Staff → 📂 More → 🎭 Story)
- 💥 **Angles**: run-in/attack, betrayal, beatdown, show of respect, love story, break-up. Each one heats up the feud (hostile angles start one), goes on the feud timeline and the wrestler's page, gets a news post, and the commentary reacts.
  - After approving a result there's a 💥 **Add an angle** button.
  - A betrayal can turn the attacker heel/face in the same step.
- 🤕 **Injury storylines are opt-in**: staff switch them on per wrestler once the player says okay. Only then can an angle injure them (with days out). Booking an injured wrestler only warns.
- 🔄 **Turns**: heel, face or neutral. Announcement, profile ("Turned heel on…"), and the commentary booth reacts.
- ⚖️ **Fines & suspensions**: an official Lil Jimmy announcement and a line on the profile. Story only, never blocks booking.
- 💰 **Bounties** (staff only): pick the target and reward (title shot, PLE spot, momentum, contract bonus, something funny, bragging rights). When someone beats the target, staff get an "Award it?" button.
- 🎞 **Previously on…**: an AI hype package for a feud, made when staff press the button.
- 🏟 **Venues**: "Live from…" for each brand: pick one, type one, or let Lil Jimmy pick.
- 🏆 **Grand Slam**: staff pick the titles once. Completing it is called out in the #ANDNEW post and on the profile.

**🎙 Commentary booths**
- When every match on a show is recorded, the booth writes a recap. Staff check it, then it posts in the new commentary channel.
  - RAW: Ethan King & Magic Man.
  - SmackDown: Demetrius Bartholomew & Paige Kylie.
  - LuchaDerpy: Colby Ladner, Tre Tre Trizzy & Dre Dre Drizzy.
- The recaps use the results, main events, venue, records and streaks, title defenses, and this week's angles and turns.
- 🎙 **Recap now** buttons, and automatic recaps can be switched off.

**📰 Title & contender posts** (news channel)
- **#ANDNEW** posts by itself when a title changes hands.
- **#ANDSTILL**: after a successful defense staff get a "Post #ANDSTILL?" prompt and choose each time.
- **🎯 #1 CONTENDER** posts when a #1 contender match or eliminator is won.

**📣 Open challenges** (🏠 Home → 📂 More → 🎭 Storylines)
- Anyone issues one (it's announced). Someone in the same division accepts. Staff approve it in the approval channel with "Book it on RAW / SmackDown", and it's booked on the next card marked Open Challenge.
- Both players get a DM.

**Also**
- 🎭 **Storylines** for members: open challenges, the bounty board and the latest angles.
- 🎵 **Entrance themes** can be YouTube or Spotify links (other links are refused). Profiles show a 🎵 Listen link.
- 📺 **Channels** has two new picks: 📰 News & announcements, and 🎙 Commentary.
- Help → "How do I…" covers the new tools, and /liljimmy can open the Story screens.

## 4.3.0 — The big cleanup: a bot that explains itself
Every main screen got simpler, and each one now says what it's for (💡 tips). Nothing was taken away: every slash command still works.

**🏠 Home (`/fnlw`)**
- 4 big buttons: 🏆 Champions · 📅 This week's card · 📊 Results · 🙋 My wrestlers.
- Everything else is in one **📂 More** menu, each option with an icon and a one-line description: Stats, Roster, Standings, Teams, Feuds, Tournaments, Contracts, Legacy, Catch me up, Lil Jimmy's office, Help.
- Staff get one more button: 🛠 Staff.

**🛠 Staff (`/staff`, new)**
- 4 big buttons: 📥 Waiting on you (it turns red when something's waiting) · 📅 Build a card · 🏆 Titles · 👥 Teams.
- Every other staff tool is in one **📂 More staff tools** menu: AI, newsletter, signups, channels, settings, records, backup, and the Start here post.
- 🛠 Staff on Home, `/staff` and the old Admin panel all open this same screen.

**📝 Report your match**
- Each division on a posted card has a **📝 Report your match** button. It privately shows only *your* match there; anyone else is told that only the wrestlers in those matches can report them.
- The form asks how they won (a menu), a screenshot (uploaded right in the form) and a short note. All three are optional, and the form says so.
- **The first report counts.** The other player sees "already reported, waiting for staff" and can send staff a note, which shows on the report.

**One approval channel**
- New wrestlers, claims, switches, match requests, challenges and result reports all post in the approval channel, with ✅ Approve / ❌ Reject. If no approval channel is set, they go to the staff room.
- ❌ Reject asks for a reason (optional). The player gets a DM with it.
- Approved match requests and challenges now get a DM instead of a ping in the staff channel.
- Missed one? 🛠 Staff → 📥 Waiting on you lists them all.

**👋 Start here post**
- Now 3 clear steps: 1️⃣ get your wrestler, 2️⃣ wait for staff, 3️⃣ sign up for shows.
- **🗳 Sign up for a show** finds the open signup for you.
- The everyday buttons are underneath, plus 🔄 Switch.
- **New wrestler form:** only the name is required. Finisher, face/heel (a menu), bio and picture are optional, and the picture uploads right in the form.

**🏆 Titles**
- On any belt, staff see **🛠 Manage this belt**: fix history (edit or delete a reign, add an old one), interim, unify.
- 🛠 Staff → 🏆 Titles lists every belt. The spreadsheet import is still in Backup & import.

**👥 Teams**
- Staff get **➕ New tag team** and **➕ New faction**: type the name, the wrestlers (one per line) and an optional storyline ("how they became a team"). `/team create` has a `storyline` option too.
- **📖 Storyline** on each team to add or change it. It shows on the team's card.
- **When a member of a champion team leaves,** staff choose: 🔁 keep the belts with a replacement (picked from a list), or 🚫 vacate.
- Non-title tag matches can still be booked with two wrestlers who aren't a team; tag title matches still need a registered team.

**🙋 Wrestler pages and My wrestlers**
- Every wrestler page has **📋 At a glance**: record, titles, teams/factions, finisher, alignment, bio, picture, and **🕒 Recent matches**.
- My wrestlers now lists **👥 My teams**.

**❓ Help**
- `/help` is now a **"How do I…?"** guide: short answers, and a menu that jumps straight to the screen.
- Staff also see the staff questions.
- `/help all:True` still lists every command, and `/help command:<name>` explains one.
- Slash command descriptions were rewritten in plain words.

- Database: teams and factions get a storyline; reports keep the other player's note (migration 040).

## 4.2.2 — Champions from before the bot
- **Retains by pre-bot champions now count.** Reigns added from before the bot (imported or added by hand) only had a name, so when those champions retained, the bot thought the title changed hands and started a new reign in the history. Now it recognizes them by the team's name ("Usos" matches "The Usos"), by the wrestlers' names ("Jey Uso & Jimmy Uso"), or by the wrestlers saved on the reign. The retain adds a defense to the **original** reign and links that reign to the team, or to the wrestler for singles titles, from then on. Undo puts it all back.
- Pre-bot champions also can't be named #1 contender for the title they hold.

## 4.2.1 — No more "did that button work?"
- **⏳ Working on it…** Buttons that wait on the AI (📰 Write the Dirtsheets, 📺 FNLW Weekly, backstage segments, 🔄 retry, 🔁 other voice, and the rest) now swap the panel for a "working on it" note while the AI writes, which can take up to a minute. The result replaces it on its own. The buttons are hidden meanwhile, so nobody double-clicks.
- **The AI came back empty:** this happened now and then. The bot now quietly tries once more before showing the error, and logs why.
- **/liljimmy:** fixed the wrestler list lookup, which failed with a database error.

## 4.2.0 — /liljimmy can do anything the bot can
Ask /liljimmy for anything. It figures out how, and every change still waits for your ✅.

- **Every command.** It reads the bot's own command list and fills a command in the way you would. Names are matched like the `/` menu lists. Several steps can sit behind **one ✅**, e.g. "create these 6 teams". If one step fails, the others still run and it tells you which failed.
- **Every button.** Lots of staff tools are buttons only (team and faction management, editing wrestlers, settings, approvals). It can look through every screen in **preview mode**, where nothing can change: the database is read-only and Discord changes are refused. Once it finds the right buttons, it offers them with ✅, and pressing ✅ does it for real.
- **Any question.** It can read anything in the league's data (read only). AI spending stays visible to the server owner only.
- **Messages.** It can read a channel, post a message, edit the bot's own messages, and delete messages. It only uses channels you can see, with your permissions.
- **Teams from a channel.** Say "register the teams people posted in #tag-teams". It reads the posts, matches them to wrestlers, and offers one ✅ for all of them. It also lists any post it couldn't match.
- Everything runs as the staff member who presses ✅, with that person's normal permissions.
- Up to 5 ✅ rows per answer (was 4).
- **To read other people's messages**, Discord needs a switch: Developer Portal → your app → Bot → **Message Content Intent** → on → Save. /liljimmy tells you if it's off.
- No database changes.

## 4.1.0 — Tidier buttons
Every main screen is now laid out in rows by topic, and everything is still one tap away.

**🏠 Home** (`/fnlw`) has three rows:
- 🗓 **Shows:** Champions, Next Show, Results, Catch me up, Tournaments
- 🙋 **You:** My Wrestlers, Lil Jimmy's office, Contracts, Legacy, Help
- 🏟 **The league:** Roster, Standings, Stats, Teams & Factions, Feuds
- Staff get one more button: 🛠 Staff.

**🛠 Staff** replaces both Staff Tools and the Admin panel. It's one screen now:
- Row 1, **waiting on you:** Approvals, Reported results, Unfinished matches, Signups, Title watch. A button turns red when something is waiting.
- Row 2, **shows:** the RAW, SmackDown and LuchaDerpy cards, 🤖 AI & Lil Jimmy, Newsletter
- Row 3, **setup:** Channels, Rules, Staff role, History channel, All settings
- Row 4, **records:** Staff report, Monthly awards, Audit log, Bot usage, Backup & import
- Row 5: Menu post, Home
- Old pinned buttons and `/admin panel` still work; they open the same screen.

**🤖 AI & Lil Jimmy** is split into rows too: 📣 Post (Lil Jimmy says, Breaking news, Backstage segment, FNLW Weekly), 🎤 Talent (Interview, Contract signing, Storylines, Title shots), 📰 Gossip (Plant a rumor, Waiting rumors, Dirtsheets, Mailbag), then Settings.

**🙋 My Wrestlers:** under each wrestler's dropdown the buttons are grouped as Look (card, stats, title history, contract), Edit (details, story, picture), Do (post, team statement, report a result, requests) and Roster (switch, request).

- No database changes.

## 4.0.0 — /liljimmy and a league that talks to itself
**🤖 /liljimmy, the staff AI assistant**
- Only staff can use it. Players don't see it in the `/` menu (Discord hides it from anyone without Manage Server; owners can add a staff role under Server Settings → Integrations).
- It only works in the channel picked in ⚙️ Settings & channels → 🤖 /liljimmy, and answers there in a plain voice.
- **Ask anything about the league.** It looks up real data: wrestlers, records, head-to-heads, champions and contenders, recent results, what's on the cards, the hottest rivalries, who hasn't wrestled lately.
- **Have it do things:** book or remove a card match, send an interview, call a contract signing, post as Lil Jimmy or Breaking News, plant a rumor, name a #1 contender.
- Nothing happens until a staff member presses **✅** on the action (✖ cancels). Up to 4 at a time.
- It remembers the conversation for 30 minutes so follow-ups work. Type `reset` to start over.
- No daily limit for staff; the monthly budget still applies.

**🔗 Everything is connected**
- **The Dirtsheets** now gossips about the talk too: who called who out, who fired back, who declined to comment.
- **🗞 Catch me up** includes social media and interviews, not just results.
- **🔥 Feud alerts:** when two wrestlers go back and forth on social media, staff get a message with 👔 Lil Jimmy reacts, 🎟 Contract signing and 📋 Book it on RAW / SmackDown (or LuchaDerpy). Once per pair every 3 days, and it can be switched off.

**🔥 Storylines (staff):** the hottest rivalries of the last 30 days, ranked by callouts, contract signings, rematches and feuds. Pick one for 🎟 Contract signing, 👔 Lil Jimmy hypes it, 🚨 Breaking news, 📋 Book it, or 🎤 Interview either wrestler.

**🏢 Lil Jimmy's office (Home):** players can 📬 Ask Lil Jimmy, or **🗣 Tip the Dirtsheets**: an anonymous rumor (3 a week), optionally credited to "a source close to" one of their own wrestlers. Staff approve tips in 🗂 Waiting rumors before they can be used.

**🎬 Backstage segments:** staff type what happens and who's in it; Claude writes the scene in the wrestlers' voices. It posts in the promo channel.

**📺 FNLW Weekly:** the week's results, title picture, talk and rumors as one recap post. A draft lands for staff on Sundays at 5pm (it can be switched off), or press 📺 Write FNLW Weekly now. It posts in its own channel, or Lil Jimmy's.

**🏆 Title shot candidates (staff):** pick a belt and the AI makes the case for the top 3 contenders from their records (and who's not ready). Pick one to make them #1 contender.

**📢 Team statements:** any member of a tag team or stable can post an official statement for the whole group (🙋 My Wrestlers → 📢 Team statement). It counts toward the 5 posts a day.

- Database change: migration 039.

## 3.25.0 — Remove things from The Dirtsheets before they post
- **🗑 Cut rumors from this column…**: a Dirtsheets draft now has a menu listing each rumor. Pick the ones to cut and the rest stays word for word. You can't cut everything; ✖ Skip drops the whole column.
- **🗂 Waiting rumors** (🤖 AI & Lil Jimmy): see the planted rumors that haven't been used yet, who planted them and whether they name names, and delete any before they go in a column.

## 3.24.0 — ⚡ Post right away
- New switch in 🤖 AI & Lil Jimmy → ⚙️ Settings & channels: **⚡ Staff tools post right away**. When it's on, 📣 Lil Jimmy says, 🚨 Breaking news, 📰 Write the Dirtsheets now and mailbag answers skip the draft check: the AI writes it and it posts immediately.
- Every posted AI message now has **🗑 Take it down** (staff), which deletes it.
- If a tool can't post right away (no channel set), you get the draft instead.
- Automatic drafts (card posted, title changes, Wrestler of the Week, daily Dirtsheets…) still wait for ✅ Post.
- Database change: migration 038.

## 3.23.0 — AI parts 2–4: interviews, social posts, The Dirtsheets, mailbag
- **🎤 Jimmy Jefferson interviews** (🤖 AI & Lil Jimmy → 🎤 Send an interview):
  - Staff type a wrestler's name and, optionally, what it's about. Jimmy writes 3 questions and pings the player in the **promo channel** with a **🎤 Answer Jimmy Jefferson** button that only they can use.
  - The player answers in a private form, then picks **✨ Clean it up** (spelling and grammar only) or **📝 Post as-is**. Their words are never changed beyond that.
  - The finished interview posts all at once with Jimmy's intro and sign-off. With no answer in **30 minutes**, it says "*declined to comment*".
  - Jimmy is a Steve Jefferson fanboy and a little sus, PG.
- **🎟 Contract signings**: staff pick two wrestlers and what's at stake. Both answer the same questions, and it posts once both are in or time runs out.
- **Big moments**: after a title change or a big upset, staff get "Send Jimmy Jefferson?" with 📨 buttons for the winner and the loser. Nothing is sent until staff press one, and it costs nothing until then. After an interview about a match, staff can press **💬 Ask (opponent) to respond**.
- **📱 Social posts** (🙋 My Wrestlers → 📱 Post as…, only the wrestler's player):
  - Type a rough idea and, optionally, who you're calling out. The AI writes it in your wrestler's voice; preview with ✅ Post, 🔄 Try again, ✏️ Edit, ✖ Cancel.
  - Posts go to the social channel with the wrestler's name and picture.
  - A callout pings the other player with a **💬 Respond** button.
  - 5 posts a day per player. Staff can 🗑 remove a post.
- **📰 The Dirtsheets**:
  - A gossip column drafted **daily at 7pm** for staff to approve. It's skipped when nothing happened that day.
  - Staff can **🗣 Plant a rumor**, choosing per rumor whether it names names or only hints, and **📰 Write the Dirtsheets now**.
  - Rumors from league data only hint ("a certain champion").
- **📬 Lil Jimmy's mailbag**:
  - Players press **📬 Ask Lil Jimmy** on Home (3 questions a week).
  - Staff pick a question in 🤖 → 📬 Mailbag and Lil Jimmy drafts an answer. Staff can mark it **⭐ official**; posting it pings the person who asked.
- 🤖 AI & Lil Jimmy is reorganized: tools on the main screen; channels, automatic switches and the budget (owner only) under **⚙️ Settings & channels**. New switches: 🎤 Interview suggestions and 📰 Daily Dirtsheets.
- Database change: migration 037.

## 3.22.1 — The AI budget is owner-only
- Only the **server owner** sees what the AI has spent and can change the monthly cap. Other staff don't see any dollar amounts in 🤖 AI & Lil Jimmy, and the 💵 Monthly cap button is hidden from them.
- Other staff can still ⏸ Pause and ▶ Resume the AI.
- When the budget runs out, the message players and staff see no longer shows the amount.

## 3.22.0 — AI part 1: Lil Jimmy, Breaking News, Catch me up
- **🤖 AI & Lil Jimmy** (🛠 Admin panel): turns on the AI features once `ANTHROPIC_API_KEY` is added on Railway. It shows this month's spending against the budget ($15 by default, changeable), channels, a ⏸ Pause switch and the automatic-draft switches.
- **Nothing the AI writes goes out on its own.** Every post is a draft with ✅ Post, 🔄 Try again, 🔁 other voice (Lil Jimmy ↔ Breaking News), ✏️ Edit and ✖ Skip.
- **👔 Lil Jimmy, the GM** (silly, cool, swaggy, a little dumb, always fair):
  - **📣 Lil Jimmy says…**: staff type what to announce and he says it his way.
  - Automatic drafts to the staff channel (each can be switched off): when a card is posted, when a title changes hands or there's a big upset, a discussion question once every match of a show is logged, and **🏅 Wrestler of the Week** on Mondays.
- **🚨 Breaking news…**: the same, as an urgent sports-network alert. It posts in its own channel, or in Lil Jimmy's channel if none is set.
- **🗞 Catch me up** (new Home button, for everyone): pick the last day, 3 days, week, 2 weeks or month and get a private summary of title changes, results, streaks and feuds. It costs nothing when no matches were logged. 5 a day per player (staff unlimited), and one summary is shared for 30 minutes.
- **📜 League lore**: the league's history (Steve Jefferson, Murda Mafia…) that every AI character knows. Staff can edit it.
- The AI is told to use only real league facts, never to announce decisions staff didn't make, and to stay in character (never about the real people).
- Database change: migration 036.

## 3.21.0 — How did they win?
- **Logging from the card now asks how they won.** After you tap the winner on the card screen, a second screen shows a button for every finish: 🤼 Pinfall, 🔒 Submission, 🟥 DQ, 🔟 Count-out, 💥 Knockout, 🫸 Interference, 🪜 Escape / Retrieve, 🏳️ Forfeit and 🚶 Walkover. **⏭ Skip** logs it with no finish, like before. **◀ Pick the winner again** goes back. Draw and No contest still log straight away.
- **New finish: 🚶 Walkover** (for a no-show). The winner gets a win; whoever didn't show gets **no loss**. It doesn't count against their record, win %, streak or form. 🏳️ Forfeit still counts like a normal win and loss.
  - A Walkover never changes a belt or a #1 contender spot. On a title or #1 contender match it's logged as a normal match and the champion keeps the belt.
  - Not offered for tag matches.
  - Also available anywhere else you pick a finish (`/match` and the buttons under a result). Changing a finish to or from Walkover later fixes the record.
- Database change: migration 035.

## 3.20.0 — Double booking, #1 contender card matches, ✏️ Edit bracket
- **Book someone twice on one card.** When `/card add`, a `/card edit` swap or `/card request` (or 📨 Add a match request) would put a wrestler in a second match in the same division, the bot now warns ("X is already booked on this card") with a **✅ Book anyway** button and a **✖ No** button, instead of just refusing. The button works for 15 minutes.
- **#1 contender matches on the card.** `/card add`, `/card request` and `/card edit` have a new `contender_for` belt option (`-` in `/card edit` removes it). Any match type works; a tag belt needs a tag match. A match is a title match *or* a #1 contender match: setting one clears the other. The card text, the posted picture and the ping list show "🎯 #1 Contender: <belt>". When the match is logged (from the card, or with `/match log`), the winner becomes #1 contender.
- **⚡ Auto-build books #1 contender matches.** A belt whose champion has no #1 contender now gets a #1 contender match between the best free wrestlers (or the best two free tag teams) instead of an "Open Challenge" title match. Once someone is #1 contender, auto-build books the title match like before.
- **✏️ Edit bracket** (staff, on the tournament screen of a running or finished tournament):
  - 🔁 **Replace a wrestler** in a match that isn't decided yet. The new wrestler also takes their place in the tournament.
  - ↔️ **Swap two spots** between two undecided matches.
  - ↩️ **Undo or change a result**: put a decided match back to "not decided", or tap who advances instead. This works while the next round's match hasn't been decided. A logged match stays in everyone's records; only the bracket changes.
- Database change: migration 034.

## 3.19.2
- After ⚡ Auto-build, staff get a **separate private message: "Left off the card"**. It lists, per division, every wrestler who signed up (or could have been booked) but isn't on the card, with the reason: no room on the card, already faced everyone left in the last 21 days (rematches off), or injured. Nobody is pinged. No message when everyone made it.

## 3.19.1
- **`/card remove`** is now listed in Discord. Pick the brand, then the match from a list ("Men's #2: Roman Reigns vs Seth Rollins"); start typing a wrestler's name to narrow it down. The reply shows what was taken off and the card as it is now.

## 3.19.0 — Smarter ⚡ Auto-build
- **⚡ Auto-build is now a screen with switches** (`/card view` → 🧰 More tools → ⚡ Auto-build). Tap a switch to turn it on or off for this build, pick matches per division from a menu, then **⚡ Build it** (or **✏️ Build with a show name**). **💾 Save switches as default** keeps them for every future build.
- **🔁 Rematches** (default on). Off: nobody is booked against someone they met in that division in the last 21 days, and there are no Rematch / Rivalry matches. A wrestler with no fresh opponent left is left off the card instead of being repeated.
- **🎭 Other match types** (default off). On: up to a third of each division's matches become triple threats, fatal 4-ways, or tag matches between existing tag teams (it rotates between them).
- **📊 Pair by records** (default on). Wrestlers with similar records face each other. The record is win % with their current player, mixed half-and-half with their last 30 days.
- **📝 From signup** works like before.
- Title matches for champions are still always included.
- `/card auto` has the same three switches as optional choices; left empty, it uses your saved defaults.
- Database change: migration 033.

## 3.18.4
- Fixed "Unknown interaction" on the staff **Approve / Deny** buttons. Discord gives a bot 3 seconds to answer a button; approving a request (DMs, sign-up updates) could take longer. The bot now answers Discord first and updates the card after.
- If a button that edits a message hits a problem, the bot answers privately underneath and no longer risks deleting or overwriting that message (for example a staff request card).

## 3.18.3
- Wrestler searches everywhere (`/character profile`, `/match log`, `/stats` and the rest) no longer show a superstar twice as "@Unclaimed (Men's)" plus the 🟣 LuchaDerpy version. If someone plays them only in LuchaDerpy, only the 🟣 version is listed.
- If one player has the superstar in both colors, both stay (their records are separate), marked 🟢 Men's and 🟣 LuchaDerpy.

## 3.18.2
- `/character picture`: a superstar used in LuchaDerpy no longer shows up twice. Each superstar is listed once, with whoever plays it.
- One picture per superstar: changing it updates the Men's and LuchaDerpy versions together. A player who only has the superstar as 🟣 LuchaDerpy can change it too.

## 3.18.1
- **📣 Post bracket here** now lists the matches to play under the bracket picture, written like a posted card: `1. @player (Wrestler) vs @player (Wrestler)`, grouped by round, and the players are pinged. Only matches that are ready (everyone known, no winner yet) are listed.

## 3.18.0 — Triple-threat tournaments
- `/tournament create` has a new **first_round** choice: **One-on-one** (as before) or **Triple threats**. With triple threats, the first round is triple threats and the winners then go one-on-one. 12 wrestlers = 4 triple threats, 2 semi-finals, the final.
- **You pick the matches.** On the tournament screen, **🎯 Pick first-round matches** lets staff choose up to 3 wrestlers for each match. Anyone not placed is drawn at random when you press Start.
- Works with 6 to 24 wrestlers. If the number doesn't divide by 3, the last match is a singles match (2 left over) or a bye (1 left over). If the number of first-round winners is uneven (for example 9 wrestlers), one winner gets a bye in the next round.
- Log the first round with `/match log` as a **Triple Threat** (or through your card) and the bracket advances by itself. Only the winner moves on. 🏁 Decide a match has a button for each of the three.
- The bracket picture shows three names per first-round match.
- Normal one-on-one tournaments are unchanged.
- Database change: migration 032.

## 3.17.1
- Request and Switch show the A–Z list first again (with the letter buttons). The name box only opens when you press 🔎 Search by name.

## 3.17.0 — Easier Request and Switch
- **Letter buttons instead of ◀ ▶.** The open-character list has buttons like **A–I, I–R, R–W**. One tap jumps to that part of the A–Z list.
- **The name box opens first.** Pressing 🙋 Request a character (in a division's roster channel) or 🔄 Switch character opens a box right away: type part of a name, or leave it empty to see the whole list.
- **Search results are buttons.** After a search the matching names show as buttons (up to 15). Tap the name; there is no dropdown to open.
- **Add another, or switch?** If a player requests a character in a division where they already have one, the bot asks:
  - **➕ Add**: they keep theirs and the new one is an extra character.
  - **🔄 Switch**: they give one up and get the new one.
  The switch screen also says plainly "you give up X" and offers ➕ keep X and add instead.
- **Clearer staff requests.** An extra character is headed **➕ ADD ANOTHER CHARACTER (not a switch)**, lists what they already have and says approving adds it and they keep the others. A switch is headed **🔄 SWITCH (they do not keep the old one)**.
- The roster channel's bottom post explains the buttons, and the difference between Request (get one more) and Switch (give yours up).

## 3.16.0 — Separate LuchaDerpy sign-ups
- **LuchaDerpy has its own sign-up**, apart from the normal one (Men's, Women's, Custom, Custom Women's). Both can be open at the same time, each with its own post.
- `/booking signups` has two tabs: **Normal sign-ups** and **🟣 LuchaDerpy sign-ups**. Each tab has its own 🆕 Open, 📋 Who signed up, 🔒 Close, ✅ Mark finished, ➕ and ➖ buttons. Opening a new sign-up only replaces the older one of the same kind.
- The LuchaDerpy post is purple, marked 🟣, and only lists LuchaDerpy. The normal post no longer has a LuchaDerpy line.
- Players: on the LuchaDerpy post they can only pick their 🟣 character; on the normal post their 🟣 character isn't offered. Someone without a 🟣 character gets a 🙋 Request a LuchaDerpy character button.
- Staff can't add a wrestler to the wrong kind of sign-up (the bot says why).
- ⚡ Auto-build and 🔎 Suggest opponents use the matching sign-up: the LuchaDerpy card books from the LuchaDerpy sign-up, RAW and SmackDown from the normal one.
- Database change: migration 031. LuchaDerpy characters already on a running normal sign-up are taken off it.

## 3.15.4
- The LuchaDerpy roster channel has a new post at the bottom, right above the request buttons: **"What does it take to become a LuchaDerpy wrestler?"** with the four qualification rules, and a reminder to check the character qualifies before requesting it.

## 3.15.3
- **`/character take`** (staff): take a character off its player so it's ⚪ open again. The search only lists characters someone has; a superstar's 🟣 LuchaDerpy version is listed separately, so you can take just that one. If the character holds a title or is on a team, it shows the usual heads-up first.

## 3.15.2
- **`/character give`** (staff): give an existing character (⚪ open or already taken) to a player in one step. Pick the character and the player. For a Men's superstar, pick the slot, or leave it empty and the bot asks 🟢 Normal Men's or 🟣 LuchaDerpy with two buttons. Each superstar is listed once in the search.

## 3.15.1
- `/character overall`: a superstar used in LuchaDerpy no longer shows up twice. Each superstar is listed once, with whoever plays it (🟢 Men's, 🟣 LuchaDerpy or 🟢🟣 both) instead of "Unclaimed".
- One overall per superstar: setting it (by command or 🛠 Staff → 🔢 Set overall) always sets the Men's and LuchaDerpy versions together.
- Other wrestler searches label LuchaDerpy versions 🟣 and hide LuchaDerpy versions nobody plays.

## 3.15.0 — 🟣 LuchaDerpy
- **New division: LuchaDerpy.** It uses the **Men's roster**: any Men's superstar can also be used in LuchaDerpy. Every player gets **1 LuchaDerpy slot on top of their normal ones**.
- **One superstar, one player.** If someone has Roman as 🟢 Men's, nobody else can have Roman as 🟣 LuchaDerpy, and the reverse. The **same player** can have one superstar in both (🟢🟣), but only with staff approval.
- **Staff are asked which slot.** 🛠 Staff on a Men's wrestler → *Give to a player* now asks **🟢 Normal Men's slot** or **🟣 LuchaDerpy slot**. `/character assign` has a **slot** option, and `/character transfer` has an optional one.
- **🙋 Request a character** has a **🟣 LuchaDerpy** tab listing the ⚪ open superstars. **🔄 Switch character** works for your 🟣 character too, with the same staff approval. It has its **own 14-day cooldown**, separate from Men's.
- **Same superstar in both colors?** The player is told staff decide. The staff card shows:
  - how long they've had him in the other color
  - his record with them there
  - his belts
  - their other characters
  - their last switch
- **Records are fully separate.** A 🟣 character is its own wrestler with its own matches, record, standings, power rankings and titles. 🟣 characters can only wrestle other 🟣 characters.
- **Shared look.** The 🟣 version uses the Men's name, picture, finisher and overall and follows changes to them. If staff give the 🟣 version its own picture or overall, that one is kept.
- **New belt:** Super Fuego Mega Lucha Derpy El Campeon. It shows on the live champions board under 🟣 LuchaDerpy. A superstar can hold a Men's title and El Campeon at the same time.
- **New show: LuchaDerpy** ("Ova Tha MF Breaking Point B!tch Card"), purple, next to RAW and SmackDown. 🟣 matches only go on it, and it only takes 🟣 matches. It runs whenever an admin wants (no schedule) and uses the same match types. ⚡ Auto-build only books 🟣 wrestlers for it, from the current signup if you choose.
- **Two new channels** (📺 Channels):
  - **🟣 LuchaDerpy show card:** 📣 Post sends the card there.
  - **Live roster + standings: 🟣 LuchaDerpy:** the LuchaDerpy roster plus a self-updating **LuchaDerpy Standings** post.
- **Live roster marks:** the Men's post shows 🟢 Men's, 🟣 LuchaDerpy or 🟢🟣 both next to each name. Open characters are now marked ⚪ (instead of 🟢) everywhere.
- **A–Z ignores a leading "The"** (Randy Orton, The Rock, Roman Reigns) in the roster channels, lists, pickers and request screens.
- Division tabs wrap onto a second row when there are more than 5.
- Database change: migration 030.

## 3.14.2
- Messages about switching, requesting, claiming and transferring characters no longer mention records at all (keeps it simple for members). How records work didn't change.

## 3.14.1
- Clearer wording about records when a character changes hands (switch, request/claim, transfer): the player keeps their own record, the character keeps its history (shown as "All owners"), and the new player's record with that character starts at 0-0. Nothing about how records are counted changed.

## 3.14.0 — Live champions board
- `/admin panel` → 📺 Channels → **Live champions board** → pick a channel. One plain-text post per division (`🏆 **Men's Champions** · 3 of 4 belts held`), every belt listed with its champion: **Jey Uso** (@boatgawd) · 42 days. Tag champions show the team and both players: **Bloody Widows** (@a, @b). Empty belts say _Vacant_; interim champions are marked.
- It updates by itself a few seconds after a title changes hands (or a reign is fixed in `/title manage`), and once a day for the day count. Deleted posts come back on the hourly check. Mentions never ping.
- It can share a channel with the live roster (champions first).
- Database change: migration 029.

## 3.13.3
- **🔎 Search by name** in 🙋 Request a character and 🔄 Switch character: type part of a name (like "seth") instead of paging with ◀ ▶. Shows the matching 🟢 open characters (names starting with what you typed come first); ✖ Clear search goes back to the full list.

## 3.13.2
- **`/character overall`** (staff): pick any wrestler (taken, 🟢 open or retired) and type the overall, 1–99, or 0 to remove it. Shows what it was before. The roster channels update by themselves.

## 3.13.1
- 🟢 Open characters now have a **🛠 Staff** button on `/whois` (staff only), so you can set their overall, give them to a player, retire or delete them. Their `/whois` also shows their overall.

## 3.13.0 — 🔄 Switch character
- Players can trade one of their **Men's or Women's** characters for an 🟢 **open** one in the **same division**. Buttons: the Men's/Women's roster channels, the 📌 menu post, and 🙋 My Wrestlers (on your own Men's/Women's wrestler).
- It goes to the staff room as **Switch Characters** with ✅ Approve / ❌ Deny. The card says what happens to the old character (teams it leaves, contract that ends).
- On approval: the new character moves to the player with its stats and history, the old one becomes 🟢 open (records stay with each character). Card matches that haven't happened yet and signups switch to the new character. The player gets a DM either way. Roster channels update by themselves.
- Rules: **champions can't switch** (singles or tag; also re-checked when staff approve), one waiting switch at a time, and a **cooldown** between approved switches: 14 days by default, change it in `/admin panel` → 📜 Rules → 🔄 Switch cooldown (0 = none).
- Switches show in 📨 My requests and can be cancelled while waiting.
- Database change: migration 028.

## 3.12.0 — Live roster: a channel per division, plain text like the match card
- **Separate channels per division:** `/admin panel` → 📺 Channels now has **Live roster: Men's / Women's / Custom / Custom Women's** next to **Live roster: main channel**. A division with its own channel posts there; any division without one goes to the main channel (if set). Turning a division's channel off sends it back to the main channel. Every roster channel ends with the 🆕 "Want a character?" post.
- **Plain text, like the names under the match card:** `📋 **Men's Division** · 24 taken · 3 open`, then one line per wrestler, the 🟢 Open section, and "Updated x minutes ago". No box around it. Big divisions split into several posts (Discord allows 2,000 characters per message).
- Posts from 3.11 are replaced automatically the first time the bot updates.
- **Men's and Women's characters are requested, not made.** 🙋 **Request a character** lists the 🟢 open characters of that division (paged, with overalls); picking one sends a claim to the staff room, staff approve it and the character moves to the player with all its stats (they get a DM). Follow it in 📨 My requests.
- **🆕 Make a custom wrestler** only offers Custom and Custom Women's now, everywhere: the roster channels, the 📌 menu post, 🙋 My Wrestlers and the signup post (🔄 Claim a wrestler is now first there).
- **Roster channel buttons depend on the channel:** Men's/Women's channels get 🙋 Request a character; custom channels get 🆕 Make a custom wrestler; both get 📨 My requests and 📋 Roster with records.
- **New command `/character open`** (staff): add open characters with no player. One name (with optional overall, picture and finisher) or up to 25 at once separated by commas, e.g. `name: Roman Reigns, CM Punk, Seth Rollins`. Names already taken are skipped.
- Database change: migration 027.

## 3.11.0 — Live roster channel + overall ratings
- **📋 Live roster channel** (`/admin panel` → 📺 Channels → **Live roster (who plays who)**): one post per division, A–Z, every line like **Jey Uso (91 Overall) : @boatgawd**. Wrestlers nobody plays yet are listed under **🟢 Open**. Retired and pending wrestlers aren't shown. Mentions never ping. A very big division splits over several posts. The last post explains how to get a character, with 🆕 Make a wrestler, 📨 My requests and 📋 Roster buttons.
- **It updates by itself:** a few seconds after anything is done with the bot (approve, transfer, claim, retire, rename, overall…), it edits only the posts that changed and shows "Updated x minutes ago". Every hour (and when the bot starts) it double-checks, and puts back any post someone deleted.
- **🔢 Overall rating:** staff set it on a wrestler's 🛠 Staff screen (`/whois` → 🛠 Staff → 🔢 Set overall), 1–99, empty to hide. It shows on the roster channel and on wrestler cards in 🙋 My Wrestlers and `/whois`.
- Database change: migration 026.

## 3.10.2 — Fix: wrestler lists past page 1
- Any wrestler list with more than 25 wrestlers (Stats, Suggest opponents, signups, etc.) broke on **page 2**: Discord refused it with "Component custom id cannot be duplicated", because the ◀ button and the "All" tab had the same hidden id. Fixed.
- The checkup (`npm run checkup`) now builds a roster of almost 100 wrestlers, so every list gets a page 2 and 3. It finds this kind of problem by itself now (it reported 37 places before the fix and none after).

## 3.10.1 — Checkup
A new checkup tool (`npm run checkup`, file `test/crawl.js`) builds a league that looks like a real one (12 wrestlers in every division, teams, a faction, title history, both cards, a signup, requests, a reported result, a feud, a tournament, contracts, Legacy, a vote, an injury, the Hall of Fame, the menu post) and then presses every button, menu and form it can reach from every command, as staff, as a player and as a brand-new member. It checks for errors, buttons that lead nowhere, and messages Discord would refuse (too long, too many buttons, repeated button ids, broken menus). About 2,300 presses per run.
Fixed what it found:
- **🏅 Grand slam** and **🔁 Rematches owed** buttons on `/championship` told players "only staff". Everyone can see them now.
- **🆚 Compare players** (`/stats player:`) could fail to show the names.
- On a vote where only staff nominate, the button now says so right away instead of after picking a wrestler.
- A few old hints still named removed commands (result footer, roster footer, Legacy footer, rules footer).

## 3.10.0 — Menu post, My requests, bot usage
- **📌 Menu post** (`/admin panel` → 📌 Menu post → pick a channel): one post with big buttons for everyone — 🆕 Make a wrestler, 🙋 My wrestlers, 📝 Report a result, 📨 My requests, 🏆 Champions, 📅 Next show, 📰 Results, 📋 Roster, 📊 Stats, 📈 Standings, 🎖 Legacy, ❓ Help. Every button answers only the person who pressed it. It **stays at the bottom**: about 10 seconds after anyone posts in that channel, the bot moves it back down. If it's deleted (or went missing while the bot was offline), it comes back. 🔄 Post it again, 🔕 Turn it off and 👁 Preview buttons too.
- **🆕 Make a wrestler** from the menu: pick a division, fill a short form, it goes to staff like `/character submit` (picture by link; file uploads still need `/character submit`).
- **📨 My requests** (menu post, or 🙋 My Wrestlers): new wrestlers and claims, match requests (and whether they're on a card), title challenges and reported results, each with its status. Waiting ones always show; finished ones for 30 days. **✖ Cancel** a waiting one: its staff card says "Cancelled by …" and loses its buttons, so staff can't approve it by accident. A cancelled new wrestler is marked denied.
- **📈 Bot usage** (`/admin panel` → 📈 Bot usage, 7 / 30 / 90 days, and a section in the Monday staff report): uses per command, button screen and menu button, with how many different people. It also lists commands nobody used. Counts only, it never shows who used what. Kept for about four months.
- The bot now asks Discord to tell it when messages are posted (so the menu can move down). It never reads what people write.
- Database change: migration 025. Still 18 commands.

## 3.9.0 — Every other command is mostly buttons too
| Command | What you type now | What became buttons |
|---|---|---|
| `/character` | `submit` · `profile` · `picture` · `assign` (staff) | Edit and story: `/fnlw` → 🙋 My Wrestlers. Retire, restore, move division, transfer, unclaim, delete: 🛠 Staff on a wrestler (`/whois`) |
| `/stats` | `/stats wrestler:` or `/stats player:` | All the stats tabs; a player's card has a 🆚 menu to compare with another player. Most decorated and rivalries are tabs in `/standings` |
| `/standings` | `/standings board:` (optional) | Power, leaderboards, rankings, season, rivalries tabs |
| `/legacy` | `/legacy`, `/legacy wrestler:` or `player:` | Staff: 🎖 Give accolade, 🗑 Take back (on a wrestler), 🗳 Open a vote (pick the award, then a short form), 🏷 Award names (add, rename, remove). Vote posts got **🙋 Nominate someone** (anyone when the vote allows it, with ➕ a second wrestler for rivalries/matches) |
| `/directory` | `/directory page: division:` | Roster list, 🗂 roster cards, Hall of Fame (staff: induct, 🗑 take out), injuries |
| `/feud` | `/feud`, `/feud feud:` | Log a moment, heat, end, start a feud |
| `/contract` | `/contract`, `/contract wrestler:` | Offer, request, release, tabs; staff 💵 Win bonuses form |
| `/team` | `create` · `view` | Add/remove members, rename, disband |
| `/tournament` | `create` · `view` | Add/remove wrestlers, start, decide matches, post bracket, cancel |
| `/match` | `log` (staff) · `report` | Edit, undo, rate: buttons under each result. `/fnlw` → Results got 🎆 PLEs (everyone) and 🎟 Tag today's matches as a PLE (staff) |
| `/title` | `manage` · `belt-image` | `/title manage` → a belt: 🎬 log match, 🎯/✖ contender, 🚫 vacate, 🩹 interim, 🔗 unify, 🔁 waive a rematch, ⏱ title watch, **📜 fix any reign** (dates, defenses, notes, interim, change the champion, add/remove written-down defenses, delete) and **➕ add an old reign**. Type a champion's name: if it matches a wrestler or team in the bot it gets linked, otherwise the name is saved as text |
- New screens are **private by default**. Add `show_everyone:True` to post the first screen in the channel (button presses still only answer the person pressing).
- You can type a wrestler's name instead of picking from the list for `/stats`, `/legacy` and `/contract`.
- A vacant belt's title match is logged with `/match log` + `title:`.
- Help and every "use `/…`" message now point to the right button.
- No database change. Still 18 commands. Old subcommands still work inside the bot.

## 3.8.0 — Fewer commands: /admin, /booking, /card and /championship are mostly buttons now
What Discord lists now (type `/` to see):
| Command | Typed parts left | Everything else is a button in… |
|---|---|---|
| `/admin` | `pending` (first), `panel`, `data` | **`/admin panel`**: 📥 Pending · 📝 Reported results · ⏳ Unfinished · 📺 Channels · 📜 Rules · 👮 Staff role · 🏆 History channel · ⚙️ All settings · 📰 Newsletter · 📊 Staff report · 🏅 Monthly awards · 📒 Audit log · 💾 Backup & import |
| `/booking` | `request`, `signups` | **`/booking signups`**: 🔎 Suggest opponents (everyone) · staff: 🆕 Open a signup · 📋 Who signed up · 🔒 Close · ✅ Mark finished · ➕ Sign a wrestler up · ➖ Take one off |
| `/card` | `view` (first), `add` | **`/card view`** → 🧰 **More tools**: 🆕 New card · ⚡ Auto-build · 📨 Add a match request · 📅 Schedule · 🗓 Upcoming · 🧾 Post recap here · ⭐ MOTN vote here · 🔒 Close MOTN vote · Auto recap on/off · 🗑 Clear. A 🔁 button flips between RAW and SmackDown. Each match also has 📼 **Tale of the tape** (with 📣 Post it here). |
| `/championship` | just `/championship` or `/championship title:` | No title: every champion, a menu to open a belt, 🏅 Grand slam per division, 🎯 #1 contenders, 🔁 Rematches owed. With a title: the belt with 📜 History · 🛡 Defenses · 🕰 Lineage · 📚 Records · 🎯 Contenders · ⚔️ **Challenge for it** (players pick one of their own wrestlers or teams; staff approve it) · 🔁 Rematches, plus the staff buttons as before. |
- Rules are a form (cooldown hours, streak wins, defense days, vacate days, rematch days) plus on/off buttons and a time zone form. Staff role is a role menu.
- `/card view` no longer errors when there's no card yet: it shows the tools so you can start one.
- 🛠 Staff Tools now has **🛠 Admin panel** and **📝 Signups** buttons, and 📺 Channels goes back to the admin panel.
- Every message that used to say "use `/card auto`", "`/admin channels`" etc. now says where the button is.
- Things that need a file still need typing: spreadsheet import is `/admin data`.
- Nothing is lost: the old subcommands still exist inside the bot (the buttons run them, with the same checks). No database change. Still 18 commands.

## 3.7.0 — Players report their own results (staff approve)
- **Players:** `/fnlw` → 🙋 My Wrestlers → **📝 Report a result** (shows how many of their card matches still need one), or **`/match report`**. Pick the match and how it ended (who won / draw / no contest). Finish, score, notes and a **screenshot** are optional (the screenshot only works with `/match report`). Only players whose wrestler is in the match can report it, and only unrecorded matches on the current cards. Reporting the same match again replaces your earlier report.
- **Staff:** each report is posted in the **staff room** with **✅ Approve · ✏️ Fix & approve · ❌ Deny**. Approving records it exactly like recording it in `/card view` (result picture in the results channel, title changes, contenders, tournaments). Fix lets you change the winner, finish, score and notes first. Deny asks for an optional reason. The player gets a DM either way.
- **Two players report different results?** Both are kept and both posts say ⚠️ *Different reports for this match*. Approve the right one; the others close by themselves (and those players are told).
- **🛠 Staff Tools → 📝 Reported results (n)** lists everything waiting (works even without a staff room set).
- `/match` is now visible to everyone so players can use `report`. Every other `/match` subcommand still only works for admins and the staff role.
- Database change: migration 024. Still 18 commands. `/card` works the same.

## 3.6.0 — Unfinished match pings at 1 pm
- The daily unfinished match pings now go out around **1 pm** (was noon) in the server's time zone.
- The bot's timed jobs now run just after the top of every hour (1:00, 2:00 …) instead of whenever the bot last restarted, so posts land close to their hour (the 6:40 was from a restart at :40).
- The server's time zone was still **UTC**, which is why noon showed up as 6 am in Chicago. Set it once with `/admin rules timezone:America/Chicago`. That also puts the other timed posts on Central time: tonight's-card reminder (noon), newsletter and staff report (Monday 9 am), power rankings (Monday 10 am), and the date the bot counts as "today".
- No database change. Still 18 commands.

## 3.5.0 — Fewer commands, more buttons
**Renamed / merged (what to type now):**
| Before | Now |
|---|---|
| `/match log-singles`, `log-tag2v2`, … (8 commands) | `/match log` (pick the type) |
| `/faction create / list / profile / add-member / remove-member / disband` | `/team …` (create has **kind: Tag team / Faction**; everything else lets you pick any team or faction from one list) |
| `/standings season-standings` and `season-recap` | `/standings season` (`picture:True` for the recap picture) |
| `/title contender-award` and `contender-revoke` | `/title contender action: Give / Take away` |
| `/booking signup-add` and `signup-remove` | `/booking signup-edit action: Add / Remove` |
| `/admin backup`, `import`, `import-template` | `/admin data action: …` (Import with no file sends the example files) |

**New staff-only buttons** (everyone sees them; only admins and the staff role can use them):
- **Signup post:** 🔒 Close while it's open, ✅ Mark done once it's closed.
- **A wrestler** (🙋 My Wrestlers / roster / `/whois` panels → 🛠 Staff): Retire / Restore, move to another division, give or move to a player (pick from a member list), Unclaim, Delete (asks first, and only works with no history). Each runs the normal `/character` command with all its checks.
- **Award vote post:** ▶️ Start voting while taking nominations, 🔒 Close vote while voting (asks first; only you see the totals).
- **Tournament bracket post:** 🏁 Decide a match while the tournament is running.

- 18 commands now (was 19). No database change. Old buttons and anything half-finished keep working. `/card` is unchanged.

## 3.4.0 — "Don't see your wrestler?" on signups
When someone presses **Sign up / change**, the private picker now says:
> **Don't see your wrestler?**
> ➕ New wrestler: tap **Request a new wrestler** (or `/character submit`)
> 🔄 Wrestler with no player: tap **Claim a wrestler**
> Staff approve both. Once approved, you're signed up automatically.

It also shows for players who have no approved wrestlers yet (instead of a dead end).
- **➕ Request a new wrestler**: pick the division, then a short form: name (required), finisher, face/heel/neutral, one-line bio and picture link (all optional). It goes through the normal character approval; the approval card says it came from the signup. To upload a picture file, `/character submit` still works.
- **🔄 Claim a wrestler**: lists only wrestlers with **no player** (unclaimed), by division. The request goes to the **staff room** (or the approvals channel if no staff room is set) with Approve / Deny. Approving moves the wrestler to that player with all its stats and history. Asking twice for the same wrestler is stopped; if two people ask, only the first approval goes through.
- **Approved while signups are still open** → the wrestler is signed up automatically. Either way the player gets a DM (if their DMs are open). Denied claims get a DM too.
- Players at the wrestler limit still see the buttons, with a note to ask staff to retire one first.
- Database change: migration 023 (new request type). Still 19 commands.

## 3.3.0 — Booked wrestlers on the signup post
- When a wrestler who signed up is put on the RAW or SmackDown card, the signup post **keeps their name but crosses it out under 🔴 Booked**, with which card they're on, e.g. `🔴 Booked: ~~Ace~~ (SmackDown)`. The division line shows how many are still open: `Men's (4 · 2 still open): Cruz, Dax`. If a whole division is booked it says *everyone is booked*.
- The post updates by itself a few seconds after any card change (add, move, remove, auto, clear). Take a match off the card and those wrestlers are open again.
- The staff list (`/booking signup-list` and the list posted when signups close) puts booked wrestlers at the bottom: `🔴 ~~Ace~~ · booked on SmackDown #1`.
- Only cards changed after the signup was opened count, so a leftover card from an earlier show doesn't mark anyone. A finished signup (`signup-done`) shows no booked marks.
- Discord can't show red text in posts that look right on phones, so "booked" is shown with 🔴 and crossed-out names instead.
- No database change. Still 19 commands. `/card` works the same.

## 3.2.0 — Unfinished match reminders
A match counts as **unfinished** when it was on a RAW or SmackDown card, the show date has passed, and no result was recorded for it. A card with no show date (never set with `/card schedule`) counts from the day it was made. Nothing about `/card` changed; the bot only reads your cards.
- **`/admin unfinished`** (`card:` RAW or SmackDown to see just one) or **🛠 Staff Tools → ⏳ Unfinished matches** (red when there are some; 🟥 RAW / 🟦 SmackDown / Both cards buttons): every unfinished match with who's in it and how many days late it is. **📣 Ping them here now** posts one message tagging everyone who still owes a match (staff only).
- **Daily pings**: pick a channel in 📺 Channels → *Unfinished match pings* (or `/admin channels reminders:`). From the day after the show, the bot pings the players once a day from noon (server time zone), **up to 6 days in a row** per match ("reminder 3/6", "last reminder"). After that the match just stays on the staff list. Moving a match on the card doesn't reset its count; a new show date starts fresh.
- **🙋 My Wrestlers** tells players "⏳ You have 1 unfinished match" with the details.
- When a result is recorded (card view, `/match log` or the old log commands), the match drops off the list and the pings stop.
- Database change: migration 022. Still 19 commands.

## 3.1.0 — Button panels for everything
Everyone can open and look at every panel. **Edit buttons only show up for admins and the staff role** (and, for a wrestler, their own player). Every button runs the normal command underneath, so all the usual checks still apply. **No command was removed or changed**; `/card` is untouched.

**Home menu (`/fnlw`)**: new buttons for 📈 Standings, 📊 Stats, 🎖 Legacy, 👥 Teams & Factions, 🔥 Feuds, 🏟 Tournaments and 📝 Contracts. `/fnlw go:` jumps straight to one of them.

- **📊 Stats**: pick any wrestler (by division, with pages), then tap Overview, Recent, Opponents, Badges, Timeline, Titles, Legacy, Card, Head-to-head or Tale of the tape. The 📊 Stats button under `/whois` opens this too.
- **📈 Standings**: Leaderboards (category and period menus), Rankings, Power (per division), Season (this year and the two before, plus the recap picture), Rivalries and Most decorated players.
- **🎖 Legacy**: the honor roll by accolade and year, look up any wrestler, and **🗳 Votes**: open votes can be voted on right from the panel. Staff: **🎖 Give accolade** (pick the wrestler, the accolade, then the year, a note and whether to announce it).
- **👥 Teams & Factions**: lists and cards for everyone. Staff: ➕ Add member, ➖ Remove member, ✏️ Rename (teams), 💔 Disband (asks first).
- **🏟 Tournaments**: entrants or the bracket for everyone. Staff: ➕ Add / ➖ Remove wrestlers, ▶️ Start (asks first), **🏁 Decide a match** (tap who advances), 📣 Post the bracket in the channel, ✖ Cancel.
- **Under every match result** (from `/match log` or your card): **⭐ Rate this match** for everyone (1–5 stars, one rating per person, only the average is shown, also in 📰 Results) and **🛠 Staff** (admins and staff only): edit notes / stipulation / score, or **↩️ Undo** (asks first, and marks the result post as undone). The staff rating from `/match rate` still decides "best match" for Wrestler of the Month.
- **📝 Contracts**: your wrestlers' deals, Under contract, Free agents, Earnings. Players: **🙋 Ask for a new deal** (posted for staff to approve). Staff: **📨 Offer a contract** (posted for the player to accept) and ✂️ Release.
- **🙋 My Wrestlers**: **✏️ Edit details** (name, alignment, bio, finisher, theme), **📖 Story & moves**, **🖼 Picture** (a link; uploading a file is still `/character picture`), 📝 Contract. Only the wrestler's player and staff see or can use these, and never on a public `/whois` post.
- **🔥 Feuds**: every feud with its timeline. Staff: 🔥 Start a feud, 📖 Add a moment, 🌡 Set heat, 🏁 End.
- **📋 Roster → 🏛 Hall of Fame and 🤕 Injuries**: the list and graphics for everyone. Staff: 🏛 Induct (the graphic is posted in the channel), 🤕 Add an injury, 💪 Mark healthy.
- **🛠 Staff Tools → 📺 Channels**: pick where the bot posts from a channel menu instead of typing it, or turn a post off.

- Database change: migration 021 (fan ratings). Still 19 commands.

## 3.0.0 — Award votes, PLEs, one match log, power rankings, error alerts
**Award votes** (`/legacy`)
- **`/legacy vote-open`** (admins and staff) for Face of FNLW MVP or any year-end award. Choose who can add nominees (`nominees_by`: admins and staff, or everyone) and who can vote (`voters`: everyone, or admins and staff). It posts in the Legacy channel (or `channel:`).
- **`/legacy nominate`** adds a nominee. For a rivalry or a match, add `character2` and an optional `label` like "Ace vs Bolt, Survivor Series".
- **`/legacy vote-start`** closes nominations and turns the post into a vote dropdown. **Votes are secret**: nobody sees who picked whom, people can change their vote, and the post never shows who is ahead.
- **`/legacy vote-close`** ends it. The winner (both wrestlers of a rivalry or match) gets the Legacy accolade and the gold announcement. Only the winner is made public; the admin who closes it sees the totals privately. A tie or no votes awards nothing (settle it with `/legacy award`). `cancel:true` cancels a vote.

**PLEs** (your graphics are untouched; this only tags matches)
- **`/match log ple:WrestleMania`** tags a match as it is logged. After a show run through `/card view`: **`/match ple event:WrestleMania`** tags every match logged that day (`date:` for another day, `match_id:` for one match, `clear:true` to remove a tag). The year is added for you.
- A **Money in the Bank** or **Royal Rumble** match won at a PLE gives the winner that Legacy accolade automatically (one clear winner only), with the announcement.
- The history channel, the record book and title history say "won at WrestleMania 2026" for a title won at a PLE; `/stats character` shows the record at PLEs; **`/match ple`** with nothing filled in shows every PLE and the most PLE wins.

**One `/match log`**
- **`/match log`**: pick the `type`, the wrestlers in order (tag matches: Team 1 first, then Team 2) and the `winner` (wrestler number, or team 1 / 2). Same title, contender, stipulation, finish, score, notes and cooldown options as before, plus `ple`.
- The old `/match log-singles`, `log-tag2v2` and so on **still work exactly the same**. Their `finish` is now a type-to-search list (same choices) to make room in Discord. `/card` is unchanged.

**Power rankings**
- **`/standings power`**: one list per division from the last 60 days. Counts wins (more for beating someone with a good record), title matches, recent form, current champions and #1 contenders; newer matches count more. Losses cost a little, less in a title match.
- Posted **every Monday from 10am** (server time zone) in the channel set with **`/admin channels power:`**, with ▲ / ▼ / 🆕 movement since the week before.

**Error alerts**
- When something unexpected breaks (a command error, the history channel or power rankings failing to post), the bot tells the **staff channel** (`/admin channels staff:`). The same problem is mentioned at most once every 6 hours.

- Database change: migration 020 (award votes, PLE tag on matches, power rankings). 19 commands.

## 2.21.0 — Legacy, belt-by-belt cards, record book
**Legacy** (`/legacy`)
- **`/legacy award`** (admins and staff): Money in the Bank and Royal Rumble (per division, defaults to the wrestler's), Face of FNLW MVP, or a year-end award. The accolade belongs to the character; the player who owned them gets the credit (for old wins, `player:` sets who played them then). Optional `year` (default this year) and `notes`.
- Year-end awards come from a list: Breakout Wrestler of the Year, Rivalry of the Year, Kickout King of the Year, Promo Prince of the Year, Match of the Year, Rookie of the Year, Cringe Guy Award and OMG Moment of the Year to start. **`/legacy award-names`** adds, renames (past winners follow the new name) or removes names.
- Awards are announced with a gold post in the Legacy channel: **`/admin channels legacy:#channel`**. `announce:false` skips it. Nobody is pinged.
- **`/legacy list`** (everyone): the honor roll, grouped by accolade, newest first, with a dropdown to show one accolade. **`/legacy view`** shows one wrestler's or one player's accolades. **`/legacy remove`** takes one back.
- Legacy shows as **gold badges** on the character card ("CUSTOM MITB 2026", "2X RUMBLE WINNER") and in a LEGACY row on the player card.

**Character card**
- The CHAMPIONSHIPS section lists every belt: current belts first in gold with the reign number ("Showtime Champion · 2nd reign"), then "Former Intercontinental Champion (2x)". Top 4, then "+N more belts". Tag belts count too.
- The banner on the picture says DOUBLE / TRIPLE CHAMPION when a wrestler holds more than one belt (it used to say "multi-time champion").

**Player card** (`/stats user`)
- New CHAMPIONSHIPS section: each belt, how many times, and which wrestler(s) held it.
- A gold marker next to wrestlers who hold a belt right now. The gold line under the name is shorter.

**Record book**
- **`/championship records`** and a **📚 Records** button on every belt panel: longest reign, shortest reign, most defenses in one reign and most reigns. Singles show the character with the player when the reign is linked, otherwise the player; tag titles show the team, its wrestlers and players.

- Database change: migration 019 (Legacy tables and the Legacy channel setting). The bot now has 19 commands.

## 2.20.0 — Home menu, buttons, staff role, simpler commands
**For everyone**
- **`/fnlw`**: a private home menu with buttons. 🏆 Champions (pick a title from the dropdown for its belt card, history, defenses and lineage), 📅 Next Show (the RAW and SmackDown cards, now visible to members), 📰 Results (the last 10 matches, now visible to members), 📋 Roster, 🙋 My Wrestlers and ❓ Help. Every section has a 🏠 Home button.
- **`/whois`** now has a dropdown of that player's wrestlers and buttons for the profile card, stats and title history.
- **`/directory list`** has buttons to switch division (All, Men's, Women's, Custom, Custom Women's), switch between A to Z and By player, and ◀ ▶ to page through a big roster.
- **`/character profile`** has 📊 Stats, 🙋 Who plays them and 🏆 Title history buttons.
- **`/stats user`** has a dropdown to open any of that player's wrestler cards.
- **`/championship list`** has a dropdown to open any title's belt card.
- **`/help`** has a topic dropdown: Getting started, Wrestlers & stats, Titles, Shows & results (and Staff tools for admins and staff).
- Clicking a button under a public message answers privately, so one person's clicks never change what everyone else sees.

**For admins and staff**
- **Staff role:** `/admin staff-role role:@Staff`. Members with that role can use every admin tool (booking, logging matches, titles, approvals) without the Manage Server permission. So they can *see* the admin commands, also add the role to them in Server Settings → Integrations → this bot.
- **`/admin channels`** sets every "post it here" channel in one command (approvals, staff reminders, match results copy, Wrestler of the Month, newsletter) and shows them all. `turn_off` stops one. Replaces `set-pending-channel`, `set-admin-channel`, `set-matches-channel`, `set-monthly-channel` and `set-newsletter-channel`.
- **`/admin rules`** sets the league rules in one command (singles cooldown, win-streak prompt, milestones, defense warning, auto-vacate, rematch clause, time zone) and shows them all. Replaces `set-cooldown`, `set-streak-threshold`, `milestones`, `deadlines`, `rematches` and `set-timezone`. `/admin` went from 25 parts to 13.
- **`/reign` moved into `/title`:** `/title reign-add`, `reign-edit`, `reign-remove`, `add-defense`, `remove-defense`. Now `/championship` is for looking at titles and `/title` is for changing them.
- **Tag title reigns with partners:** `/title reign-add` and `reign-edit` take `character` + `partner` (+ `partner2` for 3-person teams) and an optional `team_name`, for teams that aren't registered in the bot. Every wrestler is linked (it counts on each of their profiles) and every player gets credit. Editing an old reign keeps the player credit it already had. `team_name` alone renames a tag reign.
- **🛠 Staff Tools** in `/fnlw`: how many requests are waiting, with buttons for approvals, the RAW and SmackDown card editors and the title watch, plus a cheat sheet of staff commands.
- Database change: migration 018 (one setting for the staff role). The bot now has 18 commands.

## 2.19.0 — /whois and a text roster
- **`/whois character:`** (anyone can use it): who plays that wrestler, and a list of all that player's wrestlers with division, record (with this player), current belts 🏆 and team. Retired wrestlers are listed last. An unclaimed wrestler says nobody plays them right now.
- **`/whois player:@someone`**: the same list for a player.
- **`/directory list`**: the whole roster as text, no pictures. Each division A to Z with the player behind every wrestler, 🏆 for current champions and their team. Options: `division` (just one), `sort: Grouped by player` (one line per player with all their wrestlers) and `include_retired`. Big rosters are split over several messages. Nobody is pinged.
- `/directory roster` (the profile pictures) is unchanged.
- The bot now has 18 commands. No database change.

## 2.18.0 — Old reigns can be linked to the character who held the belt
- The title history file for **`/admin import what:Title history`** has a new optional **`character`** column: the wrestler who held the belt (for a tag title, the wrestlers joined with `&`, e.g. `Liv Morgan & Kai Storm`).
- A linked reign counts on that **character's** profile (title reigns, defenses, current belts), and the **player** in `members` keeps the credit, even if the character belongs to someone else now.
- **Fill characters in over time.** Import the same file again after typing in more characters: reigns already in the bot that have no character yet get it linked. Nothing else about them changes, and reigns that already have a character are left alone.
- A character the bot doesn't know (or a name two wrestlers share) is listed in the preview; that reign is still added, just without a character.
- The history channel still groups reigns by player and now names the character on each reign, e.g. `*1st Reign - 1 Defense* · Ace Blackout`. Tag reigns show the players and then the characters.
- `/reign edit character:` also links a character to one reign at a time.
- No database change.

## 2.17.0 — Championship history channel and title history import
- **`/admin history channel:#your-channel`** posts the full history of every title in that channel, in the same style as a hand-written history post: `3x @player`, `1st Reign - 2 Defenses`, `4/1/23-5/23/23`, with team names and their members for tag titles. Holders are grouped by player (or by team name), in order of their first reign.
- **It keeps itself up to date.** A few seconds after any title change (a title match, `/title vacate`, `/reign add/edit/remove`, a defense, an import), the bot edits its own messages. Several changes in a row become one update. Nobody is pinged.
- **`/admin history auto:off`** stops the automatic updates; then it only changes when you run **`/admin history`** (run it with nothing filled in to update right away). `auto:on` turns them back on. `/admin settings` shows the channel and the mode.
- **`/admin import what:Title history`** loads old reigns from a CSV: `title, holder, won, lost` plus optional `members` (the Discord IDs that get player credit), `defenses` and `notes`. Dates like `4/1/23` or `2023-04-01`; leave `lost` empty for the current champion. It shows a preview first and only saves with `apply:true`.
- The import never changes or removes anything already in the bot. A line that overlaps a reign already there is skipped and listed, and importing the same file twice adds nothing the second time.
- `/admin import-template` now also gives an example title history file.
- Database change: migration 017 (a history channel setting and a small table of the bot's history messages). Nothing existing changes.

## 2.16.0 — Players get credit for title reigns
- Every title reign now remembers the **player** who owned the wrestler at the time, not just the character. If the character is transferred later, the old owner keeps the credit and the new owner earns their own from then on. Tag reigns credit both players. Unclaimed wrestlers earn no player credit.
- **`/stats user`** (picture and text) shows the player's title reigns, days as champion, defenses and the belts they hold now.
- **`/stats champions`** (new): players ranked by title reigns.
- **`/championship history`** shows "played by @player" on each reign.
- Existing reigns are credited to whoever owns the wrestler today (the best the bot can know). Fix any with `/reign edit`. Database change: migration 016.

## 2.15.0 — Record results from the show card
- In `/card view`, pick a match and press **🎬 Record result**, then press the winner (one button per wrestler, or per team), **Draw** or **No contest**. The match is logged just like `/match log`: records, titles, streaks and the card slot are updated.
- The **result picture is posted in your match results channel** (or where you pressed the button if none is set). When it was the last match on the card, the usual wrap-up recap follows.
- Cooldowns are skipped for booked card matches. Add a finish, score or notes afterwards with `/match edit`. Undo with `/match undo`. Admins only. No database change.

## 2.14.0 — Championship revamp and belt pictures
- **Three commands instead of one big menu.** `/championship` is now just for looking (list, belt, panel, lineage, defenses, history, grand-slam, rematches, contender-list, contender-challenge). Admins run belts with **`/title`** and fix the record with **`/reign`**.
- **`/title match`**: pick the title, the challenger and who won. The bot fills in the current champion (for a vacant title, also fill in `opponent`). Works for singles and for 2v2 tag titles (pick a team). Stipulation, finish, score and notes are optional. The old two `log-...-title-match` commands are gone.
- **`/title`** also has `belt-image`, `vacate`, `interim`, `unify`, `watch`, `waive-rematch`, `contender-award` and `contender-revoke`.
- **`/title belt-image title picture`** uploads your own belt art for a title (`remove:true` goes back to the drawn belt). The champion's round picture(s) and name are placed on the belt, with owner and stats under it.
- **Contender and rematch** now show on the belt card (a #1 contender chip, and a rematch owed with its deadline).
- **`/championship panel`**: the belt card with buttons. Everyone gets History, Defenses and Lineage. Admins also get Log match (pick the challenger from a dropdown, paged past 25, then who won), Set contender, Clear contender and Vacate (asks to confirm).
- **`/reign`**: `add` (an old reign with dates, a defenses count and notes), `edit`, `remove`, `add-defense` and `remove-defense` (a defense you type in by hand, with opponent, optional date and notes). Hand-entered defenses show in `/championship defenses` and add to the count.
- Database change: migration 015 (`title_images`, `reign_defenses`). The bot now has 17 commands.

## 2.13.0 — One show card per brand
- **One card per brand.** RAW and SmackDown each have a single show card instead of one per division. You never choose a division when adding a match: it comes from the wrestlers (a match can't mix divisions). Numbering restarts in each division and a division holds up to 15 matches (60 per show).
- **`/card post`** posts the card as one message per division, in the order Men's, Women's, Custom, Custom Women's (divisions with no matches are skipped). Under each picture it lists who is in each match and **pings the owners**, e.g. `@Ann (Ace) vs @Bo (Bolt)`, 🏆 title matches marked. Optional `division` posts just one; tale of the tape pictures are now opt-in with `tapes:true`.
- **`/card view`** shows the whole card with buttons: **Preview** (the real pictures, only you see them, nobody is pinged), **Post here**, and a dropdown to pick a match, then **Up / Down / Edit / Remove**. Edit swaps a wrestler from a dropdown of free, healthy wrestlers in that division (with Previous/Next pages past 25) and sets the title and stipulation from dropdowns.
- **`/card edit`** (new): swap one wrestler (`swap_out` / `swap_in`) and change the title or stipulation without removing the match. `-` clears a title or stipulation.
- **`/card auto`** books every division at once (`matches` is per division, default 3). Divisions that can't be booked (for example too few signed up) are skipped and listed.
- `/card remove`, `move`, `tape` and the optional `division` of `clear`/`recap`/`post` take the division plus the number.
- The show name and date belong to the whole card. `/card schedule` takes just the brand; the staff reminder and the newsletter list one entry per show.
- The automatic recap waits until every match on the whole card is logged, then posts one results picture per division and one written recap. `/card vote` covers all divisions.
- Your existing per-division cards are kept and show up as one card per brand when you install. Database change: migration 014.

## 2.12.0 — /character unclaim
- **`/character unclaim`** (admin) takes a character off its player. The character stays in the roster with no owner (shown as "Unclaimed"), keeping its name, picture, story and history. Give it to someone later with `/character transfer`.
- The old owner **keeps their wins and losses**; the new owner starts at 0-0 with the character.
- If the wrestler is a champion, on a team, in a signup, under contract or in a tournament, the bot lists what will happen and asks you to confirm with a button. Teams, signups and contracts are cleared (a team that drops below 2 members is disbanded and its tag titles become vacant). Singles titles stay on the character.
- Unclaimed wrestlers can't be booked in matches, cards, signups or tournaments, and `/card auto` and `/booking suggest` skip them.
- **`/character swap-division`** (admin) moves a wrestler to another division with their record and history. If they hold a title, are on a team, in a signup, a tournament or are #1 contender, the bot lists what will be cleared and asks you to confirm with a button.
- **Duplicate names are blocked.** `/character submit`, `assign` and `edit` refuse a name that already exists in the server (ignoring capitals, spaces, punctuation, accents and a leading "The"), and tell you who owns the existing one. Retired characters count, so you are pointed to `/character restore`. Denied characters don't count.
- New database change: migration 013 (one small column). Nothing existing changes.

## 2.11.0 — Old command names removed, stricter signups
- **The old separate commands are gone** (their features all live in the combined commands from 2.10): `/leaderboard` `/rankings` `/season` → `/standings`; `/roster` `/halloffame` `/injury` → `/directory`; `/matchmaking` `/signup` → `/booking`; `/contender` → `/championship contender-…`; `/newsletter` `/report` → `/admin newsletter …` and `/admin report`. 15 commands are left. `/help command:injury` (etc.) tells you where each one went. No data changed.
- **Signups are strict.** The newest signup guides booking from the moment it opens until you run **`/booking signup-done`** (or open a new signup). There is no 7-day timer, and closing a signup does not end it.
  - `/card auto` books **only** signed-up, healthy wrestlers. It books fewer matches if it has to, tells you how many it could build, and refuses if fewer than 2 signed up in that division. It never quietly pulls in everyone.
  - `/booking suggest` only suggests signed-up wrestlers. `include_everyone:true` ignores the signup; `/card auto use_signup:false` does the same for a card.
  - Opening a new signup finishes the old one. A signup with nobody in it books nobody.
  - The weekly staff report reminds you when a closed signup is still guiding booking.

## 2.10.0 — Tidier commands
Some commands now live together. **Nothing was removed and no data changed**: every old command still works exactly as before, so you can switch over at your own pace.
- **`/standings`** = `leaderboard`, `rankings`, `season-standings`, `season-recap`.
- **`/directory`** = `roster`, `hof-induct` `hof-remove` `hof-list` `hof-view` (Hall of Fame), `injury-add` `injury-clear` `injury-list`.
- **`/booking`** = `suggest`, `request` (matchmaking) and `signup-open` `signup-list` `signup-close` `signup-add` `signup-remove` (admins).
- **`/championship contender-challenge` `contender-award` `contender-revoke` `contender-list`** replace `/contender`.
- **`/admin newsletter add|list|remove|preview|post`** and **`/admin report`** replace `/newsletter` and `/report`.
- Admin-only parts stay admin-only wherever you find them. `/help` shows the combined commands and explains where an old name moved (`/help command:injury`).
- When you're happy, ask me to remove the old names and the list drops from 26 commands to 15.

## 2.9.0 — Show recaps, staff reports and contracts
- **Show recaps.** When the last match of a card is logged, the bot posts "That's a wrap!" with a written recap and the results picture (to your matches channel, or where you logged it). Each match gets a sentence: who won, how, the stipulation, title changes, defenses, and "their 3rd meeting, X leads the series 2-1". `/card recap` now includes the written version too. `/card auto-recap enabled:false` turns the automatic post off.
- **Weekly staff report.** Every Monday morning the staff channel gets idle wrestlers (30+ days), the busiest ones, thin divisions, titles that haven't been defended or are vacant, wrestlers passed over on signups, contracts ending soon and things waiting for you. `/report now` shows it any time (admins).
- **Contracts (just for fun).** `/contract offer` (admin) sets months, monthly pay and optional clauses; the wrestler's owner presses **Accept & sign** and the bot posts a signed contract graphic. Owners can ask for a new deal with `/contract request` and an admin approves with a button. `/contract view`, `list`, `free-agents`, `release`. Not everyone needs a contract and contracts never affect booking. Profiles show "Contract through ...".
- **Earnings.** Wrestlers under contract earn their monthly pay for the days they are signed, plus a bonus per win and an extra bonus per title-match win (`/contract bonuses`, defaults $500 and $2,000). `/contract earnings` is the career-earnings leaderboard. It is worked out from the matches, so undoing a match corrects it.
- **Warnings.** The staff channel is told 14 days before a contract ends and when it expires. Expired contracts only show as expired.
- Database: migration 012 runs by itself.

## 2.8.0 — Show signups
- **`/signup open`** posts a signup (title, optional deadline date, optional channel) with a **Sign up / change** button and a **Withdraw** button. Players pick any of their approved wrestlers from a private menu (every division at once, as many as they like) and can change their picks until it closes. The post shows who is in each division. Injured wrestlers aren't offered.
- **`/signup list`** (admins) shows who is available by division with records, champions and how many earlier shows they were passed over for. **`/signup add`** and **`remove`** let you sign someone up or take them off. **`/signup close`** locks it and sends the final list to the staff channel; a deadline closes it by itself after that day.
- **Matchmaking uses it.** `/matchmaking suggest` lists signed-up wrestlers first (📝) and wrestlers who were passed over before (⏭️); add `only_signed_up:true` to show only them. `/card auto` books from the signup (falls back to everyone, and says so, if fewer than 2 signed up in that division); `use_signup:false` ignores it. A signup counts for a week after it closes.
- **Passed over:** a wrestler who signed up for shows but hasn't wrestled since is moved up in booking until they get a match.
- Database: migration 011 runs by itself.

## 2.7.0 — Booking depth: stipulations, rematches, calendar, tournaments and more
- **Fix any reign, even ones the bot logged.** `/championship edit-reign` now works on every reign: won/lost dates, defenses, notes, the champion (wrestler, team or typed name) and an interim flag. `/championship remove-reign` also works on bot-logged reigns. The overlap check still stops two champions at once.
- **Stipulations, finishes and scores.** Every `/match log-...` and both `/championship log-...-title-match` commands take `stipulation` (pick Ladder, Hell in a Cell, Last Man Standing, Iron Man, Steel Cage... or type your own), `finish` (pinfall, submission, DQ, count-out, knockout, interference, escape, forfeit) and `score` (like 3-2 for Iron Man). They show on the result graphic. A stipulation planned on a `/card` carries over when you log the match. `/stats character` shows a record per stipulation and wins by finish. `/match edit` can change them later.
- **Rematch clause.** When a champion loses the belt they are owed a rematch (default 30 days). The result says so, `/championship rematches` lists who is owed one, the staff channel gets a reminder 3 days before it runs out, and it is ticked off when they get the match. `/admin rematches` turns it on/off and sets the days; `/championship waive-rematch` cancels one.
- **Title deadlines.** `/admin deadlines` warns staff when a belt has gone N days without a defense (once a week per belt) and can auto-vacate a belt when the champion has not wrestled at all for N days. `/championship watch` shows the days for every title.
- **Interim champions.** `/championship interim` crowns one (the old reign is ended and noted); `/championship unify` makes the real champion undisputed. Interim reigns are labelled everywhere.
- **Staff channel + booking calendar.** `/admin set-admin-channel` picks a private staff channel. `/card schedule` gives a card a show date, `/card upcoming` lists them, and from noon on show day the bot posts "Tonight's card" with the picture in the staff channel. `/admin set-timezone` makes dates and times follow your time zone.
- **Match of the Night vote.** `/card vote` posts a poll with a button per match logged from that card (one vote each, changeable). `/card vote-close` announces the winner; winners earn a profile badge.
- **Character depth (all optional).** `/character story` adds signature moves, a catchphrase, a finisher and a long story. Moves and catchphrase show on the profile card; a **Story & moves** button opens the full story page.
- **Badges, grand slam and career timeline.** Profile cards show achievement badges (undefeated, win milestones, hot streaks, multi-time champion, five-star classic, match of the night, tournament winner, grand slam). `/stats badges` lists them. `/championship grand-slam` shows who has held every title in a division. `/stats timeline` draws a career timeline picture.
- **Feuds.** `/feud start` `log` `view` `list` `heat` `end`: a storyline timeline per rivalry (your notes plus every match between the two) with a record and a heat meter that rises with recent matches and storyline moments and cools down over time.
- **Tournaments.** `/tournament create` `add` `start` `bracket` `advance` `cancel`: 4 to 16 singles wrestlers, random draw with byes, a bracket picture, and the bracket advances by itself when you log the match with `/match log-singles`. Optionally the winner is crowned champion of a title.
- **Weekly newsletter.** `/admin set-newsletter-channel` and the bot posts every Monday morning: championship news, stars of the week, match of the week, hottest feuds, upcoming cards, injuries, and your own lines. `/newsletter add` `list` `remove` `preview` `post`.
- **Bulk import.** `/admin import` brings in characters or past singles results from a CSV file, with a preview first (nothing saved until you add `apply:true`). `/admin import-template` sends example files.
- Database: migration 010 runs by itself.

## 2.6.0 — Pictures, rankings graphic, injuries, seasons
- **Easy picture upload.** Attach an image when you use `/character submit`, `assign` or `edit` (the new **picture** option), or use the new `/character picture` command. No link needed. The picture is saved inside the bot's database, so it never expires. Links still work too. Owners can change their own wrestler's picture; admins can change anyone's.
- **`/rankings` is now a picture**: the top 10 of a division with portraits, points, records, and CHAMPION / #1 CONTENDER tags. The dropdown still switches divisions.
- **`/stats user` is now a player card picture**: overall record, a record for each division, streaks, and all of the player's wrestlers (former ones are marked). Add `text:true` for the old text version.
- **Belt cards show the last 3 champions** with how long each held it.
- **Injuries** (`/injury add` `clear` `list`): a wrestler is out until a return date. Auto cards skip them, `/match` and `/card add` warn when you book them anyway, their profile shows an INJURED badge, and the bot posts in your matches channel when they are back.
- **Seasons** (`/season recap` and `/season standings`): a calendar-year view with top wrestlers and players, who held each title at the end of the year, and match of the year. Nothing is ever reset. If a Wrestler of the Month channel is set, the bot also posts last year's recap in January.
- Database: migrations 008 and 009 run by themselves.

## 2.5.1
- **`/roster division:`**: flip through every wrestler in a division, A to Z, as full profile cards with picture. **◀ Prev** and **Next ▶** buttons (it loops from Z back to A). Only the person who opened it can press the buttons, so two people can browse at once. Add `include_retired:true` to include retired wrestlers.

## 2.5.0 — Player records, factions and more
- **Records now follow the player.** Every match remembers who owned each wrestler at the time. `/stats user` shows a player's overall record plus one for each division (Men's, Women's, Custom, Custom Women's). Switching characters, or leaving and rejoining the server, never resets it. If a character is transferred, the old player keeps what they earned and the new player starts at 0-0 with it. A character's page shows the current owner's record, and "All owners" when it has changed hands. Old matches are credited to each character's current owner.
- **Factions** (`/faction`): groups of 3 to 8 wrestlers with a shared record and a graphic. Separate from tag teams: a wrestler can be in both, but only one faction.
- **Hall of Fame** (`/halloffame`): induct legends with a gold graphic showing their career.
- **Star ratings**: admins rate matches 1 to 5 stars with `/match rate`.
- **Wrestler of the Month**: posts on its own each month (set the channel with `/admin set-monthly-channel`) with the top wrestler, match of the month (from star ratings) and hottest rivalries. `/admin monthly-awards` posts it on demand. `/stats rivalries` shows the hottest rivalries any time.
- **Milestone shout-outs**: every 5th win in a row, big career win numbers, and "3-time champion" announcements appear with the match result. Turn off with `/admin milestones`.
- **Weekly backup**: `/admin backup action:Turn on` sends you spreadsheets (CSV files) of all records by DM every week. "Send one now" works too.
- **`/card request`**: put an approved player match request on a card.
- Database: migrations 006 and 007 run by themselves.

## 2.4.0 — Results, tapes and title history
- **Results follow the card.** When you log a match with `/match` that was booked on a RAW/SmackDown card, the slot is ticked off (✅) automatically and the result graphic gets the brand colour, show name and match number. Undoing the match un-ticks the slot. Nothing to do differently, just use `/match` as usual.
- **`/card recap`**: after the show, one graphic with every result. Winners are ringed in gold, unlogged matches show PENDING. Can post to another channel.
- **Tale of the tape**: `/stats tape` for any two wrestlers, `/card tape number:` for a slot, and `/card post` now attaches a tape to each title match automatically (turn off with `tapes:false`).
- **`/championship lineage`**: a timeline graphic of every champion of a title with reign lengths and defenses.
- **`/championship defenses`**: a champion's defense log (who they beat and when). Result graphics now say "(3rd defense)".
- Database: migration 005 (adds a link from card slots to logged matches). Runs by itself.

## 2.3.1
- Show cards (`/card view`, `/card post`) now list each wrestler's player (`@name`) under the wrestler's name, like the match and profile cards already did. Rows are a little taller to fit it.

## 2.3.0
- **`/help`**: lists every command with what it does. `/help command:match` shows all the subcommands of one command. Players only see what they can use; admins see everything (🔒 marks admin-only). It builds its list from the real commands, so it never goes out of date.
- **Server name on the cards**: your Discord server's name now appears small on the match, profile, team, belt and show cards ("<server> presents" on RAW / SmackDown cards). Nothing else about the cards changed.

## 2.2.0 — Match cards
- **`/card`: match card maker** (admins). Build a RAW (red) or SmackDown (blue) card for any division with up to **10 matches** and pick exactly who is in each one.
  Commands: `/card new` `add` `remove` `move` `view` `post` `clear`. Every match type works (singles, tag, triple threat, fatal 4-way, 5-way, 6-man, 8-man),
  with an optional title (championship matches get a gold frame) and a stipulation like "No DQ". A registered team's name shows above its members. Post it here or in another channel as one picture.
- **`/card auto`: card generator**. Books a card from recent matches: champion vs #1 contender (or a good recent winner) for title matches, rematches of recent results
  (tagged "Rematch", or "Rivalry" if they've met 2+ times lately), and fresh matchups for everyone else, favouring people who've faced each other least and players who haven't just fought.
  Title matches close the show. The result is a normal draft, so you can tweak it with `/card add`, `remove` and `move` before posting.
- **Finisher and entrance theme** on characters: new options on `/character submit`, `assign` and `edit`, shown on the profile card.
- The card is only a plan: nothing is logged and no stats change until you log the match with `/match`.

## 2.1.0
## 2.1.0
- New **Custom Women's** division with three titles: Golden Global Kingdom, Custom Women's Air Force, and Custom Women's Tag Team.
- Each player can now have **4** characters (approved + pending).

## 2.0.0 — The big revamp

**Updates are now easier.** The bot upgrades its own database and registers its own slash commands every time it starts.
You no longer run `npm run migrate` or `npm run deploy`. Copy the new files, `git push`, done.

### New
- **Registered tag teams** (`/team ...`): named teams with their own record, streaks, profile card and championship reigns. Book the exact same wrestlers on one side of a tag match and the bot credits the team automatically. A team that holds a tag title loses it when it splits or is disbanded.
- **Undo and edit** (`/match undo`, `/match edit`, `/match recent`): undoing a title match puts the belt back exactly as it was (and brings back the #1 contender it used up). Only the newest title match for a belt can be undone, so history can't get scrambled.
- **Title and #1 contender matches in all 8 log commands**: any match type (triple threat, fatal 4-way, tag...) now has optional `title` and `contender_for` fields.
- **Win-streak title shots**: every time a wrestler or team reaches a multiple of 3 wins in a row, the bot posts a prompt with a dropdown of eligible titles. An admin picks one (or dismisses it). Change the number with `/admin set-streak-threshold`.
- **Character tools**: `/character remove`, `transfer`, `retire` (now safe), `restore`, `edit`; alignment (face/heel) and a one-line bio.
- **New cards**: redesigned match, profile and team cards, plus a belt card (`/championship belt`). Fonts are bundled.
- **Stats**: `/stats head-to-head`, `versus` (player vs player), `opponents`, `history`, and a time-period filter.
- **Leaderboard**: 10 categories and a second dropdown for the time period. **`/rankings`**: division ladders (3 points per win, 1 per draw, last 90 days).
- **Matchmaking**: smarter `/matchmaking suggest` (looks at wrestler and player history, last meeting, champions, cooldowns) and `/matchmaking request` for players.
- **Admin settings**: `/admin set-cooldown` (hours and scope), `set-matches-channel`, `set-streak-threshold`, `settings`, `audit`.
- **Championship history tools**: backfill with a character, team or typed name; `edit-reign`, `remove-reign`; overlapping reigns are rejected.

### Fixed / safer
- The singles cooldown now only applies to regular singles matches (never title, #1 contender or tag matches) and can be overridden per match.
- Typing free text in a dropdown field gives a friendly message instead of a crash.
- Title matches check the division, tag-vs-singles rules, and that the champion is actually in the match.
- Tag title reigns belong to a team (one reign per team, not one per wrestler).
- Images are checked when added (https only, real picture, size limit, no private addresses) and cached.
- Autocomplete is much faster (usernames fetched in one batch and cached).
- Every admin action is written to an audit log.
