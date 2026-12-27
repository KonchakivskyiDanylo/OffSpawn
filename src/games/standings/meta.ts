import type { GameMeta } from '../registry';

/**
 * Standings' rules, kept beside the game so the game's own folder owns them.
 * The registry spreads this into its entry.
 */
export const STANDINGS_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'The top 10 of one big tournament, shuffled. Put the teams back in the order they finished, then check.',
    'Example: a team you have 5th gets ▲. It finished higher than 5th, so move it up.',
  ],
  rules: [
    'Drag a team, tap two to swap them, or use the ▲ ▼ buttons.',
    'After a check, green teams are right and stay put. The others get an arrow: ▲ finished higher, ▼ lower.',
    'Sure of a team? Tap 🔓 to hold it in place while you move the rest.',
    'Stuck? 💡 puts a team you choose in its place. Up to 3 a round.',
    'You score up to 100. The earlier a team is right, the more it is worth: 10 on your first check, less on every one after, 3 with a hint.',
  ],
  sections: [
    {
      title: 'Difficulty',
      practiceOnly: true,
      items: [
        'Easy 🟢 — the biggest events. Check as often as you like.',
        'Medium 🟡 — more FNCS finals, back to 2019. 3 checks.',
        'Hard 🔴 — every region, and DreamHack and other LANs. 1 check.',
      ],
    },
    {
      title: 'Head to Head',
      practiceOnly: true,
      items: [
        'Ten quick pairs: which of the two teams finished higher at this event? Tap it.',
        'The harder the level, the closer the two finished.',
      ],
    },
  ],
  terms: ['fncs-final', 'global', 'lan', 'major'],
};
