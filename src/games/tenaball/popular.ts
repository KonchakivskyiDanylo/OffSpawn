import { useEffect, useState } from 'react';

/** One board on the popular list: its id, and its title for the dashboard. */
export interface PopularBoard {
  id: string;
  name: string;
}

/** The setting's key on the server (`SETTINGS` in server/index.ts). */
export const POPULAR_SETTING = 'tenite-popular';

/**
 * The boards a newcomer is offered first, best known first, until the
 * dashboard saves a list of its own.
 *
 * About nine hundred boards sat under one search box, and the setup screen
 * opened on all of them (the user, 19 Dec 2026: "people open it and they see a
 * 1000 games, it's too much. Let's have popular categories at the beginning,
 * and then others somewhere"). These are the questions anyone who follows the
 * scene has an answer to; the full list is one tap further down. Ids missing
 * from this data are skipped.
 */
export const DEFAULT_POPULAR: readonly PopularBoard[] = [
  { id: 'career-earnings', name: 'Top 10 by career earnings' },
  { id: 'fncs-wins', name: 'Top 10 by FNCS wins' },
  { id: 'tournament:Fortnite World Cup Finals - Solo', name: 'Top 10 at Fortnite World Cup Finals - Solo' },
  { id: 'year-earnings:2019', name: 'Top 10 earners in 2019' },
  { id: 'lan-earnings', name: 'Top 10 by major LAN earnings' },
  { id: 'tournament:FNCS 2025  Global Championship', name: 'Top 10 at FNCS 2025 Global Championship' },
  { id: 'fncs-apps', name: 'Top 10 by FNCS Finals appearances' },
  { id: 'year-earnings:2025', name: 'Top 10 earners in 2025' },
  { id: 'country-total-earnings', name: 'Top 10 countries by player earnings' },
  { id: 'org-earnings', name: 'Top 10 organisations by total earnings' },
  { id: 'teammates:Bugha', name: 'Top 10 most frequent teammates of Bugha' },
  { id: 'youngest-major-win', name: 'Top 10 youngest ever to win a major' },
];

const isBoardList = (value: unknown): value is PopularBoard[] =>
  Array.isArray(value) &&
  value.every((item) => typeof item?.id === 'string' && typeof item?.name === 'string');

/**
 * The saved list from the server, or null when none is saved (or the server is
 * unreachable). The server lets browsers keep it a minute; `fresh` skips that,
 * for the dashboard, which has to show what it has just saved.
 */
export async function fetchPopular(fresh = false): Promise<PopularBoard[] | null> {
  try {
    const res = await fetch(`/api/settings/${POPULAR_SETTING}`, fresh ? { cache: 'no-store' } : undefined);
    if (!res.ok) return null;
    const body = (await res.json()) as { value?: unknown };
    return isBoardList(body.value) ? body.value : null;
  } catch {
    return null;
  }
}

/**
 * The popular list the game shows: the default at once, swapped for the
 * dashboard's list when it arrives, so a slow server never holds up the page.
 */
export function usePopularBoards(): readonly PopularBoard[] {
  const [boards, setBoards] = useState<readonly PopularBoard[]>(DEFAULT_POPULAR);
  useEffect(() => {
    let live = true;
    void fetchPopular().then((saved) => {
      if (live && saved && saved.length) setBoards(saved);
    });
    return () => {
      live = false;
    };
  }, []);
  return boards;
}
