import type { GameMeta } from '../registry';

/** Trivia's rules, kept beside the game. The registry spreads this into its entry. */
export const TRIVIA_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'Ten questions on competitive Fortnite, four answers each. How many can you get right?',
  ],
  rules: [
    'Tap an answer. The first tap counts, and you see the right one straight away.',
    'At the end you can look back at every question, or send the same ten to a friend.',
  ],
  sections: [
    {
      title: 'Themes',
      items: [
        'Everything — a bit of all of it.',
        'One player — pick a pro, and the questions are about them.',
        'FNCS — winners, results and titles.',
        'World Cup & Globals — the big LANs.',
        'Organisations — who played where.',
        'Countries — who represents which.',
      ],
    },
    {
      title: 'Difficulty',
      practiceOnly: true,
      items: [
        'Easy 🟢 — famous players and the biggest events.',
        'Medium 🟡 — well-known pros too.',
        'Hard 🔴 — every region and lesser-known pros.',
      ],
    },
  ],
  terms: ['fncs-title', 'fncs-final', 'global', 'org', 'earnings', 'nationality', 'region'],
};
