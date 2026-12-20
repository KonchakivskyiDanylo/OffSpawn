import type { GameMeta } from '../registry';

/** Deep Cut's rules, kept beside the game. The registry spreads this into its entry. */
export const DEEP_CUT_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'A Krillion-style game for competitive Fortnite. One question a day, the same for everyone: name a pro who fits it. Any right answer scores, and the fewer other players named the same one, the more it scores.',
  ],
  rules: [
    'You get 3 tries to name a right answer. A wrong name tells you why it is wrong, and your first right one is your pick.',
    'Your pick scores 1 to 99 points by how rare it is today: the famous name everyone thinks of scores a handful, a deep cut nobody else found scores 90 or more.',
    'Early in the day, before many people have played, the score leans on how well known each answer is. The more people play, the more it is the real picks that count.',
    'After you answer: how many people picked the same player, the most picked answers, and every right answer there was.',
    'One go a day. A new question at midnight, Central European time.',
  ],
  sections: [
    {
      title: 'The questions',
      items: [
        'Prize money: in a career, in one year, or from one country or region. "Earnings in 2025" means that calendar year only.',
        'Results: FNCS grand finals won, Global Championships and World Cup finals played, and more.',
        'Every question has somewhere between 15 and 120 right answers, all from Liquipedia’s records.',
      ],
    },
    {
      title: 'Krillion-style?',
      items: [
        'Krillion is a daily trivia game in which the rarest right answers score the most. Deep Cut plays the same way, with competitive Fortnite pros as the answers. OffSpawn is not connected to Krillion or its makers.',
      ],
    },
  ],
  terms: ['earnings', 'nationality', 'region', 'fncs-title', 'global', 'lan'],
};
