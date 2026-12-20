# Game ideas

Started 19 Dec 2026. The new games and bigger changes we discussed, each explained in full. The user first said to park them ("Don't build new games yet, just save the idea of it somewhere"), then the same day to build the ones already tried: "you can implement all games then if you already tried to build them. Maybe only trivia not".

| Idea | State |
| --- | --- |
| [Standings](#1-standings-sort-the-table) (sort a tournament's top 10) | built 19 Dec 2026; your own locks and sooner-scores-more points 20 Dec |
| [Cash Out](#2-cash-out-guess-the-prize-money) (guess the prize money) | built 19 Dec 2026; three-figure guesses ($1,250,000) 20 Dec |
| [Link Up](#3-link-up-connect-two-pros-through-teammates) (connect two pros through teammates) | built 19 Dec 2026; Hard is two famous ends and 2–3 known names between, 20 Dec |
| [Duo Match](#4-duo-match-pair-the-duos-of-one-tournament) (pair the duos of one tournament) | built 19 Dec 2026; **Team Match** with trios and squads 20 Dec (id `duo-match`) |
| [Trivia and player quiz pages](#5-trivia-and-a-quiz-page-per-player) | the game built 20 Dec 2026 (23 templates); quiz pages per player not built |
| [Higher or Lower: Mixed and earnings by year](#6-higher-or-lower-mixed-and-earnings-by-year) | built 19 Dec 2026 |
| [Other big changes](#7-other-big-changes) | ideas; the play streak is built |

The sections on the built games are kept as their design notes: what each was meant to do and what its check found.

---

## 1. Standings: sort the table

**The idea (the user's):** "a game like sort the table: you have a top 10 of a tournament and you have to sort it out."

**How a round goes.** You see the ten teams that finished 1st to 10th at one big event, shuffled. The event's name, month, region and mode (solo, duo, trio) are above the board. You put the teams back in the order they finished and press Check.

- A team in the right place turns green and locks.
- Every other team gets an arrow: ▲ "finished higher" or ▼ "finished lower". The arrow does not say how far, which is the puzzle.
- You keep moving and checking until all ten are right or your checks run out.

**Moving teams works on a phone.** Drag a row by its grip, tap two rows to swap them, or use the ▲ ▼ buttons on each row. There is no HTML drag-and-drop, which does nothing on phones.

**Levels.**

| Level | Events | Checks |
| --- | --- | --- |
| 🟢 Easy | the Global Championships, the 2019 World Cup (Solo and Duos), the Reload Elite Series, and the European and North American FNCS finals since 2024 | unlimited |
| 🟡 Medium | any European, North American or Brazilian FNCS final from any year, plus the Easy events | 3 |
| 🔴 Hard | every region, every year | 1 |

**Score out of 100.** Each team scores on where it ends: 10 in the right place, 6 one place off, 3 two off, 1 three off, 0 beyond.

**Hint: "Place one for me".** It moves the team that is furthest out to its real place and locks it. Up to 3 a round, and a team placed this way scores 5 instead of 10.

**End screen.** The real order with "you: 4" beside each team and the score. The share text is "FNCS 2024 Major 1: Europe: 7/10 in place, 84 pts" with a row of 🟩 (exact), 🟨 (one off) and ⬛ (otherwise).

**Second mode, Head to Head.** Ten quick pairs: an event and two teams from its top 30, and you tap the one that finished higher. Both placements show at once, then the next pair. Easy pairs are from famous events and at least 6 places apart; Medium 3 to 8 apart; Hard any final and 1 to 3 apart. Score out of 10.

**Which events qualify.** Places 1 to 10 all exist, each with a full team (1, 2 or 3 players for the mode), every player has a Liquipedia page (for names and flags), and the event has been played.

**Challenge link.** Sort mode carries the event and a seed, so a friend gets the same event in the same shuffle. Head to Head carries a seed for the same ten pairs.

---

## 2. Cash Out: guess the prize money

**The idea:** "The Price Is Right" for competitive Fortnite: how much prize money has this pro won? The user liked it but wanted a better name, hence Cash Out.

**How a game goes.** Five rounds, one player each. You see the handle, flag, country, current team and whether they are active or retired, and nothing that gives the number away. You set your guess with a slider or type it, then press "Lock in". The real number appears with your points and a one-line reaction ("Bang on", "Close", "Way off"), plus a bar showing both marks on the same scale.

**What you price** (a setup choice):

- **Career earnings:** everything they have won.
- **Earnings in one year:** "How much did Bugha win in 2019?" Only years with $1,000 or more.
- **Mix** (the default): a career or a single year, round by round.

**Levels.** 🟢 Easy: the names everyone knows. 🟡 Medium: the FNCS regulars too. 🔴 Hard: anyone with $1,000 or more on record. Nobody appears twice in a game.

**The input.**

- The slider runs on a log scale from $100 to $10M and snaps to round numbers ($12,000, $340,000, $1,200,000).
- The text box takes "250k", "1.2m", "$40,000" or "40,000" and moves the slider.
- − and + adjust the last step.

**Score: up to 100 a round, 500 a game.** Within 10% of the real number scores 100. Beyond that, what counts is how many times off you are, not how many dollars: twice too high costs the same as half too low, and five times off or more scores 0. (The formula: 100 × (1 − |ln(guess ÷ actual)| ÷ ln 5), never below 0.)

**Hint:** one per round, before you lock in. It shows one more fact, such as FNCS titles, best major finish ("Best major: 1st at FNCS 2024 Major 2: Europe") or best year, and that round then scores at most 80.

**End screen.** A table of the five (player, real, guess, points), the total, and a share row with one square per round: 🟩 90+, 🟨 60+, 🟧 30+, 🟥 below.

**Challenge link.** A seed that fixes the same five players (and years).

**A caveat to show in the rules:** the number is the prize money Liquipedia records from tournaments, not salaries or creator income.

---

## 3. Link Up: connect two pros through teammates

**The idea (the user's):** "Link up is a great idea, but let's have like FNCS teammates. Not just random people. So only through FNCS players (or World Cup, Globals etc, big tournament. Could be a DreamHack as well). And maybe difficulty by how difficult the path is and some clues obviously."

**How a round goes.** You get two pros who never played together, A and B. You build a chain from A to B: each player you name must have been on a team with the last player in your chain at a major (an FNCS grand final, the Globals, the 2019 World Cup Duos or the Reload Elite Series).

- Each link shows the event the two played together, for example "FNCS 2024 Major 2: Europe · 3rd".
- When the last player in your chain has played with B, the chain closes by itself and you win.
- Naming someone who was never their teammate costs a life, and you have three. The same wrong name twice costs nothing. Undoing a link is free.

**Score: stars against par.** Par is the shortest chain that exists. ⭐⭐⭐ at par, ⭐⭐ one link over, ⭐ beyond.

**Levels are set by how hard the path is,** as the user asked:

| Level | Players between A and B | Who is in the middle |
| --- | --- | --- |
| Easy | 1 | a famous pro does the job |
| Medium | 1 or 2 | known names can do it |
| Hard | 2 or 3 | anyone; one end may be a deep cut |

**Clues.**

- **Free:** A's and B's team majors (event and placement), in folded lists.
- **Hints:** three, each about the next player on a shortest chain from where you are: their country (and the event they shared with your last player), then their first letter and length, then their name. Each hint costs a star, never below one for a finished chain.

**What the check found** (on the data of 19 Dec 2026):

- **The graph:** 3,160 players and 6,663 teammate links from 164 team events. Solo events don't count, since nobody was a teammate there, and neither do events not played yet (the FNRC 2027 finals).
- **Puzzles per level:**

  | Level | Possible pairs |
  | --- | --- |
  | Easy | 747 |
  | Medium | about 32,000 |
  | Hard | about 149,000 |

- **Fairness:** every one of 300 test seeds per level made a fair puzzle, and following the hints always reaches par.

**DreamHack is not in it yet.** The game reads `career_path.json`, which only has the FNCS finals, World Cup, Globals, Reload Elite Series and FNRC. DreamHack results exist only in the raw `placements.json` (too big to load in the browser). Adding DreamHack means changing the data pipeline (`scripts/pipeline/derived.py`) so DreamHack team results are written into a derived file.

---

## 4. Duo Match: pair the duos of one tournament

**The idea:** the user: "Duo match isn't bad, but then for a specific tournament for example (and it better be FNCS or a popular tournament like duo World Cup)."

**How a round goes.** Twelve players from one duo tournament: an FNCS grand final, the Globals or the 2019 Duo World Cup. The event's name, year and region are shown above the board, for example "FNCS 2024 Major 3: Europe · six duos from the top 15". You pair them back into the six duos that played it.

- Tap a player, then their partner. A real duo locks in and shows where it finished.
- A wrong pair costs a life; the same wrong pair again costs nothing.
- When five duos are found, the last two players lock in by themselves.

**Levels.**

| Level | Events | Duos from | Lives | Hint |
| --- | --- | --- | --- | --- |
| 🟢 Easy | the World Cup, the Globals, the other LANs, and the European and North American finals; every player well known | top 15 | 4 | free |
| 🟡 Medium | European, North American and Brazilian finals, any year | top 30 | 3 | costs a life |
| 🔴 Hard | every region's finals and the LANs | top 50 | 2 | costs a life |

**Hint (one a round):** a player's partner's nationality, shown on their tile. Select a player first to ask about them, or the game picks the one it helps most with. It is never offered on your last life.

**Which duos.** A duo is two players who finished on one placement together, both with a Liquipedia page. Duos tied on a placement, and partners without a page, are left out. Two players with the same handle never appear on one board.

**What the check found:**

- **Events:** 86 duo events have been played. Easy has 35, Medium 43 and Hard 86.
- **Duos:** all 5,345 duos the levels can deal were checked against the raw placements, and every one is a real pair.
- **Challenge links:** a link rebuilds the identical board (checked in the browser too).

**Share text:** "🟢 FNCS 2024 Major 3: Europe: 6/6, 1 mistake" and a 🟩/🟥 row in placement order.

---

## 5. Trivia and a quiz page per player

**The idea (the user's):** "Do a trivia, but I need a lot of questions." And: "I like the idea of showing my website when they search for players."

### The game

Ten questions, four answers each. Tap one: it turns green or red, the right answer is shown with a one-line explanation from the data ("Bugha finished 1st at Fortnite World Cup Finals - Solo, Jul 2019"), then the next question. Score out of 10, then a recap and a share row of 🟩/🟥.

**"A lot of questions" without writing them by hand.** Questions are generated from the data by templates, so there are thousands. They are always correct and stay current with every data update. Each template is a question shape filled from the data:

1. Which country does X represent?
2. Which organisation has X played for? (wrong answers: well-known orgs X never played for)
3. Which organisation was X on in 2023? (from the org history in `bios.json`)
4. What is X's real name?
5. Who won EVENT? (wrong answers: other top-10 teams there)
6. Where did X finish at EVENT?
7. Who was X's teammate at EVENT?
8. How many FNCS titles has X won?
9. In which year did X win their first FNCS?
10. Which of these players has won the most prize money?
11. Which of these players is the youngest (or oldest)?
12. Which region does X compete in?
13. How much prize money has X won? (bands: under $10k, $10k–$100k, $100k–$1M, over $1M, used only when X is not near a band's edge)
14. In which year did X earn the most?
15. Which of these players is not from COUNTRY?
16. Which player has played the most FNCS grand finals?
17. Who won the most recent Global Championship, or the World Cup Solo?
18. Which of these organisations has the most total earnings?

Every wrong answer is checked against the data so it is never also right.

**Themes:** Everything (the default), One player, FNCS, World Cup & Globals, Organisations, Countries. Levels by how famous the players and events asked about are.

### The quiz page per player: what it means

Today Google only knows about your home page and the game pages, about 20 pages in all. Someone who searches "Peterbot quiz" or "how well do you know Peterbot" finds nothing of yours.

A quiz page per player means a real page for each well-known pro, at an address like `offspawn.app/quiz/peterbot`:

- **The heading:** "How well do you know Peterbot?"
- **Facts about them:** country, team, career earnings, FNCS titles. This is the text Google reads.
- **The quiz:** ten questions only about that player (their country, orgs, results, teammates, earnings, real name). If a player has fewer than ten, it fills up with questions about their usual teammates and events.

**Getting them into Google.** Each page is pre-rendered at build time, like the game pages are now (`scripts/prerender.ts`), with its own title, description and preview picture, and listed in the sitemap. A few hundred famous players means a few hundred more pages Google can show for player-name searches. That is the point of the idea: every pro's name becomes a way into the site.

**What it needs:**

- **Pure helpers:** `quizSlug(playerId)` ("peterbot"), `playerForSlug`, `quizPlayers(roster)` (who gets a page: famous enough, and at least ten questions about them) and `quizMeta(player)` (the title and description).
- **The page:** a `/quiz/:player` route in `src/App.tsx`.
- **The build:** quiz pages in `scripts/prerender.ts` and the sitemap, and a `quiz.png` preview card in `scripts/og-images.ts`.
- **A check script:** it generates thousands of questions and asserts four distinct options, exactly one right answer, no empty or "undefined" text, and at least ten questions for every player with a page.

---

## 6. Higher or Lower: Mixed and earnings by year

These are two additions to an existing game.

**Mixed mode.** Today you pick one category at the start (earnings, age, FNCS wins…), and every pair in the run compares that one thing. In Mixed, the category changes every round:

| Round | Shown | Hidden | The question |
| --- | --- | --- | --- |
| 1 | Bugha | Mongraal | who has earned more? |
| 2 | Mongraal | Peterbot | who is older? |
| 3 | Peterbot | Clix | who has more FNCS wins? |

The category for each round is shown big above the pair, so nobody is caught out. Why it's worth having: one run tests everything you know, it doesn't get repetitive, and it suits people who are strong on one stat and weak on another. The streak and the challenge link work the same; the seed fixes both the players and the categories.

**Earnings by year.** This would be a new category: "Who earned more in 2019?" rather than career totals. The data already has `earningsByYear` for every player (Tenite's "Top 10 earners in 2019" boards use it). It makes old pros relevant again: a 2019 star beats a 2025 champion on "earnings in 2019", but not on the career total.

**As built (19 Dec 2026):**

- **Mixed** draws each round's category from Age, Career Earnings, FNCS Wins and Earnings in 2026 (while it is offered), never the same one twice in a row, and only one the shown player has a value in. FNCS Finals is left out: it is hidden on the site, and it needs a file a challenge link cannot count on being loaded. Each pair is dealt by its own category's rules, so each round is as fair as in a single-category run. Mixed has its own best score; the record now keeps each pair's category.
- **Earnings in 2026** only, as the user asked ("add only 2026 for now"), and only for a while ("until like 10th January… maybe a little bit later"): `EARNINGS_YEAR = 2026` and `YEAR_EARNINGS_UNTIL = '2027-01-17'` in `higher-lower/engine.ts`. After that day it leaves the setup screen and Mixed, and a link to it opens the setup. Next season, move both constants. 1,713 players have 2026 prize money; players with none are left out.
- The 2026 money list is thin at the top, so long Easy runs used it up and were then dealt obvious pairs. The dealing now steers away from players with fewer than two non-obvious partners left. The other categories deal as before (FNCS Wins on Hard: 45 ties in the test runs, was 50).

---

## 7. Other big changes

These are ideas, roughly in the order they would help the site grow.

### Bring the dailies back, when there are players

The daily machinery is built and switched off (`LIVE_DAILY = []`), because a daily needs a crowd to talk about it.

- **When to switch it on:** when the dashboard shows steady daily visitors, for example 100 rounds a day for two weeks.
- **What to start with:** Higher or Lower, Fortnitedle and Tenite, the three most played.

### Player-to-player games (discussed 20 Dec 2026, not built)

The user: "something with players. Like link up and you can choose any 2 players to connect… Maybe even some kind of streak? So we go from player 1 to player 2 then if correct from player 2 to player and more." Ideas:

- **Link Up: your own pair.** Pick both ends with the player search ("Peterbot to Bugha"); the game says the shortest chain length (par) before you start, or that there is no chain. Shareable as a challenge.
- **Link Up: Relay (the streak).** Solve A→B, then B is the new start and a new target is dealt; how many links before you run out of lives. Ends get harder as the streak grows.
- **Six Degrees of Bugha.** A fixed hub: any player you name, connect them to Bugha (or the day's hub); a "Bugha number" for every pro.
- **Teammate chain — built 20 Dec 2026 as Link Up's ⛓️ Chain mode.** Name a teammate of X, then a teammate of that player, and so on, never repeating anyone; 3 lives, 25 links is a perfect chain, start from a random pro or pick your own.
- **Head to Head: you pick two.** Choose any two players and see who wins each category (earnings, FNCS wins, best Globals finish…) after you guess — Higher or Lower with your own pair.
- **Mystery path.** You see A, B and the number of steps; the middle players are blanks with hints (country, first letter).

### Player pages (beyond the quiz)

Note, 20 Dec 2026: Liquipedia told the owner the site may not offer the same functionality as Liquipedia, and a profile page per player (record, earnings, teammates) would be exactly that. So no player pages. What stays possible is a **quiz page per player** ("The Peterbot quiz": Trivia's One player theme with its own address), which is a game, not a profile.

`offspawn.app/player/peterbot` would be a page with a player's record: majors, earnings by year, teammates and orgs, with links to "Play the Peterbot quiz" and to the games they appear in. This is the same search idea as the quiz pages, and the two would link to each other. The data is all there already.

What it would be, in more detail (discussed 20 Dec 2026, not built):

- **Who gets one:** the few hundred best-known players (roster fame tier easy and medium), not all ~10,000: a thin page for an unknown player helps nobody and search engines punish thin pages.
- **What is on it:** the handle, real name, country and current org; career earnings and earnings by year (a small bar chart); every major with placement (FNCS, World Cup, Globals, LANs); the most frequent teammates, each linking to their own page; orgs over time; and links into the games ("Play Ready Up with Peterbot's teammates", the Trivia quiz about them, a Higher or Lower run).
- **How it is made:** pre-rendered static HTML at build time, like the game pages today (`scripts/prerender.ts`), with a title such as "Peterbot: Fortnite earnings, FNCS results and teammates", a description, `schema.org/Person` data, and the Liquipedia credit (CC BY-SA). Rebuilt with every data refresh.
- **Why:** people search for "Peterbot earnings", "Bugha teammates", "who won FNCS 2025". Each page is a way in from Google, and each ends with a game to play.
- **Cost:** one page template, a list of slugs, sitemap entries; the Trivia game already has `slug.ts` helpers for the quiz half.

### DreamHack and other big cups in the derived data — built 20 Dec 2026

**What was built** (the user: "DreamHack Open. Add it one hundred percent… Add it as a difficult leaderboard challenge… also add some Tenite and List categories like who qualed, who won… I also found Gamers8… Add big LANs, and I am not sure about mid size LANs. Maybe add them but if there are famous players"):

- Not as majors: a separate file, `side_events.json` (same shape as `career_path.json`), so Career Path, Link Up, Which Lobby and the rest are unchanged.
- The events: all 27 DreamHack Open finals (10 Europe, 10 NA East, 7 NA West); every other offline main event not run by Epic from 2018 with $100K+ (DreamHack's LANs, Gamers8 2022 and 2023, EWC 2024, the Australian Opens, WSOE 3, Red Bull Contested, The Milk Cup, Erazer, Games of the Future 2025); and a smaller one ($10K+) only if its top ten is well known (famous players count 1, known ones a half, average 0.45+): DreamHack Winter 2022 and 2023, Gotaga On Tour, AussieAntics' LAN. 51 events.
- Standings: on Hard, plus an "Events" choice, "🏟️ DreamHack & big LANs" (Easy the best-known LANs, Medium every LAN, Hard the DreamHack Opens too). Pyramid: a category of their own on Hard, ten drawn from the whole field.
- Tenite: a top 10 for each event that can be sorted (36), DreamHack Open wins, podiums, finals played and earnings by region, DreamHack earnings, earnings and wins at LANs Epic did not run. List: DreamHack Open winners (all and by region), players with N+ DreamHack Open finals per region, DreamHack LAN winners, Gamers8 and EWC winners, the field of each big LAN, DreamHack Open and FNCS winners.
- EWC 2024 and DreamHack Dallas 2024 gave places to more than one squad, so they have no top 10 to sort; their money still counts.

**Earnings boards added at the same time** ("for top 10 also add most earners, region, year specific"): FNCS earnings by year and by the finals' region, major-LAN earnings by players' region, earnings outside Epic's events, biggest single payday (one row per player), and a country's top earners by year where its tenth earner made $10K+ (113 boards, group "By country and year").

The notes from before it was built:

Right now only FNCS finals, the World Cup, the Globals, the Reload Elite Series and FNRC are majors. Adding DreamHack (and other well-known LANs and cups) to `career_path.json` through the pipeline would feed Link Up, Duo Match, Standings, Career Path and Tenite all at once. One open question first: which events count as big enough.

What the data has (looked up 20 Dec 2026, `tournaments.json`, 101 DreamHack entries):

- **DreamHack Open, online, 2020–2021 (tier 2):** 27 monthly Solo and Duo cups for Europe, NA East and NA West, about $2.35M in all (e.g. "DreamHack Open - August 2020: Europe", Solo, $133,600).
- **Cash Cup Extra Presented by DreamHack, 2021 (tier 4):** 18 online trio cups.
- **The LANs, tier 1 ($250k each):** San Diego 2023, Dallas 2023 and Summer 2023 (Duos), and Dallas 2024 (Squads, a UEFN mode, "ESL featuring Fortnite").
- **The LANs, tier 2:** Winter 2019 and Anaheim 2020 (Solo, $250k each), Summer 2022 Battle Royale and Zero Build Solo finals ($100k each), Atlanta 2022 (Solo, $100k), Winter 2022 (Solo, $99.8k), Dallas 2022 Final (Solo, $25k).
- **Smaller (tier 3–5):** Tours, Sevilla and Montreal 2018; Valencia 2018, 2022 and 2023; Melbourne, Atlanta and Winter 2023; Stockholm 2024; Birmingham and Atlanta 2026; plus many "Heat" qualifiers with no prize money.

Suggested cut: the tier 1 and tier 2 LANs and the DreamHack Open finals count as majors; the qualifiers, heats and Cash Cup Extra do not. It needs a change in `scripts/pipeline/derived.py` and a re-run, then a look at which games change.

### Rarest-answer game (like Krillion) — built as Deep Cut, 20 Dec 2026

Asked 20 Dec 2026: "I know that krillion is popular right now, should we add it?" Krillion is a general-knowledge game in which every correct answer scores, and the rarest correct answers score most; a fan-made Fortnite version, Fortillion, already exists for the game itself (skins, places, weapons).

A competitive-Fortnite take would be "name an FNCS winner nobody else will think of". The catch is the same as the dailies: rarity needs many players answering the same question. Until there is a crowd, rarity could be seeded from the fame tiers (naming Bugha scores 1, a Hard-tier winner scores 10) and switch to real answer counts once a question has, say, 200 answers. Not built; worth trying once daily traffic exists, perhaps as a daily.

### A "tournament weekend" mode

The "limited mode" in `PROJECT_GUIDE.md`. During a live event (Globals, an FNCS final), games would be built from that event's field and results as they come in. Event mode exists in code; what's missing is the daily data refresh during the event.

### Stats on the device

Built 20 Dec 2026: the play streak (🔥 in the header) and the "Your stats" page at `/stats` (linked from the streak, the home page and the footer). It is per browser, with no account: streak and best, days played, a 20-week calendar, rounds and win rate per game, bests, Tenite/List collections and the latest rounds. Finished rounds are logged locally from 20 Dec 2026 (`src/lib/play-log.ts`). An account could be attached later to carry it across devices.

---

## Adding a new game (for Trivia, or the next one)

1. The game in `src/games/<id>/`: a pure `engine.ts`, `<Name>Game.tsx`, its CSS, and `meta.ts` with the rules.
2. Its id in `GAME_IDS` and its payload in `GamePayloads` (`src/analytics/types.ts`). Trivia's was to be `{ theme: Ref; questions: { kind: string; text: string; correct: boolean }[]; score: number }`.
3. An entry in `GAMES` (`src/games/registry.ts`) with an `seo` title and description.
4. Share and challenge links (`ShareRound`, `useChallenge`), `sendStart` on every round (that also keeps the play streak) and `useRoundRecorder` at the end.
5. A `scripts/check-<id>.ts`; then `npx tsc --noEmit`, `npx tsx scripts/check-games.ts`, and a play in the browser, on a phone width too.
6. `npx tsx scripts/og-images.ts` for its preview picture.
7. Deploy the server with the site: it only accepts rounds from ids in `GAME_IDS`.
