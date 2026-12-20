import type { GameMeta } from '../registry';

/** Duo Match's rules, kept beside the game. The registry spreads this into its entry. */
export const DUO_MATCH_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'The players of a few teams from one tournament — an FNCS grand final, the Globals or the 2019 Duo World Cup — shuffled together. Put them back into the duos, trios or squads that played it.',
  ],
  rules: [
    'Tap the players you think were one team. When you have picked a full team (two for duos, three for trios, four for squads) it is checked. Tap a picked player again to put them down.',
    'A real team locks in and shows where it finished. A wrong one costs a life; trying the same wrong group again costs nothing.',
    'Trios and squads: a wrong group with all but one player from the same team says “One away”.',
    'Find every team to win (the last one locks itself). Run out of lives and the teams you missed are shown.',
    'One hint a round: a teammate’s nationality, shown on a player’s tile. Select a player first to ask about them, or the game picks one.',
  ],
  sections: [
    {
      title: 'Team size',
      practiceOnly: true,
      items: [
        '🎲 Any (random): a random tournament of any team size the level deals. Most are duos or trios; squads come up now and then.',
        '👥 Duos: six duos, 12 players.',
        '👪 Trios: four trios, 12 players.',
        '🧩 Squads: four squads, 16 players. Only the Chapter 2 Season 1 finals were squads, so this is offered on Medium and Hard.',
      ],
    },
    {
      title: 'Levels',
      practiceOnly: true,
      items: [
        '🟢 Easy: the World Cup, the Globals, the other LANs and the European and North American finals. Teams from the top 15, every player well known. 4 lives, and the hint is free.',
        '🟡 Medium: European, North American and Brazilian finals from any year, top 30. 3 lives; the hint costs one.',
        '🔴 Hard: every region’s finals and the LANs, top 50. 2 lives; the hint costs one.',
      ],
    },
    {
      title: 'Which teams',
      items: [
        'A team is the players who finished on one placement together, all with a Liquipedia page. Teams tied on a placement, or with a player Liquipedia has no page for, are left out.',
        'Never two players with the same handle on one board.',
      ],
    },
  ],
  terms: ['major', 'lan', 'global'],
};
