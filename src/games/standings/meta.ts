import type { GameMeta } from '../registry';

/**
 * Standings' rules, kept beside the game so the game's own folder owns them.
 * The registry spreads this into its entry.
 */
export const STANDINGS_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'The top ten of one big tournament — an FNCS grand final, the Globals, the World Cup — shuffled. Put the teams back in the order they finished, then check.',
    'Teams in the right place turn green and lock. Every other team gets an arrow: ▲ it finished higher, ▼ lower. Not how far.',
  ],
  rules: [
    'Drag a team by its grip, tap two teams to swap them, or use the ▲ ▼ buttons beside each row.',
    'Stuck? “Place one for me” moves the team furthest from its place there and locks it. Up to 3 a round.',
    'Your score is out of 100: 10 points for each team in the right place (5 if a hint put it there), 6 for one place off, 3 for two, 1 for three.',
    'At the end, share the round: the link gives a friend the same tournament in the same shuffle.',
  ],
  sections: [
    {
      title: 'Difficulty',
      practiceOnly: true,
      items: [
        'Easy 🟢 — the Globals, the 2019 World Cup, the Reload Elite Series and the European and North American finals since 2024. Check as often as you like.',
        'Medium 🟡 — any European, North American or Brazilian FNCS final since 2019, plus the Easy events. 3 checks.',
        'Hard 🔴 — every region and every year. 1 check.',
      ],
    },
    {
      title: 'Head to Head',
      practiceOnly: true,
      items: [
        'Ten quick pairs: an event and two teams from its top 30. Tap the one that finished higher, and both placements show.',
        'Easy pairs come from famous events, at least 6 places apart. Medium: 3 to 8 apart. Hard: any final, 1 to 3 apart.',
      ],
    },
  ],
  terms: ['fncs-final', 'global', 'lan', 'major'],
};
