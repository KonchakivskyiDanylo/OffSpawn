import type { GameMeta } from '../registry';

/** Link Up's rules, kept beside the game. The registry spreads this into its entry. */
export const LINK_UP_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'Two pros who never played together. Connect them through teammates.',
    'Example: Bugha and Cooper. Bugha has played with Mero, and Mero with Cooper, so naming Mero connects them.',
  ],
  rules: [
    'Name someone who has played with the last player in your chain. The chain closes by itself when it reaches the other end.',
    'Only teammates at a major count: FNCS grand finals, the Globals, the World Cup and the Reload Elite Series. Not cash cups.',
    'A player who was never their teammate costs a life. You have three. Going back a step is free.',
    'The shortest chain gets ⭐⭐⭐, one player more ⭐⭐, anything longer ⭐.',
    'Stuck? A hint tells you about the next player: first the country, then the first letter, then the name. Each one costs a star.',
  ],
  sections: [
    {
      title: 'Connect two pros: levels',
      practiceOnly: true,
      items: [
        'One of the two is always famous. The other one is:',
        'Easy 🟢 — famous as well.',
        'Medium 🟡 — a regular of the scene.',
        'Hard 🔴 — a deep cut.',
      ],
    },
    {
      title: '⛓️ Chain',
      items: [
        'Start from one pro and name a teammate, then a teammate of that player, and so on. How long can you go?',
        'Nobody twice. A wrong name costs a life, and you have three. 25 links is a perfect chain.',
        'A hint costs a life: the country and first letter of someone who fits.',
        'Out of ideas? Say you are stuck and keep your score.',
      ],
    },
  ],
  terms: ['major', 'fncs-final', 'global', 'teammates'],
};
