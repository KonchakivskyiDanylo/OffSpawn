import type { GameMeta } from '../registry';

/** Duo Match's rules, kept beside the game. The registry spreads this into its entry. */
export const DUO_MATCH_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'Twelve players from one duo tournament — an FNCS grand final, the Globals or the 2019 Duo World Cup. Pair them back into the six duos that played it.',
  ],
  rules: [
    'Tap a player, then tap their partner. A real duo locks in and shows where it finished. Tap a selected player again to put them down.',
    'A wrong pair costs a life. Trying the same wrong pair again costs nothing.',
    'Find all six to win. Run out of lives and the duos you missed are shown.',
    'One hint a round: a player’s partner’s nationality, shown on their tile. Select a player first to ask about them, or the game picks one.',
  ],
  sections: [
    {
      title: 'Levels',
      practiceOnly: true,
      items: [
        '🟢 Easy: the World Cup, the Globals, the other LANs and the European and North American finals. Six duos from the top 15, both players well known. 4 lives, and the hint is free.',
        '🟡 Medium: European, North American and Brazilian finals from any year, top 30. 3 lives; the hint costs one.',
        '🔴 Hard: every region’s finals and the LANs, top 50. 2 lives; the hint costs one.',
      ],
    },
    {
      title: 'Which duos',
      items: [
        'A duo is two players who finished on one placement together, both with a Liquipedia page. Duos tied on a placement, or with a partner Liquipedia has no page for, are left out.',
        'Never two players with the same handle on one board.',
      ],
    },
  ],
  terms: ['major', 'lan', 'global'],
};
