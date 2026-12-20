import type { GameMeta } from '../registry';

/** Trivia's rules, kept beside the game. The registry spreads this into its entry. */
export const TRIVIA_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: ['Ten questions on competitive Fortnite, four answers each. How many can you get right?'],
  rules: [
    'Tap an answer. It turns green or red straight away, the right one is shown, and a line from the record explains it. The first tap counts.',
    'Score out of ten. At the end you see every question again with its answer, and can send the same ten to a friend.',
    'Every question is built from the competitive record, not written by hand: there are tens of thousands, each one answered by the data, and they change with every update.',
  ],
  sections: [
    {
      title: 'Themes',
      items: [
        'Everything: a mix of all of it.',
        'One player: pick a pro and every question is about them — their country, teams, results, teammates, earnings and real name. A player with fewer than ten gets the rest about their usual teammates and the events they played, and the game says so.',
        'FNCS: who won which final, where a player finished, their teammates, titles and first title, and who has played the most finals.',
        'World Cup & Globals: the 2019 World Cup, the Global Championships and the other LANs.',
        'Organisations: which teams a player has been on, and when, who has played for an org, and which orgs have won the most.',
        'Countries: who represents which country and region, and the odd one out.',
      ],
    },
    {
      title: 'Levels',
      practiceOnly: true,
      items: [
        '🟢 Easy: the names every viewer knows, at the LANs and the European and North American finals.',
        '🟡 Medium: well-known pros and Brazil’s finals too, with a few easy questions in the mix.',
        '🔴 Hard: every region’s finals and lesser-known pros, with some medium ones.',
      ],
    },
    {
      title: 'Fair questions',
      items: [
        'Every wrong answer is checked against the data, so it is never also right.',
        'No question twice in a round, and no two about the same thing.',
        'Prize money comes in bands (under $10K, $10K–$100K, $100K–$1M, over $1M) and is only asked when a player is not near the edge of one. "Which of these has won the most" only asks when the top one is clearly ahead.',
        'A country question is about the flag Liquipedia shows first for a player.',
      ],
    },
  ],
  terms: ['fncs-title', 'fncs-final', 'global', 'org', 'earnings', 'nationality', 'region'],
};
