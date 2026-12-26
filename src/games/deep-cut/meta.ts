import type { GameMeta } from '../registry';

/** Deep Cut's rules, kept beside the game. The registry spreads this into its entry. */
export const DEEP_CUT_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'A Krillion-style daily dive for competitive Fortnite. Seven questions a day, the same for everyone, 25 seconds each: name a pro who fits. Any right answer scores, and the less obvious it is, the deeper you go.',
  ],
  rules: [
    'You have 25 seconds a question. Your first right answer is locked in. A wrong name tells you why it is wrong and costs only the time, so keep trying until the clock runs out.',
    'Points go by how obvious your answer is among all the right ones: Everyone’s pick 10, Common 30, Rare 60, Deep cut 85, and Rock bottom, the least obvious of all, 100. No answer in time scores 0.',
    'Every point is 10 metres. Seven perfect answers reach the floor at 7,000 m.',
    'The clock stops between questions: read the result, then go on when you are ready. Leaving the page during a question does not stop it.',
    'How obvious a name is starts from what the player has done: FNCS and Globals wins first, then LANs, top 3s and finals, with prize money a small part. Once ten people have answered a question, their picks count too, and more with every answer.',
    'Too clever, 15 points: a name that looks like a deep cut, but that others picked as well.',
    'Your own pick never counts against you. Points can move until the day ends, and everyone on the leaderboard is scored on the same picks.',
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
        'Most questions are about Europe and North America. Elsewhere they ask for winners and players who made a major LAN.',
        'Every question has somewhere between 12 and 120 right answers.',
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
