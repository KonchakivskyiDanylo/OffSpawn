import type { GameMeta } from '../registry';

/** Cash Out's rules, kept beside the game. The registry spreads this into its entry. */
export const CASH_OUT_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'Five pros, one question each: how much prize money have they won? Slide to your guess, or type it, and lock it in. The closer you are, the more you score.',
  ],
  rules: [
    'Up to 100 points a round, 500 a game. Within 5% of the real number scores the lot; five times too high or too low scores nothing.',
    'It is how many times off that counts, not how many dollars: twice too high costs the same as half too low.',
    'Guesses go to three figures: $1,250,000, $205,000, $12,300. The slider, from $100 to $10M, gets you close; then − and + move the third figure, and keep going while held. Or type it: "1.25m", "205k", "12,300".',
    'Stuck? One hint a round shows one more fact — FNCS titles, best major finish or best year — and that round counts for 80%.',
    'At the end, challenge a friend: the link deals them the same five.',
    'Prize money is what Liquipedia records from tournaments, not salaries or creator income.',
  ],
  sections: [
    {
      title: 'What you price',
      practiceOnly: true,
      items: [
        'Career earnings: everything a player has won.',
        'Earnings in one year: what they won in one calendar year — "How much did Bugha win in 2019?" Only years with $1,000 or more.',
        'Mix: a career or a single year, round by round.',
      ],
    },
    {
      title: 'Levels',
      practiceOnly: true,
      items: [
        '🟢 Easy: the names everyone knows.',
        '🟡 Medium: the FNCS regulars too.',
        '🔴 Hard: anyone with $1,000 or more on record.',
      ],
    },
  ],
  terms: ['earnings', 'major', 'fncs-title'],
};
