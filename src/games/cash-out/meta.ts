import type { GameMeta } from '../registry';

/** Cash Out's rules, kept beside the game. The registry spreads this into its entry. */
export const CASH_OUT_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'Five pros, one question each: how much prize money have they won? The closer your guess, the more you score.',
    'Example: the answer is $1,000,000. Guess $960,000 and you get all 100 points. Guess $500,000 and you get some.',
  ],
  rules: [
    'Use the slider, then − and + to fine-tune. Or type it: “1.25m”, “205k”, “12,300”.',
    'Up to 100 points a round, 500 a game.',
    'Only tournament prize money counts, not salaries or streaming.',
    'Stuck? One hint a round shows another fact about the player. That round is then worth 80 at most.',
  ],
  sections: [
    {
      title: 'What you guess',
      practiceOnly: true,
      items: [
        'Career earnings — everything they have won.',
        'Earnings in one year — for example, what Bugha won in 2019.',
        'Mix — some of both.',
      ],
    },
    {
      title: 'Difficulty',
      practiceOnly: true,
      items: [
        'Easy 🟢 — famous players.',
        'Medium 🟡 — the regulars too.',
        'Hard 🔴 — anyone.',
      ],
    },
  ],
  terms: ['earnings', 'major', 'fncs-title'],
};
