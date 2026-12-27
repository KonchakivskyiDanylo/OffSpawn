import type { GameMeta } from '../registry';

/** Deep Cut's rules, kept beside the game. The registry spreads this into its entry. */
export const DEEP_CUT_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'A Krillion-style daily dive for competitive Fortnite: seven questions, the same for everyone, 25 seconds each. Name a player who fits, but one nobody else would think of.',
    'Example: “Name an FNCS winner”. Peterbot is right, but everyone says Peterbot. A winner most people have forgotten takes you much deeper.',
  ],
  rules: [
    'Type the whole name and press Enter. There are no suggestions, but if you are a letter or two off we ask what you meant.',
    'Your first right answer counts. A wrong one costs only time, so keep trying.',
    'The less obvious the answer, the more points: Everyone’s pick 10, Common 30, Rare 60, Deep cut 85, Rock bottom 100. No answer is 0.',
    'Too clever is 15: it looked like a deep cut, but others thought of it too.',
    'Every point takes you 10 metres down. The floor is at 7,000 m.',
    'The clock stops between questions, but not when you leave the page during one.',
    'What others answer counts, so points can still move until the day ends.',
    'One dive a day, new questions at midnight Central European time. Log in to be on the leaderboard.',
  ],
  sections: [
    {
      title: 'Krillion-style?',
      items: [
        'Krillion is a daily trivia game in which the rarest right answers score the most. Deep Cut plays the same way, with competitive Fortnite pros as the answers. OffSpawn is not connected to Krillion or its makers.',
      ],
    },
  ],
  terms: ['earnings', 'nationality', 'region', 'fncs-title', 'global', 'lan'],
};
