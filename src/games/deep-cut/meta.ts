import type { GameMeta } from '../registry';

/** Deep Cut's rules, kept beside the game. The registry spreads this into its entry. */
export const DEEP_CUT_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'A Krillion-style daily dive for competitive Fortnite. Seven questions a day, the same for everyone, 25 seconds each: name a pro who fits. Any right answer scores, and the fewer other players named the same one, the deeper you go.',
  ],
  rules: [
    'You have 25 seconds a question. Your first right answer is locked in. A wrong name tells you why it is wrong and costs only the time, so keep trying until the clock runs out.',
    'An answer scores up to 100 points by how rare it is today: the famous name everyone thinks of scores a handful, a deep cut nobody else found scores 90 or more. No answer in time scores 0.',
    'Every point is 10 metres. Seven perfect answers reach the floor at 7,000 m.',
    'The clock stops between questions: read the result, then go on when you are ready. Leaving the page during a question does not stop it.',
    'Until many people have played, the score leans on how well known each answer is. The more people play, the more it is the real picks that count.',
    'Log in and your dive joins the day’s leaderboard. The site itself times and scores every answer on it. You can play without an account.',
    'One dive a day. Seven new questions at midnight, Central European time.',
  ],
  sections: [
    {
      title: 'The questions',
      items: [
        'Prize money: in a career, in one year, or from one country or region. “Won $50K in 2025” means that calendar year only.',
        'Results: FNCS grand finals won, played or finished in the top 3, Global Championships, the World Cup and more.',
        'Organisations a player has been part of, past or present, by Liquipedia’s records.',
        'The players themselves: the first letter or the length of a name, or a birth year. A name counts as it is written here, symbols included.',
        'Every question has somewhere between 15 and 120 right answers.',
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
