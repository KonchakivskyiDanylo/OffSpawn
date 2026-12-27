import type { GameMeta } from '../registry';

/** Duo Match's rules, kept beside the game. The registry spreads this into its entry. */
export const DUO_MATCH_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'One tournament, its players shuffled. Put them back into the teams they played in.',
    'Example: it is a duos final and you know two of them qualified together. Tap both.',
  ],
  rules: [
    'Pick a full team (2 for duos, 3 for trios, 4 for squads) and it is checked straight away. Tap a player again to take them back.',
    'A right team locks in and shows where it finished. A wrong one costs a life.',
    '“One away” means all but one of them belong together.',
    'One hint a round: the nationality of a player’s teammate. Select the player first.',
  ],
  sections: [
    {
      title: 'Team size',
      practiceOnly: true,
      items: [
        '🎲 Any — a surprise.',
        '👥 Duos — six teams.',
        '👪 Trios — four teams.',
        '🧩 Squads — four teams, on Medium and Hard.',
      ],
    },
    {
      title: 'Difficulty',
      practiceOnly: true,
      items: [
        'Easy 🟢 — famous players at the biggest events. 4 lives, and the hint is free.',
        'Medium 🟡 — more finals, lesser-known teams. 3 lives, and the hint costs one.',
        'Hard 🔴 — every region. 2 lives, and the hint costs one.',
      ],
    },
  ],
  terms: ['major', 'lan', 'global'],
};
