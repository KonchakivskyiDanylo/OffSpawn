import { lazy, type ComponentType, type LazyExoticComponent } from 'react';
import { CASH_OUT_RULES } from './cash-out/meta';
import { DEEP_CUT_RULES } from './deep-cut/meta';
import { DUO_MATCH_RULES } from './duo-match/meta';
import { dayKey } from '@/daily/day';
import { EARNINGS_YEAR, YEAR_EARNINGS_UNTIL } from './higher-lower/meta';
import { LINK_UP_RULES } from './link-up/meta';
import { STANDINGS_RULES } from './standings/meta';
import { TRIVIA_RULES } from './trivia/meta';
import type { TermId } from './shared/glossary';
import { SHOW_STATUS } from './shared/pool';

/** A named block of rules, e.g. "Game modes". */
export interface RuleSection {
  title: string;
  items: string[];
  /**
   * About a setup choice — a mode, a level, who the pool is — and so left out
   * of the daily puzzle's rules, where there is nothing to choose.
   */
  practiceOnly?: boolean;
}

export interface GameMeta {
  /**
   * Stable key. Local best scores and the "seen the rules" flag hang off it, so
   * renaming a game changes its `title` and `slug` and leaves this alone.
   */
  id: string;
  /** URL path segment. */
  slug: string;
  title: string;
  /** One-line pitch for the home page card. */
  tagline: string;
  /**
   * The game's own page in search results: a title that says what the game is
   * to someone who has never heard of it, and the description under it. Without
   * one the title and tagline stand in. See `lib/seo.ts`.
   */
  seo?: { title: string; description: string };
  icon: string;
  /**
   * Short bullets shown in the "How to play" card and modal. Optional: a game
   * that explains itself with `intro` and `sections` needs no flat list.
   */
  rules?: string[];
  /**
   * Opening paragraphs above the bullets, for games whose rules read better as
   * prose than as a list.
   */
  intro?: string[];
  /** Grouped rules shown under their own headings, below `rules`. */
  sections?: RuleSection[];
  /**
   * The terms this game leans on — a major, a LAN, a nationality — defined
   * under "What the words mean". See `games/shared/glossary.ts`.
   */
  terms?: TermId[];
  /**
   * The rules of the daily puzzle, where they differ: the bullets that name a
   * level ("Easy: unlimited guesses") give way to the one level the daily is
   * played at. Sections marked `practiceOnly` are dropped there too.
   */
  daily?: { rules: string[] };
  /** Shows YouTube or Twitch counts somewhere, so its rules carry their source line (`SocialsNote`). */
  socials?: true;
  /**
   * Not ready to host: left off the home page and the side nav, and a
   * production build sends its address back home. A dev server still opens it
   * by URL, so it can be worked on; `check:games` still plays it. Delete the
   * flag to bring it back.
   */
  hidden?: boolean;
  Component: LazyExoticComponent<ComponentType>;
}

/**
 * Rules every game repeats, written once.
 *
 * Six of the ten share a setup step (see `components/PoolSetup`), so six
 * rules panels were about to say the same three paragraphs in three slightly
 * different ways. Higher or Lower and Tic Tac Toe left it for a single
 * Easy / Medium / Hard of their own (`LevelSetup`), and explain that instead.
 */
const POOL_SECTION: RuleSection = {
  title: 'Who comes up',
  practiceOnly: true,
  items: [
    'Random 🎲 — famous players and lesser-known ones, mixed.',
    SHOW_STATUS
      ? 'Choose 🎛️ — your own region, difficulty, and active or retired players.'
      : 'Choose 🎛️ — your own region and difficulty: Easy 🟢 famous names, Medium 🟡 regulars, Hard 🔴 deep cuts.',
  ],
};

export const GAMES: GameMeta[] = [
  {
    id: 'higher-lower',
    // `socials: true` comes back with the Twitch and YouTube categories (hidden since 13 Oct 2026).
    slug: 'higher-lower',
    title: 'Higher or Lower',
    tagline: 'Is the next player above or below? Keep the streak alive.',
    seo: {
      title: 'Fortnite Higher or Lower: pro earnings, FNCS wins and age',
      description:
        'Is the next competitive Fortnite player higher or lower? Compare pros on career earnings, FNCS wins and age, and keep your streak alive.',
    },
    icon: '📈',
    intro: [
      'Two players, one number: is the player on the right higher or lower than the one on the left?',
      'Example: in Career Earnings the left player has won $500K. You think the right one has won more? Tap Higher.',
    ],
    rules: [
      'Every right answer is a point and brings the next player.',
      'One wrong answer ends the run. Runs get harder as you go.',
    ],
    daily: {
      rules: [
        'Ten pairs, the same for everyone.',
        'A wrong answer does not end it: you play all ten, and your score is how many you got right.',
      ],
    },
    sections: [
      {
        title: 'Categories',
        items: [
          'Age — older or younger, by birthday.',
          'Career Earnings — all the prize money a player has won.',
          'FNCS Wins — regional FNCS grand finals won. Two players can be level here, zero included: then tap Equal.',
          ...(dayKey() <= YEAR_EARNINGS_UNTIL ? [`Earnings in ${EARNINGS_YEAR} — prize money won in ${EARNINGS_YEAR} alone.`] : []),
          '🔀 Mixed — a different category every round. Read the question above the pair.',
        ],
      },
      {
        title: 'Difficulty',
        practiceOnly: true,
        items: [
          'Easy 🟢 — players most fans know.',
          'Medium 🟡 — the regulars too, and closer pairs.',
          'Hard 🔴 — anyone, and close pairs early on.',
        ],
      },
      {
        title: 'Leaderboard',
        practiceOnly: true,
        items: [
          'Every category and level has its own. Log in and your best streak goes on it by itself.',
          'A round from a friend’s link does not count.',
        ],
      },
    ],
    // 'fncs-final' comes back with the FNCS Finals category (hidden since 13 Oct 2026).
    terms: ['earnings', 'age', 'fncs-title'],
    Component: lazy(() => import('./higher-lower/HigherLowerGame')),
  },
  {
    id: 'wordle',
    slug: 'fortnitedle',
    title: 'Fortnitedle',
    tagline: 'Guess the player’s name, letter by letter.',
    seo: {
      title: 'Fortnitedle: guess the competitive Fortnite player',
      description:
        'Wordle for competitive Fortnite: guess the pro player’s name in six tries, with the tiles showing how close each guess is.',
    },
    icon: '🟩',
    intro: [
      'Guess the player’s name in 6 tries. After each guess the tiles show how close you are.',
    ],
    rules: [
      '🟩 right letter, right place. 🟨 in the name, but somewhere else. Dark: not in the name.',
      'A guess can be any letters, it does not have to be a real player.',
      'Some names have digits: use 0–9 on the keyboard. From your third guess we tell you if this one does.',
      'Leave out spaces and symbols: “Th0mas HD” is TH0MASHD.',
      'Want it stricter? Under Choose, turn on player names only.',
    ],
    daily: {
      rules: [
        '🟩 right letter, right place. 🟨 in the name, but somewhere else. Dark: not in the name.',
        'A guess can be any letters, it does not have to be a real player.',
        'Some names have digits: use 0–9 on the keyboard. From your third guess we tell you if this one does.',
        'Leave out spaces and symbols: “Th0mas HD” is TH0MASHD.',
      ],
    },
    sections: [
      POOL_SECTION,
    ],
    terms: ['region'],
    Component: lazy(() => import('./wordle/WordleGame')),
  },
  {
    id: 'career-path',
    slug: 'career-path',
    title: 'Career Path',
    tagline: 'Name the player from their major results alone.',
    seo: {
      title: 'Fortnite Career Path: name the pro from their results',
      description:
        'A competitive Fortnite player’s results — FNCS grand finals, the Globals, the World Cup — revealed one at a time. Name the pro from their career alone.',
    },
    icon: '🗺️',
    intro: [
      'A player’s big results appear one at a time, up to eight. Name the player.',
      'You have 5 hearts. A wrong guess costs one and shows the next result. Skipping is free.',
    ],
    rules: [
      'A clue reads like this: “FNCS 2024 Major 2, Europe — 3rd”. Whose career is it?',
      'Results are from FNCS grand finals, the Globals and the World Cup.',
      'Stuck? Hints cost a heart each: 💡 who they played one of the results with, or 🌍 their country. You cannot spend your last heart.',
    ],
    sections: [
      {
        title: 'Game modes',
        practiceOnly: true,
        items: [
          'Order — the results come oldest first.',
          'Random — the results come from any year.',
        ],
      },
      POOL_SECTION,
    ],
    terms: ['major', 'global', 'lan'],
    Component: lazy(() => import('./career-path/CareerPathGame')),
  },
  {
    // Who Are Ya? until 14 Oct 2026 (the user: "rename it to ready up", not
    // Duo Finder, because "there are trio, squad tournaments as well"). The id
    // stays, so progress carries over; the old address redirects (`moved.ts`).
    id: 'who-are-ya',
    slug: 'ready-up',
    title: 'Ready Up',
    tagline: 'Name the player from the teammates they queue with.',
    seo: {
      title: 'Ready Up: guess the Fortnite pro from their teammates',
      description:
        'The teammates a competitive Fortnite player has entered tournaments with are revealed one by one. Name the pro from the company they keep.',
    },
    icon: '🤝',
    intro: [
      'A secret player’s teammates appear one at a time, up to eight. Name the player.',
      'You have 5 hearts. A wrong guess costs one and shows the next teammate. Skipping is free.',
    ],
    rules: [
      'The clues are people they have played several tournaments with.',
      'Stuck? Hints cost a heart each: 🔢 how many tournaments they played with one of the teammates, or 🌍 their country. You cannot spend your last heart.',
    ],
    daily: {
      rules: [
        'The clues are people they have played several tournaments with.',
        'Stuck? Hints cost a heart each: 🔢 how many tournaments they played with one of the teammates, or 🌍 their country. You cannot spend your last heart.',
      ],
    },
    sections: [
      POOL_SECTION,
    ],
    terms: ['teammates', 'tournament'],
    Component: lazy(() => import('./who-are-ya/WhoAreYaGame')),
  },
  {
    // Tenaball until 13 Oct 2026 (the user: a football name). The id stays, so
    // best scores and daily progress carry over; the old address redirects.
    id: 'tenaball',
    socials: true,
    slug: 'tenite',
    title: 'Tenite',
    tagline: 'Find all ten players in a top 10.',
    seo: {
      title: 'Tenite: name the competitive Fortnite top 10',
      description:
        'One competitive Fortnite leaderboard, ten empty slots: top earners, FNCS and LAN results, Div Cups, countries and organisations. Name all ten.',
    },
    icon: '🔟',
    intro: [
      'One top 10, ten empty slots. Name all ten.',
      'Example: “Top 10 by career earnings”. Type a player; if they are in the top 10, they land in their own place.',
    ],
    rules: [
      'Easy 🟢 — guess as often as you like.',
      'Hard 🔴 — 3 hearts, and every wrong name costs one.',
      'On a duos or trios board a slot is a whole team: name everyone in it.',
      'Some boards want a country, an organisation or a tournament. The box says which.',
      'Not sure what a board counts? Open “What counts here” under its title.',
    ],
    daily: {
      rules: [
        '5 hearts, and every wrong name costs one.',
        'On a duos or trios board a slot is a whole team: name everyone in it.',
        'Not sure what a board counts? Open “What counts here” under its title.',
      ],
    },
    sections: [
      {
        title: 'Picking a board',
        practiceOnly: true,
        items: [
          'Start with a popular one, or let Random choose.',
          'Below them are all the others: search, or filter by region, year, tournament, type, and what you have not played yet.',
        ],
      },
      {
        title: 'Ties',
        items: [
          'Each board says how it splits a tie. If 10th and 11th cannot be split, either one counts.',
          '11th place is a wrong answer, but we tell you how close it was.',
        ],
      },
    ],
    terms: [
      'tournament',
      'major',
      'lan',
      'lan-wide',
      'global',
      'fncs-title',
      'fncs-final',
      'nationality',
      'region',
      'org',
      'earnings',
      'age',
      'teammates',
    ],
    Component: lazy(() => import('./tenaball/TenaballGame')),
  },
  {
    id: 'list',
    socials: true,
    slug: 'list',
    title: 'List',
    tagline: 'Name as many players as you can before the clock runs out.',
    seo: {
      title: 'Fortnite List: name every pro before the clock runs out',
      description:
        'Ninety seconds to name as many competitive Fortnite players as you can: FNCS winners, Div Cup regulars, an organisation’s players, a country’s top earners.',
    },
    icon: '⏱️',
    intro: [
      'One list, 90 seconds. Name as many as you can.',
      'Example: “FNCS grand final winners — Europe”. Type a name and press Enter, then the next. Every right one adds 5 seconds.',
    ],
    rules: [
      'Easy 🟢 — wrong names cost nothing.',
      'Hard 🔴 — a wrong name takes 3 seconds off.',
      'Name everyone and you win on the spot.',
      'Not sure what a list counts? Open “What counts here” under its title.',
      'When time runs out you see who you missed.',
    ],
    daily: {
      rules: [
        'A wrong name takes 3 seconds off.',
        'Name everyone and you win on the spot.',
        'Not sure what a list counts? Open “What counts here” under its title.',
        'When time runs out you see who you missed.',
      ],
    },
    sections: [
      {
        title: 'Picking a list',
        practiceOnly: true,
        items: [
          'Start with a popular one, or let Random choose.',
          'Below them are all the others: search, or filter by region, year, tournament, type, and what you have not played yet.',
        ],
      },
    ],
    terms: [
      'field',
      'region',
      'nationality',
      'org',
      'fncs-title',
      'fncs-final',
      'major',
      'lan',
      'global',
      'earnings',
      'teammates',
    ],
    Component: lazy(() => import('./list/ListGame')),
  },
  {
    id: 'impostor',
    socials: true,
    slug: 'griefer',
    title: 'Griefer',
    tagline: 'Spot the players who actually belong.',
    seo: {
      title: 'Griefer: spot the Fortnite pros who really fit the rule',
      description:
        'A rule like “has played for NRG” or “has won a major LAN” and ten competitive Fortnite players. Find the ones who fit and leave the griefers.',
    },
    icon: '🕵️',
    intro: [
      'One rule, ten players. Some fit the rule, the rest are griefers. Find everyone who fits.',
      'Example: the rule is “has played for NRG”. Clix has, so pick that card.',
    ],
    rules: [
      'We do not say how many fit.',
      '“Has played for” means at any time, not only now.',
      'Afterwards every card shows what you got right, what you picked wrong and who you missed.',
    ],
    sections: [
      {
        title: 'Game modes',
        items: [
          'All at once — select everyone who fits, then Check. One wrong or missing and the round is lost.',
          'One by one — tap a player, then confirm. Keep going until you have them all; a griefer ends the round.',
        ],
      },
      POOL_SECTION,
    ],
    terms: ['org', 'fncs-title', 'lan', 'global', 'earnings', 'nationality', 'region'],
    Component: lazy(() => import('./impostor/ImpostorGame')),
  },
  {
    // Tic Tac Toe until 14 Oct 2026: a 3×3 grid of boxes, and a Fortnite term.
    // The id stays; the old address redirects (`moved.ts`).
    id: 'tic-tac-toe',
    socials: true,
    slug: 'box-fight',
    title: 'Box Fight',
    tagline: 'Fill the grid with players who match both conditions.',
    seo: {
      title: 'Box Fight: Fortnite tic tac toe with pro players',
      description:
        'Fill a 3×3 grid with competitive Fortnite players who fit both their row and their column: country, region, organisation, FNCS titles, LANs and earnings.',
    },
    icon: '⭕',
    intro: [
      'Fill the 3×3 grid. Every cell needs a player who fits both its row and its column.',
      'Example: the row says United States, the column says Sentinels. Bugha fits both.',
    ],
    rules: [
      'Type a name and we place it. If it fits more than one cell, you choose.',
      'A player who fits no open cell costs a heart.',
      'Each player can be used once.',
    ],
    daily: {
      rules: [
        '3 hearts. A player who fits no open cell costs one.',
        'Type a name and we place it. If it fits more than one cell, you choose.',
        'Each player can be used once.',
      ],
    },
    sections: [
      {
        title: 'Difficulty',
        practiceOnly: true,
        items: [
          'Easy 🟢 — famous players can fill it. 3 hearts.',
          'Medium 🟡 — you will need the regulars too. 3 hearts.',
          'Hard 🔴 — rarer combinations. 1 heart.',
        ],
      },
      {
        title: 'What the categories mean',
        items: [
          'Won EU FNCS, Won FNCS in 2023 — a regional FNCS grand final. Winning the Globals does not count here.',
          'Won FNCS with Peterbot — was on the same winning team.',
          'FNCS winner before 16 — their age on the day of the final.',
          'Won FNCS back to back — two FNCS in a row.',
          'Won majors back to back — the same, but the Globals and LANs are in the row too.',
          'Played an event — was there, whatever the result.',
        ],
      },
    ],
    terms: ['nationality', 'region', 'org', 'fncs-title', 'lan', 'global', 'major', 'earnings', 'age', 'div-cup', 'fpe'],
    Component: lazy(() => import('./tic-tac-toe/TicTacToeGame')),
  },
  {
    // Connections until 14 Oct 2026: four groups of four, like squads. The id
    // stays; the old address redirects (`moved.ts`).
    id: 'connections',
    socials: true,
    slug: 'squads',
    title: 'Squads',
    tagline: 'Sort 16 players into the 4 squads they belong to.',
    seo: {
      title: 'Squads: Fortnite connections with pro players',
      description:
        'Sixteen competitive Fortnite pros, four hidden groups: a country, an organisation, an FNCS title, an earnings bracket. Sort them into their squads.',
    },
    icon: '🧩',
    intro: [
      '16 players, four hidden groups of four. Find the four players who have something in common.',
      'Example: four players who have all played for the same organisation. Select them and submit.',
    ],
    rules: [
      'A right group locks in and shows what connects it.',
      'You have 5 hearts. A wrong group costs one, and we tell you when three of the four were right.',
      'Every player belongs to one group only.',
      'Stuck? 💡 tells you what one group has in common, not who is in it. It costs a heart, and you cannot spend your last one.',
    ],
    sections: [
      POOL_SECTION,
    ],
    terms: ['nationality', 'region', 'org', 'fncs-title', 'lan', 'major', 'earnings'],
    Component: lazy(() => import('./connections/ConnectionsGame')),
  },
  {
    id: 'guess-the-player',
    socials: true,
    slug: 'guess-the-player',
    title: 'Guess the Player',
    tagline: 'Narrow down the secret player attribute by attribute.',
    seo: {
      title: 'Guess the Fortnite Player: find the pro by region, age and earnings',
      description:
        'Guess any competitive Fortnite player and see how they compare with the secret one: region, country, age, earnings, FNCS wins. Close in on the pro.',
    },
    icon: '🎯',
    intro: [
      'Find the secret player. Guess anyone, and every column shows how they compare.',
      'You have 8 guesses.',
    ],
    rules: [
      'Green is a match, red is not.',
      '▲ the secret player’s number is higher, ▼ lower. Example: you guess someone aged 20 and see ▲. The secret player is older.',
      '“Major together” is green if the two have been on the same team at a major.',
      'Country compares the first nationality of each player.',
    ],
    sections: [
      {
        title: 'Feedback style',
        items: [
          'Direction — arrows on age, FNCS wins and finals too. Easier.',
          'Exact — those are only right or wrong.',
        ],
      },
      POOL_SECTION,
    ],
    terms: ['region', 'nationality', 'age', 'earnings', 'fncs-title', 'fncs-final', 'teammates'],
    Component: lazy(() => import('./guess-the-player/GuessThePlayerGame')),
  },
  {
    id: 'pyramid',
    socials: true,
    slug: 'pyramid',
    title: 'Pyramid',
    tagline: 'Sort ten players into order, best at the top.',
    seo: {
      title: 'Fortnite Pyramid: rank ten pros by earnings, FNCS wins and age',
      description:
        'Ten competitive Fortnite players and one category: career earnings, FNCS titles, finals played, age or one tournament’s finishers. Sort them into the pyramid.',
    },
    icon: '🔺',
    intro: [
      'Ten players, one category. Sort them into the pyramid, number 1 at the top, then check.',
      'Example: for FNCS wins the player with the most goes on top. For age, the youngest.',
    ],
    rules: [
      'Tap two players to swap them, or drag one onto another.',
      'After a check, green players are right and stay put. Red ones have to move.',
      'Two players with the same number can go either way round.',
      'Stuck? 💡 shows the number of a player you choose. Three a round, free.',
    ],
    sections: [
      {
        title: 'Difficulty',
        items: [
          'Easy 🟢 — famous players. Check as often as you like.',
          'Medium 🟡 — the regulars too, closer together. The second wrong check ends it.',
          'Hard 🔴 — anyone, closer still. One check.',
        ],
      },
    ],
    terms: ['fncs-final', 'fncs-title', 'earnings', 'age'],
    Component: lazy(() => import('./pyramid/PyramidGame')),
  },
  {
    id: 'bingo',
    socials: true,
    slug: 'bingo',
    title: 'Bingo',
    tagline: 'Players are dealt one by one — put each on a square or skip, and fill all 16.',
    seo: {
      title: 'Fortnite Bingo: fill the card with competitive Fortnite pros',
      description:
        'Pro players are dealt one at a time. Put each on a square they fit (country, organisation, FNCS winner, LAN player) or skip them, and fill all sixteen.',
    },
    icon: '🎱',
    intro: [
      'A card of 16 squares and one player at a time. Tap a square the player fits, or skip them. Fill the card to win.',
      'Example: Bugha comes up and the card has “From United States”. Tap it.',
    ],
    rules: [
      'Skipping is free. Some players fit nothing on your card.',
      'If a player fits several squares, think about which one will be harder to fill later.',
      'Your best is your fastest full card: fewest players, or fewest seconds in Timed.',
    ],
    sections: [
      {
        title: 'Modes',
        items: [
          'Deck 🃏 — a set number of players. A wrong square costs you the next player too.',
          'Timed ⏱️ — against the clock. A wrong square takes 3 seconds off.',
          'Endless ♾️ — no clock and no limit on players. A wrong square costs a heart.',
        ],
      },
      {
        title: 'Difficulty',
        items: [
          'Easy 🟢 — famous players. Deck 40, Timed 2:00, Endless 10 hearts.',
          'Medium 🟡 — the regulars too. Deck 35, Timed 1:45, Endless 7 hearts.',
          'Hard 🔴 — anyone. Deck 30, Timed 1:30, Endless 5 hearts.',
        ],
      },
    ],
    terms: ['nationality', 'region', 'org', 'fncs-title', 'fncs-final', 'major', 'lan', 'global', 'earnings', 'teammates'],
    Component: lazy(() => import('./bingo/BingoGame')),
  },
  // The seven below were added on 2 Oct 2026 from the user's roadmaps, hidden
  // until 24 Nov 2026, when every game was opened as it was. They open on
  // `LevelSetup`, with the pools in `games/shared/levels.ts`.
  {
    // Hidden 27 Dec 2026 (the user: "I don't think it's a great game for now. Maybe
    // in the future, when more people have careers").
    id: 'curveball',
    hidden: true,
    slug: 'curveball',
    title: 'Curveball',
    tagline: 'A career’s prize money drawn as a curve, one year at a time. Whose is it?',
    seo: {
      title: 'Curveball: guess the Fortnite pro from their earnings curve',
      description:
        'A competitive Fortnite player’s prize money drawn year by year. Name the pro from the shape of their career before the curve runs out.',
    },
    icon: '📉',
    intro: [
      'A player’s prize money is drawn as a curve, one year at a time. Name the player.',
      'A wrong guess or a skip draws the next year. When the curve runs out, so do your guesses.',
    ],
    rules: [
      'Up is more money that year. A flat stretch at the bottom is a year without any.',
      'Stuck? Once a round you can see their country. It costs a guess.',
    ],
    sections: [
      {
        title: 'Difficulty',
        items: [
          'Easy 🟢 — famous players.',
          'Medium 🟡 — the regulars of the scene too.',
          'Hard 🔴 — anyone.',
        ],
      },
    ],
    terms: ['earnings'],
    Component: lazy(() => import('./curveball/CurveballGame')),
  },
  {
    id: 'org-chart',
    slug: 'org-chart',
    title: 'Org Chart',
    tagline: 'Name the organisation from the players who wore its jersey.',
    seo: {
      title: 'Org Chart: guess the Fortnite organisation from its players',
      description:
        'An esports organisation’s competitive Fortnite players revealed one at a time. Name the org: FaZe, NRG, Guild, Falcons and hundreds more.',
    },
    icon: '🏢',
    intro: [
      'An organisation’s players appear one at a time, up to eight. Name the organisation.',
      'You have 5 hearts. A wrong guess costs one and shows the next player. Skipping is free.',
    ],
    rules: [
      'Past and present players both count.',
      'Stuck? Hints cost a heart each: 🌍 its region, 📅 the year it was founded, 💰 its prize money. You cannot spend your last heart.',
    ],
    sections: [
      {
        title: 'Clues',
        items: [
          'Full dates — when each player joined and left.',
          'Joined — only when they joined.',
          'Names only — the hardest.',
        ],
      },
      {
        title: 'Difficulty',
        items: [
          'Easy 🟢 — the biggest organisations.',
          'Medium 🟡 — well-known ones too.',
          'Hard 🔴 — any organisation.',
        ],
      },
    ],
    terms: ['org', 'region', 'earnings'],
    Component: lazy(() => import('./org-chart/OrgChartGame')),
  },
  {
    id: 'contextinho',
    slug: 'contextinho',
    title: 'Contextinho',
    tagline: 'Every guess gets a rank. How close are you to the secret player?',
    seo: {
      title: 'Contextinho: find the secret Fortnite pro by how close your guesses are',
      description:
        'Guess any competitive Fortnite player and see how close they are to the secret one — teammates, rivals, country, era — ranked out of every pro on record.',
    },
    icon: '🌡️',
    intro: [
      'Find the secret player. Every guess gets a rank: #1 is the answer, #2 is the player most like them, and so on.',
      'Example: your guess is #900, the next one #40. What does the second player have that the first does not?',
    ],
    rules: [
      'Guess as often as you like. The fewer guesses, the better.',
      'Stuck? A hint names a player closer to the answer than your best guess.',
      'Players are alike when they have played together, met at the top of the same tournaments, or share an era, an organisation, a country or a region.',
    ],
    daily: {
      rules: [
        'One secret player a day, the same for everyone.',
        'Guess as often as you like. The fewer guesses, the better.',
        'Stuck? A hint names a player closer to the answer than your best guess. It counts as a guess.',
      ],
    },
    sections: [
      {
        title: 'Difficulty',
        practiceOnly: true,
        items: [
          'Easy 🟢 — a famous player.',
          'Medium 🟡 — a regular of the scene.',
          'Hard 🔴 — could be anyone.',
        ],
      },
    ],
    terms: ['teammates', 'fncs-title', 'lan', 'major', 'org', 'nationality', 'region', 'age'],
    Component: lazy(() => import('./contextinho/ContextinhoGame')),
  },
  {
    id: 'rewind',
    slug: 'rewind',
    title: 'Rewind',
    tagline: 'Put competitive Fortnite history back in order.',
    seo: {
      title: 'Rewind: put competitive Fortnite history in order',
      description:
        'World Cup wins, first FNCS finals, signings, record years: moments from competitive Fortnite history. Put them back in order, oldest first.',
    },
    icon: '⏪',
    intro: [
      'Moments from competitive Fortnite, shuffled. Put them in order, oldest at the top, then check.',
      'Example: Bugha won the World Cup before Chapter 2 began, so that card goes higher.',
    ],
    rules: [
      'Drag a card, tap two to swap them, or use the arrows.',
      'After a check, green cards are right, stay put and show their date.',
    ],
    sections: [
      {
        title: 'Difficulty',
        items: [
          'Easy 🟢 — 7 moments, far apart. Check as often as you like.',
          'Medium 🟡 — 8 moments, closer together. The second wrong check ends it.',
          'Hard 🔴 — 10 moments, closer still. The second wrong check ends it.',
        ],
      },
    ],
    terms: ['fncs-title', 'fncs-final', 'global', 'lan', 'org', 'earnings'],
    Component: lazy(() => import('./rewind/RewindGame')),
  },
  {
    id: 'irl',
    socials: true,
    slug: 'irl',
    title: 'IRL',
    tagline: 'A real name. Which player is behind it?',
    seo: {
      title: 'IRL: guess the Fortnite pro from their real name',
      description:
        'A real name from the competitive Fortnite scene. Which pro player is behind it? Clues follow: nationality, age, organisations, titles.',
    },
    icon: '🪪',
    intro: [
      'You get a real name. Name the player behind it.',
      'A wrong guess or a skip adds a clue: nationality, age, organisations, titles, and at the end what their player name looks like.',
    ],
    rules: [
      'Answer with the name they play under.',
    ],
    sections: [
      {
        title: 'Difficulty',
        items: [
          'Easy 🟢 — famous players.',
          'Medium 🟡 — the regulars of the scene too.',
          'Hard 🔴 — anyone.',
        ],
      },
    ],
    terms: ['nationality', 'org', 'fncs-title', 'earnings', 'teammates', 'major'],
    Component: lazy(() => import('./irl/IrlGame')),
  },
  {
    id: 'transfer-window',
    slug: 'transfer-window',
    title: 'Transfer Window',
    tagline: 'Every org a player signed for. Who made the moves?',
    seo: {
      title: 'Transfer Window: guess the Fortnite pro from their organisations',
      description:
        'Every organisation a competitive Fortnite player signed for, one at a time. Name the pro who made the moves.',
    },
    icon: '🔁',
    intro: [
      'The organisations a player has been in appear one at a time, oldest first. Name the player.',
      'You have 5 hearts. A wrong guess costs one and shows the next move. Skipping is free.',
    ],
    rules: [
      'Each card shows when they were there. A 🏆 is a regional FNCS won with that organisation.',
      '“2 spells” means they left and came straight back.',
      'Stuck? Hints cost a heart each: 🌍 their country, 🏆 their FNCS titles, 💰 their prize money. You cannot spend your last heart.',
    ],
    sections: [
      {
        title: 'Difficulty',
        items: [
          'Easy 🟢 — famous players.',
          'Medium 🟡 — the regulars of the scene too.',
          'Hard 🔴 — anyone.',
        ],
      },
    ],
    terms: ['org', 'fncs-title', 'earnings'],
    Component: lazy(() => import('./transfer-window/TransferWindowGame')),
  },
  {
    id: 'which-lobby',
    slug: 'which-lobby',
    title: 'Which Lobby?',
    tagline: 'The leaderboard fills from the bottom up. Name the tournament.',
    seo: {
      title: 'Which Lobby? Guess the Fortnite tournament from its leaderboard',
      description:
        'An FNCS or LAN leaderboard revealed from the bottom up, the winner last. Name the competitive Fortnite tournament: the round and the region.',
    },
    icon: '🏟️',
    intro: [
      'A tournament’s leaderboard fills from the bottom up, the winner last. Name the tournament.',
      'Example: you know that duo and the year they played together? Pick the round, then the region.',
    ],
    rules: [
      'A wrong guess shows the next team, says if the tournament was earlier or later, and if you had the region right.',
    ],
    sections: [
      {
        title: 'Difficulty',
        items: [
          'Easy 🟢 — LANs, and finals in Europe and North America.',
          'Medium 🟡 — more regions.',
          'Hard 🔴 — every region.',
        ],
      },
    ],
    terms: ['major', 'lan', 'global'],
    Component: lazy(() => import('./which-lobby/WhichLobbyGame')),
  },
  // The four below were added on 19 Dec 2026 (the user: "Add standings… Price is
  // right I like as well, but better name… Link up… only through FNCS players…
  // Duo match… for a specific tournament"). Their rules live in each game's
  // meta.ts. GAME_IDEAS.md has the thinking behind them.
  {
    id: 'standings',
    slug: 'standings',
    title: 'Standings',
    tagline: 'A tournament’s top 10, shuffled. Put it back in order.',
    seo: {
      title: 'Standings: sort the FNCS and World Cup top 10 | Fortnite quiz',
      description:
        'The top ten of an FNCS grand final, the Globals or the World Cup, shuffled. Put the competitive Fortnite teams back in the order they finished.',
    },
    icon: '🏆',
    ...STANDINGS_RULES,
    Component: lazy(() => import('./standings/StandingsGame')),
  },
  {
    id: 'cash-out',
    slug: 'cash-out',
    title: 'Cash Out',
    tagline: 'How much prize money has this pro won? Guess close.',
    seo: {
      title: 'Cash Out: guess how much Fortnite pros have earned',
      description:
        'Five competitive Fortnite pros, one question each: how much prize money have they won, in their career or in one year? The closer your guess, the more you score.',
    },
    icon: '💰',
    ...CASH_OUT_RULES,
    Component: lazy(() => import('./cash-out/CashOutGame')),
  },
  {
    id: 'link-up',
    slug: 'link-up',
    title: 'Link Up',
    tagline: 'Connect two pros through their major teammates, or chain teammates as far as you can.',
    seo: {
      title: 'Link Up: connect two Fortnite pros through their FNCS teammates',
      description:
        'Two competitive Fortnite pros who never played together. Link them through teammates from FNCS grand finals, the Globals and the World Cup, in as few steps as you can.',
    },
    icon: '🔗',
    ...LINK_UP_RULES,
    Component: lazy(() => import('./link-up/LinkUpGame')),
  },
  {
    id: 'duo-match',
    slug: 'duo-match',
    // Was Duo Match; trios and squads since 20 Dec 2026 (the user: "Why only duo match. Let's have everything").
    // The id and slug stay `duo-match`, so old links and stored rounds still match.
    title: 'Team Match',
    tagline: 'Players from one tournament. Put them back into their duos, trios or squads.',
    seo: {
      title: 'Team Match: sort the Fortnite pros into their FNCS duos, trios and squads',
      description:
        'Players from one FNCS final, the Globals or the World Cup. Put the competitive Fortnite pros back into the duos, trios or squads that played it.',
    },
    icon: '👯',
    ...DUO_MATCH_RULES,
    Component: lazy(() => import('./duo-match/DuoMatchGame')),
  },
  // 20 Dec 2026 (the user: "Do a trivia, but I need a lot of questions"; "Add trivia").
  {
    id: 'trivia',
    slug: 'trivia',
    title: 'Trivia',
    tagline: 'Ten questions on competitive Fortnite, built from the real record.',
    seo: {
      title: 'Fortnite Trivia: a competitive Fortnite quiz on FNCS, the World Cup and the pros',
      description:
        'Ten questions on competitive Fortnite: FNCS winners, World Cup results, the pros’ teams, countries and earnings. Thousands of questions, all built from the real record.',
    },
    icon: '❓',
    ...TRIVIA_RULES,
    Component: lazy(() => import('./trivia/TriviaGame')),
  },
  // 20 Dec 2026 (the user: "it's for daily, and do it in the beginning of the
  // website… let's start with earnings and maybe something else"). Seven questions
  // a day for everyone since 24 Dec 2026 (it was one), with its own day logic (`deep-cut/questions.ts`): it is
  // not one of the `LIVE_DAILY` games, which stay off. Top of the home page.
  {
    id: 'deep-cut',
    slug: 'deep-cut',
    title: 'Deep Cut',
    tagline: 'Seven questions a day, 25 seconds each. Name the pro nobody else will.',
    // "Krillion-style" in the search text only as a description of the kind of
    // game, never as its name, and the page says it is not connected to Krillion
    // (the user, 20 Dec 2026: "Can you have it at least somewhere… I need it").
    seo: {
      title: 'Deep Cut: a Krillion-style daily Fortnite game — name the pro nobody else will',
      description:
        'A Krillion-style daily game for competitive Fortnite: seven questions, 25 seconds each. Name a $1M+ earner, an FNCS winner, a FaZe player. The rarer your answer, the more points.',
    },
    icon: '💎',
    ...DEEP_CUT_RULES,
    Component: lazy(() => import('./deep-cut/DeepCutGame')),
  },
];

/**
 * The games a newcomer sees first on the home page, in this order (the user,
 * 19 Dec 2026: "the most popular are higher lower, fortnitedle… I like tenite").
 * The other three are the quickest to learn of the rest: one secret player,
 * clues one at a time. The rest follow under "More games". Ids, so a rename
 * does not lose a place; a hidden game is skipped.
 */
export const START_HERE: readonly string[] = ['higher-lower', 'wordle', 'tenaball', 'who-are-ya', 'career-path', 'guess-the-player'];

/**
 * Games shown under "New" on the home page, with a New tag, until the day
 * given ("YYYY-MM-DD", exclusive). After it they drop into their group below.
 */
export const NEW_UNTIL: Readonly<Record<string, string>> = {
  standings: '2027-01-20',
  'cash-out': '2027-01-20',
  'link-up': '2027-01-20',
  'duo-match': '2027-01-20',
  trivia: '2027-01-20',
};

/**
 * "More games" on the home page, grouped by what you do in them, instead of
 * one flat list of eighteen (20 Dec 2026, the user: "Think about … overall
 * design, maybe improve something"). Ids; a game in `START_HERE` or still
 * new is shown there instead, and a game in no group lands in a last "More".
 */
export const HOME_GROUPS: readonly { title: string; blurb: string; ids: readonly string[] }[] = [
  {
    title: 'Who is it?',
    blurb: 'One secret answer, clue by clue.',
    ids: ['curveball', 'irl', 'transfer-window', 'contextinho', 'org-chart', 'which-lobby'],
  },
  {
    title: 'Grids and groups',
    blurb: 'Fit players into squares, squads and teams.',
    ids: ['tic-tac-toe', 'connections', 'bingo', 'impostor', 'duo-match'],
  },
  {
    title: 'Put it in order',
    blurb: 'Rank them, sort them, rebuild the standings.',
    ids: ['pyramid', 'rewind', 'standings'],
  },
  {
    title: 'Quick-fire',
    blurb: 'Against the clock, or ten questions and done.',
    ids: ['list', 'trivia', 'cash-out', 'link-up'],
  },
];

/** The line every daily puzzle's rules open with. */
export const DAILY_LINE =
  'One puzzle a day, the same for everyone. A new one at midnight, Central European time.';

/**
 * The rules as one mode shows them: the daily puzzle's own bullets and none of
 * the setup sections, or everything as written for practice.
 */
export function rulesFor(
  game: GameMeta,
  daily: boolean,
): { intro: string[]; rules: string[]; sections: RuleSection[] } {
  const sections = game.sections ?? [];
  if (!daily) return { intro: game.intro ?? [], rules: game.rules ?? [], sections };
  return {
    intro: [...(game.intro ?? []), DAILY_LINE],
    rules: game.daily?.rules ?? game.rules ?? [],
    sections: sections.filter((section) => !section.practiceOnly),
  };
}

/** The games players see — everything not `hidden`. */
export const VISIBLE_GAMES: GameMeta[] = GAMES.filter((game) => !game.hidden);

/** Whether a hidden game's page opens at all: on a dev server, yes; on the live site, no. */
export const OPEN_HIDDEN = import.meta.env?.DEV === true;

/**
 * A game by its URL slug or its id.
 *
 * Both, because they can differ: a rename changes `slug` and leaves `id` alone
 * so local best scores survive it, and the game components ask for themselves
 * by id (`getGame('wordle')` inside Fortnitedle). Slug wins on a tie, so the
 * router always resolves to the game whose URL was actually requested, and a
 * link to a game's old slug — which is still its id — keeps working.
 */
export function getGame(key: string): GameMeta | undefined {
  return GAMES.find((game) => game.slug === key) ?? GAMES.find((game) => game.id === key);
}
