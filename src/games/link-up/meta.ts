import type { GameMeta } from '../registry';

/** Link Up's rules, kept beside the game. The registry spreads this into its entry. */
export const LINK_UP_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'Two pros who never played together. Link them through teammates: each player you name must have been on a team with the last one in your chain at a major — an FNCS grand final, the Globals, the 2019 World Cup Duos or the Reload Elite Series.',
    'Or play Chain: start from one pro and name teammate after teammate for as long as you can.',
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
      title: 'Connect two pros: levels',
      practiceOnly: true,
      items: [
        'Easy: two famous pros with one player between them, and a famous one does the job.',
        'Medium: known names, one or two players between them, and known names can do it.',
        'Hard: two famous pros with two or three players between them. It is a long way round, but known names can do it, and the hints follow that way.',
      ],
    },
    {
      title: '⛓️ Chain',
      items: [
        'Start from a pro: a random one, or pick your own. Name someone who was on a team with them at a major, then a teammate of that player, and so on. Nobody twice.',
        'Your score is the links in your chain. 25 links is a perfect chain, and the run ends there.',
        'A name who never played a major on a team with the current player, or who is already in your chain, costs a life. You have three.',
        'The run also ends when you say you are stuck, or when the current player has no teammate left outside your chain. That one costs nothing: the chain was as long as it could go.',
        'Hint: the country and first letter of a teammate still open. It costs a life, so not on your last.',
        'The level picks the start: Easy a famous pro with plenty of major teammates, Medium a known regular, Hard a known regular with only a few team majors. Your best is kept for each, and for each player you pick.',
      ],
    },
  ],
  terms: ['major', 'fncs-final', 'global', 'teammates'],
};
