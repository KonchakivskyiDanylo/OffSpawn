import type { GameMeta } from '../registry';

/** Link Up's rules, kept beside the game. The registry spreads this into its entry. */
export const LINK_UP_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'Two pros who never played together. Link them through teammates: each player you name must have been on a team with the last one in your chain at a major — an FNCS grand final, the Globals, the 2019 World Cup Duos or the Reload Elite Series.',
  ],
  rules: [
    'Name a teammate of the last player in your chain. Each link shows the event they played together.',
    'When your chain reaches someone who played with the other end, it closes by itself and the round is won.',
    'A name who was never on their team costs a life. You have three. Undoing a link is free.',
    'Par is the shortest chain there is: ⭐⭐⭐ at par, ⭐⭐ one link over, ⭐ beyond.',
    'Stuck? The team majors of both ends are free to look at. Hints point to the next player on a shortest chain — their country, then their first letter and length, then their name — and each one costs a star, down to one.',
  ],
  sections: [
    {
      title: 'Levels',
      practiceOnly: true,
      items: [
        'Easy: two famous pros with one player between them, and a famous one does the job.',
        'Medium: known names, one or two players between them, and known names can do it.',
        'Hard: two or three players between them, anyone in the middle, and one end may be a deep cut.',
      ],
    },
  ],
  terms: ['major', 'fncs-final', 'global', 'teammates'],
};
