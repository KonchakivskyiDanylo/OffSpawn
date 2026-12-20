import type { GameMeta } from '../registry';

/**
 * Standings' rules, kept beside the game so the game's own folder owns them.
 * The registry spreads this into its entry.
 */
export const STANDINGS_RULES: Pick<GameMeta, 'intro' | 'rules' | 'sections' | 'terms'> = {
  intro: [
    'The top ten of one big tournament — an FNCS grand final, the Globals, the World Cup, a DreamHack — shuffled. Put the teams back in the order they finished, then check.',
    'Teams in the right place turn green and lock. Every other team gets an arrow: ▲ it finished higher, ▼ lower. Not how far.',
  ],
  rules: [
    'Drag a team by its grip, tap two teams to swap them, or use the ▲ ▼ buttons beside each row.',
    'Sure of a team? Tap 🔓 beside it to lock it where it is: the rest move around it, never through it. Tap 🔒 to unlock it. A check rules on your locks too: a right one turns green, a wrong one is unlocked and gets its arrow.',
    'Stuck? “Place one for me” moves the team furthest from its place there and locks it. Up to 3 a round.',
    'Your score is out of 100, and the sooner a team is right the more it scores: 10 if it turns green on your 1st check, 8 on the 2nd, then 6, 5, 4, 3 and 2. A team a hint placed scores 3. A team never right scores 4 for ending one place off, 2 for two, 1 for three. Give up and only the green teams count.',
    'At the end, share the round: the link gives a friend the same tournament in the same shuffle.',
  ],
  sections: [
    {
      title: 'Difficulty',
      practiceOnly: true,
      items: [
        'Easy 🟢 — the Globals, the 2019 World Cup, the Reload Elite Series and the European and North American finals since 2024. Check as often as you like, but each check makes the next green team worth less.',
        'Medium 🟡 — any European, North American or Brazilian FNCS final since 2019, plus the Easy events. 3 checks.',
        'Hard 🔴 — every region and every year, and DreamHack and the big LANs too. 1 check.',
      ],
    },
    {
      title: 'DreamHack & big LANs',
      practiceOnly: true,
      items: [
        'Pick “🏟️ DreamHack & big LANs” under Events for the tournaments Epic did not run: DreamHack, Gamers8, the Esports World Cup, the Australian Opens, Games of the Future and more. Fewer people remember these, so it is the hard one.',
        'Easy 🟢 — the LANs whose top ten are mostly names you know. Medium 🟡 — every LAN. Hard 🔴 — the online DreamHack Open finals of 2020 and 2021 as well.',
        'Which events: every DreamHack Open final, every offline event with $100K or more in prize money, and a smaller LAN only when its top ten is full of known names. A tournament that gave one place to two teams cannot be sorted, so the 2024 Esports World Cup and DreamHack Dallas 2024 are not here.',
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
