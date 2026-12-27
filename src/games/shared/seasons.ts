/**
 * When each season of Fortnite Battle Royale began, Chapter 2 on. Hand-kept:
 * the export dates tournaments, not the game. Add a line when a season starts.
 * The seasons between chapters' numbered ones (OG, Remix, Galactic Battle and
 * so on) are `null`: they have no number to call them by.
 */
const STARTS: readonly (readonly [date: string, chapter: number, season: number | null])[] = [
  ['2019-10-15', 2, 1],
  ['2020-02-20', 2, 2],
  ['2020-06-17', 2, 3],
  ['2020-08-27', 2, 4],
  ['2020-12-02', 2, 5],
  ['2021-03-16', 2, 6],
  ['2021-06-08', 2, 7],
  ['2021-09-13', 2, 8],
  ['2021-12-05', 3, 1],
  ['2022-03-20', 3, 2],
  ['2022-06-05', 3, 3],
  ['2022-09-18', 3, 4],
  ['2022-12-04', 4, 1],
  ['2023-03-10', 4, 2],
  ['2023-06-09', 4, 3],
  ['2023-08-25', 4, 4],
  ['2023-11-03', 4, null],
  ['2023-12-03', 5, 1],
  ['2024-03-08', 5, 2],
  ['2024-05-24', 5, 3],
  ['2024-08-16', 5, 4],
  ['2024-11-02', 5, null],
  ['2024-12-01', 6, 1],
  ['2025-02-21', 6, 2],
  ['2025-05-02', 6, null],
  ['2025-06-07', 6, 3],
  ['2025-08-07', 6, 4],
  ['2025-11-01', 6, null],
  ['2025-11-29', 7, 1],
  ['2026-03-19', 7, 2],
  ['2026-06-06', 7, 3],
  ['2026-08-20', 7, 4],
  // Season 4 ended; what came next is not filled in yet.
  ['2026-11-01', 7, null],
];

/** The day each chapter began. */
export const CHAPTERS: readonly { chapter: number; date: string }[] = STARTS.filter(([, , season]) => season === 1).map(
  ([date, chapter]) => ({ chapter, date }),
);

/** The numbered season a day fell in, or null: before Chapter 2, or in a season with no number. */
export function seasonOn(day: string): { chapter: number; season: number } | null {
  const at = STARTS.filter(([date]) => date <= day).at(-1);
  return at && at[2] !== null ? { chapter: at[1], season: at[2] } : null;
}
