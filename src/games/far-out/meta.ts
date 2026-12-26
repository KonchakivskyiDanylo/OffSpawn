import type { GameMeta } from '../registry';

/** Far Out's rules. The registry spreads this into its entry. */
export const FAR_OUT_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections'> = {
  intro: [
    'General knowledge, no Fortnite needed. Five questions with plenty of right answers each: name one, and the less obvious it is, the farther you fly.',
  ],
  rules: [
    'You have 30 seconds to find a right answer. Wrong ones cost only time, and small typos are forgiven.',
    'A right answer is worth 10 to 100 points: the first thing everyone thinks of is worth 10, the rarest one 100.',
    'Then choose. Keep the points, or push on: 20 seconds to name a rarer answer.',
    'Find one and it scores its own points plus a quarter. Run out of time, or name one that is no rarer, and you are left with half of what you had.',
    'One flight a day, the same for everyone, new at midnight Central European time. Practice flights are unlimited.',
  ],
  sections: [
    {
      title: 'How rare is rare?',
      items: ['The points are our own estimate of how quickly an answer comes to mind, not a count of what other players said.'],
    },
    {
      title: 'Looking for a game like Krillion?',
      items: [
        'Krillion is another site’s daily trivia game that also rewards rare answers. Far Out is our own game, with its own questions and its keep-or-push choice. OffSpawn is not connected to Krillion or its makers. For the Fortnite pros version of the idea, play Deep Cut.',
      ],
    },
  ],
};
