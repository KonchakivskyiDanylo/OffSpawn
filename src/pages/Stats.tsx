import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { GameId, Outcome } from '@/analytics/types';
import { addDays, daysBetween } from '@/daily/day';
import { EARNINGS_YEAR } from '@/games/higher-lower/meta';
import { DIFFICULTIES, DIFFICULTY_META } from '@/games/shared/difficulty';
import { getGame, VISIBLE_GAMES, type GameMeta } from '@/games/registry';
import { usePlayLog, type LoggedRound } from '@/lib/play-log';
import { STATS_META, usePageMeta } from '@/lib/seo';
import { readLocal } from '@/lib/storage';
import { statsOf } from '@/daily/progress';
import { localDay, usePlayStreak } from '@/lib/streak';
import './stats.css';

/**
 * "Your stats": everything this browser remembers about your play.
 *
 * Every person has their own, because it is read from their browser (the
 * user, 20 Dec 2026: "It's gonna be for every person right? Do it great").
 * Nothing here comes from the server, so it works with no account and shows
 * nobody else's play; it also means another phone or browser starts empty.
 *
 * Built from three things the site keeps on the device: the days a round was
 * started (`lib/streak`), each finished round (`lib/play-log`), and what the
 * games already kept — Tenite boards and List lists cleared, Higher or Lower
 * bests.
 */

/**
 * Weeks the calendar shows: twenty to begin with, one more each week once your
 * play goes back further, up to a year (the user, 27 Dec 2026).
 */
const WEEKS = 20;
const YEAR_WEEKS = 53;
/** Solve times are logged (`ms`) but not shown: the user, 27 Dec 2026, "hide it for the future. Don't want it now". */
const SHOW_TIMES: boolean = false;
/** Latest rounds listed: fourteen, "because Fortnite". */
const LATEST = 14;

const WINS: readonly Outcome[] = ['won'];
const ENDED: readonly Outcome[] = ['won', 'lost', 'gave-up'];
/** Endless runs: every one ends in a mistake, so there is nothing to win. */
const ENDLESS: readonly GameId[] = ['higher-lower'];

interface GameLine {
  game: GameMeta;
  rounds: number;
  won: number;
  /** Rounds that can be won or lost; scored runs (`cleared`) are not. */
  decided: number;
  best: number | null;
  /** Added up over the rounds with a score, and how many there were. */
  score: { total: number; rounds: number };
  /** The same for guesses, over the rounds won. */
  guesses: { total: number; rounds: number };
  /** The quickest round won, ms. */
  fastest: number | null;
  hints: number;
  last: number;
}

export function Stats() {
  usePageMeta(STATS_META);
  const log = usePlayLog();
  const started = usePlayStreak();
  const days = useMemo(() => playDays(log), [log]);
  // A day counts if a round was started or finished on it: the two logs began a day apart.
  const allDays = useMemo(() => [...new Set([...started.days, ...days.keys()])], [started.days, days]);
  const streak = { ...statsOf(allDays, localDay()), today: allDays.includes(localDay()), days: allDays };
  const lines = useMemo(() => perGame(log), [log]);

  const decided = lines.reduce((n, line) => n + line.decided, 0);
  const won = lines.reduce((n, line) => n + line.won, 0);
  const favourite = lines[0];
  const untried = VISIBLE_GAMES.filter((game) => !lines.some((line) => line.game.id === game.id));
  const daysPlayed = allDays.length;
  const weeks = weeksOf(allDays);

  return (
    <div className="page stack-lg">
      <div className="stack-sm">
        <Link to="/" className="small muted" style={{ width: 'fit-content' }}>
          ← All games
        </Link>
        <h1>Your stats</h1>
        <p className="muted small" style={{ margin: 0, maxWidth: '60ch' }}>
          Kept in this browser only, with or without an account, and nobody else sees them. Another phone or browser keeps its own.
        </p>
      </div>

      <section className="stats-tiles" aria-label="Summary">
        <Tile icon="🔥" label="Day streak" value={String(streak.streak)} note={streakNote(streak.streak, streak.today)} />
        <Tile icon="🏆" label="Best streak" value={String(streak.best)} note={streak.best === 1 ? 'day' : 'days in a row'} />
        <Tile icon="📅" label="Days played" value={String(daysPlayed)} />
        <Tile icon="🎮" label="Rounds finished" value={String(log.length)} />
        <Tile
          icon="✅"
          label="Won"
          value={decided ? `${Math.round((won / decided) * 100)}%` : '—'}
          note={decided ? `${won} of ${decided} puzzles` : 'no puzzles finished yet'}
        />
        <Tile
          icon={favourite?.game.icon ?? '⭐'}
          label="Most played"
          value={favourite ? favourite.game.title : '—'}
          note={favourite ? plural(favourite.rounds, 'round') : undefined}
        />
      </section>

      <section className="card stack">
        <div className="row-between">
          <div className="card__title" style={{ marginBottom: 0 }}>
            {weeks >= YEAR_WEEKS ? 'The last year' : `The last ${weeks} weeks`}
          </div>
          <Legend />
        </div>
        <Calendar days={days} played={streak.days} weeks={weeks} />
      </section>

      <section className="card stack">
        <div className="card__title" style={{ marginBottom: 0 }}>
          By game
        </div>
        {lines.length ? (
          <div className="stats-table-wrap">
            <table className="stats-table">
              <thead>
                <tr>
                  <th scope="col">Game</th>
                  <th scope="col" className="num">
                    Rounds
                  </th>
                  <th scope="col">Won</th>
                  <th scope="col" className="num">
                    Average
                  </th>
                  <th scope="col" className="num">
                    Best
                  </th>
                  <th scope="col" className="num stats-when">
                    Last played
                  </th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.game.id}>
                    <th scope="row">
                      <Link to={`/game/${line.game.slug}`} className="stats-game">
                        <span aria-hidden="true">{line.game.icon}</span> {line.game.title}
                      </Link>
                    </th>
                    <td className="num">{line.rounds}</td>
                    <td>
                      <WinBar won={line.won} decided={line.decided} />
                    </td>
                    <td className="num">{averageOf(line)}</td>
                    <td className="num">{line.best ?? (SHOW_TIMES && line.guesses.rounds && line.fastest !== null ? duration(line.fastest) : '—')}</td>
                    <td className="num muted stats-when">{ago(line.last)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="small muted" style={{ margin: 0 }}>
            Finish a round of any game and it shows up here.
          </p>
        )}
        <p className="tiny faint" style={{ margin: 0 }}>
          Average and best are the game’s own score, like a Higher or Lower streak or Cash Out points. In guessing games the
          average is guesses per solved round, counted from 27 December 2026. Won counts only puzzles you can win.
        </p>
      </section>

      <Collections />

      {untried.length ? (
        <section className="card stack-sm">
          <div className="card__title" style={{ marginBottom: 0 }}>
            Not tried yet
          </div>
          <div className="stats-chips">
            {untried.map((game) => (
              <Link key={game.id} to={`/game/${game.slug}`} className="chip stats-chip">
                <span aria-hidden="true">{game.icon}</span> {game.title}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <Recent log={log} />
    </div>
  );
}

function Tile({ icon, label, value, note }: { icon: string; label: string; value: string; note?: string }) {
  return (
    <div className="stats-tile">
      <span className="stats-tile__label">
        <span aria-hidden="true">{icon}</span> {label}
      </span>
      <strong className="stats-tile__value">{value}</strong>
      {note ? <span className="stats-tile__note">{note}</span> : null}
    </div>
  );
}

function streakNote(streak: number, today: boolean): string {
  if (streak === 0) return 'play a game to start one';
  return today ? 'played today' : 'play today to keep it';
}

/** Rounds finished per local day. */
function playDays(log: readonly LoggedRound[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const round of log) {
    const day = localDay(new Date(round.t));
    out.set(day, (out.get(day) ?? 0) + 1);
  }
  return out;
}

function perGame(log: readonly LoggedRound[]): GameLine[] {
  const out = new Map<GameId, GameLine>();
  for (const round of log) {
    const game = getGame(round.g);
    if (!game) continue;
    const line =
      out.get(round.g) ??
      ({ game, rounds: 0, won: 0, decided: 0, best: null, score: { total: 0, rounds: 0 }, guesses: { total: 0, rounds: 0 }, fastest: null, hints: 0, last: 0 } satisfies GameLine);
    line.rounds++;
    if (WINS.includes(round.o)) line.won++;
    if (ENDED.includes(round.o) && !ENDLESS.includes(round.g)) line.decided++;
    if (typeof round.s === 'number') {
      line.best = Math.max(line.best ?? round.s, round.s);
      line.score.total += round.s;
      line.score.rounds++;
    }
    if (round.o === 'won' && round.n) {
      line.guesses.total += round.n;
      line.guesses.rounds++;
    }
    if (round.o === 'won' && round.ms) line.fastest = Math.min(line.fastest ?? round.ms, round.ms);
    line.hints += round.h ?? 0;
    line.last = Math.max(line.last, round.t);
    out.set(round.g, line);
  }
  return [...out.values()].sort((a, b) => b.rounds - a.rounds || b.last - a.last);
}

function averageOf({ score, guesses }: GameLine): ReactNode {
  const mean = ({ total, rounds }: { total: number; rounds: number }) => String(Math.round((total / rounds) * 10) / 10);
  if (score.rounds) return mean(score);
  if (!guesses.rounds) return '—';
  return (
    <>
      {mean(guesses)}
      <span className="stats-unit"> guesses</span>
    </>
  );
}

/** "48s", "3:07". */
function duration(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function weeksOf(days: readonly string[]): number {
  if (!days.length) return WEEKS;
  const first = days.reduce((a, b) => (a < b ? a : b));
  return Math.min(YEAR_WEEKS, Math.max(WEEKS, Math.ceil(daysBetween(first, localDay()) / 7) + 1));
}

/** Four steps of one hue, by rounds that day (a day with only a started round is the first). */
function level(rounds: number, played: boolean): number {
  if (rounds >= 8) return 4;
  if (rounds >= 4) return 3;
  if (rounds >= 2) return 2;
  return rounds >= 1 || played ? 1 : 0;
}

function Legend() {
  return (
    <span className="stats-legend tiny muted" aria-hidden="true">
      Less
      {[0, 1, 2, 3, 4].map((step) => (
        <span key={step} className={`stats-cell stats-cell--${step}`} />
      ))}
      More
    </span>
  );
}

const WEEKDAYS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

/**
 * A GitHub-style calendar: a column per week, Monday at the top. Each cell
 * says its day and rounds on hover and to screen readers; the totals above
 * and the table below carry the same numbers as text.
 */
function Calendar({ days, played, weeks }: { days: ReadonlyMap<string, number>; played: readonly string[]; weeks: number }) {
  // Wider than the card once it covers more weeks: it opens on the latest.
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollLeft = box.current.scrollWidth;
  }, [weeks]);
  const today = localDay();
  const playedSet = new Set(played);
  const weekday = (new Date().getDay() + 6) % 7; // Monday 0
  const start = addDays(today, -(weeks - 1) * 7 - weekday);
  const columns: string[][] = [];
  for (let week = 0; week < weeks; week++) {
    columns.push(Array.from({ length: 7 }, (_, d) => addDays(start, week * 7 + d)));
  }
  const total = [...days.entries()].filter(([day]) => day >= start).reduce((n, [, count]) => n + count, 0);

  return (
    <div className="stats-calendar" role="img" aria-label={`${plural(total, 'round')} finished in the last ${weeks} weeks`} ref={box}>
      <div className="stats-calendar__days" aria-hidden="true">
        {WEEKDAYS.map((name, index) => (
          <span key={index}>{name}</span>
        ))}
      </div>
      <div className="stats-calendar__grid">
        {columns.map((column) => (
          <div key={column[0]} className="stats-calendar__week">
            {column.map((day) => {
              if (day > today) return <span key={day} className="stats-cell stats-cell--future" />;
              const rounds = days.get(day) ?? 0;
              const step = level(rounds, playedSet.has(day));
              return (
                <span
                  key={day}
                  className={`stats-cell stats-cell--${step}${day === today ? ' stats-cell--today' : ''}`}
                  title={`${dayLabel(day)}: ${rounds ? plural(rounds, 'round') : playedSet.has(day) ? 'played' : 'no rounds'}`}
                />
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}

function WinBar({ won, decided }: { won: number; decided: number }) {
  if (!decided) return <span className="muted small">—</span>;
  const share = won / decided;
  return (
    <span className="stats-win" title={`${won} won of ${decided}`}>
      <span className="stats-win__bar">
        <span className="stats-win__fill" style={{ width: `${share * 100}%` }} />
      </span>
      <span className="small">{Math.round(share * 100)}%</span>
    </span>
  );
}

/**
 * What the games kept before this page existed: Tenite boards and List lists
 * you have cleared or tried, and your best Higher or Lower streaks.
 */
function Collections() {
  const tenite = counts(readLocal<Record<string, string>>('progress:tenaball', {}));
  const list = counts(readLocal<Record<string, string>>('progress:list', {}));
  const bests = higherLowerBests();
  if (!tenite.total && !list.total && !bests.length) return null;
  return (
    <section className="card stack">
      <div className="card__title" style={{ marginBottom: 0 }}>
        Collections
      </div>
      <div className="stats-collections">
        {tenite.total ? <Collection to="/game/tenite" icon="🔟" title="Tenite" noun="board" {...tenite} /> : null}
        {list.total ? <Collection to="/game/list" icon="⏰" title="List" noun="category" {...list} /> : null}
      </div>
      {bests.length ? (
        <div className="stack-sm">
          <strong className="small">Best Higher or Lower streaks</strong>
          <div className="stats-table-wrap">
            <table className="stats-table">
              <thead>
                <tr>
                  <th scope="col">Category</th>
                  {DIFFICULTIES.map((level) => (
                    <th key={level} scope="col" className="num">
                      {DIFFICULTY_META[level].label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {bests.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {row.scores.map((score, i) => (
                      <td key={DIFFICULTIES[i]} className="num">
                        {score || <span className="faint">—</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** One game's cleared puzzles: the number, then what you have opened as a bar, green cleared and yellow not yet. */
function Collection({ to, icon, title, noun, won, total }: { to: string; icon: string; title: string; noun: 'board' | 'category'; won: number; total: number }) {
  const many = (n: number) => (n === 1 ? noun : noun === 'board' ? 'boards' : 'categories');
  const left = total - won;
  return (
    <Link to={to} className="stats-collection">
      <span className="stats-collection__head">
        <span aria-hidden="true">{icon}</span> {title}
        <span className="stats-collection__go" aria-hidden="true">
          →
        </span>
      </span>
      <span className="stats-collection__count">
        <strong>{won}</strong> {many(won)} cleared
      </span>
      <span className="stats-collection__bar" aria-hidden="true">
        <span style={{ width: `${(won / total) * 100}%` }} />
      </span>
      <span className="small muted">{left ? `${left} started, not cleared` : 'Every one you started'}</span>
    </Link>
  );
}

function counts(progress: Record<string, string>): { won: number; total: number } {
  const values = Object.values(progress ?? {});
  return { won: values.filter((value) => value === 'won').length, total: values.length };
}

const HL_CATEGORIES: Record<string, string> = {
  age: 'Age',
  earnings: 'Career Earnings',
  yearEarnings: `Earnings in ${EARNINGS_YEAR}`,
  fncsWins: 'FNCS Wins',
  fncsFinals: 'FNCS Finals',
  placement: 'Placement',
  mixed: 'Mixed',
};
/** Higher or Lower keeps a best per category and level (`best:higher-lower:<category>:roster:<level>`): a row per category played. */
function higherLowerBests(): { label: string; scores: number[] }[] {
  return Object.entries(HL_CATEGORIES)
    .map(([id, label]) => ({
      label,
      scores: DIFFICULTIES.map((level) => Number(readLocal<number>(`best:higher-lower:${id}:roster:${level}`, 0)) || 0),
    }))
    .filter((row) => row.scores.some((score) => score > 0));
}

const OUTCOME: Record<Outcome, string> = { won: 'Won', lost: 'Lost', 'gave-up': 'Gave up', cleared: 'Played' };

function Recent({ log }: { log: readonly LoggedRound[] }) {
  const recent = log.slice(-LATEST).reverse();
  if (!recent.length) return null;
  return (
    <section className="card stack-sm">
      <div className="card__title" style={{ marginBottom: 0 }}>
        Latest rounds
      </div>
      <ul className="stats-recent">
        {recent.map((round) => {
          const game = getGame(round.g);
          return (
            <li key={`${round.t}-${round.g}`}>
              <span aria-hidden="true">{game?.icon}</span>
              <span className="stats-recent__game">{game?.title ?? round.g}</span>
              {round.p ? <span className="small">{round.p}</span> : null}
              {ENDLESS.includes(round.g) ? null : (
                <span className={`stats-outcome stats-outcome--${round.o}`}>{OUTCOME[round.o]}</span>
              )}
              {typeof round.s === 'number' ? (
                <span className="small muted">
                  {ENDLESS.includes(round.g) && !round.d ? 'streak' : 'score'} {round.s}
                </span>
              ) : round.n && round.o === 'won' ? (
                <span className="small muted">
                  {round.n === 1 ? '1 guess' : `${round.n} guesses`}
                  {SHOW_TIMES && round.ms ? ` · ${duration(round.ms)}` : ''}
                </span>
              ) : null}
              {round.c ? <span className="small muted">· a friend’s challenge</span> : null}
              {round.d ? <span className="small muted">· daily</span> : null}
              <span className="small faint stats-recent__when">{ago(round.t)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/** "just now", "3 h ago", "yesterday", "5 days ago", or a date. */
function ago(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 2) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const today = localDay();
  const day = localDay(new Date(at));
  if (day === today) return `${Math.round(minutes / 60)} h ago`;
  if (day === addDays(today, -1)) return 'yesterday';
  const daysAgo = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${day}T12:00:00`)) / 86_400_000);
  if (daysAgo < 7) return `${daysAgo} days ago`;
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}
