import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { DailyEnd, DailyPending } from '@/components/DailyEnd';
import { Banner, Hearts, OptionCard, OptionGrid, Stat, StatusDot, StatusLegend } from '@/components/ui';
import { useDailyRound, usePlayMode } from '@/daily/useDailyRound';
import { restoreDaily, result as dailyResult, shareGrid, snapshot } from './daily';
import { WhatCounts } from '@/components/Glossary';
import type { Board } from '@/data/liquipedia/rankings';
import { loadFacts, type Facts } from '@/data/liquipedia/facts';
import type { Majors } from '@/data/liquipedia/majors';
import type { Orgs } from '@/data/liquipedia/orgs';
import type { Pools } from '@/data/liquipedia/pools';
import { Rankings } from '@/data/liquipedia/rankings';
import type { Roster } from '@/data/liquipedia/roster';
import { useMajors } from '@/data/liquipedia/useMajors';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { usePools } from '@/data/liquipedia/usePools';
import { useRankings } from '@/data/liquipedia/useRankings';
import { useRoster } from '@/data/liquipedia/useRoster';
import { activePool, useEventMode } from '@/games/shared/mode';
import { termsIn } from '@/games/shared/glossary';
import { poolPlayers } from '@/games/shared/pool';
import { pickFresh, useProgress, type PuzzleStatus } from '@/games/shared/progress';
import type { Searchable } from '@/lib/text';
import { useBestScore } from '@/lib/storage';
import { option, useChallenge } from '@/lib/challenge';
import { getGame } from '@/games/registry';
import { dayMonthYear, ordinal, plural } from '@/lib/format';
import {
  applyGuess,
  canHint,
  createGame,
  giveUp,
  HARD_LIVES,
  hintsOn,
  takeHint,
  namedIn,
  slotsIn,
  type Difficulty,
  type GameState,
  type Placed,
  record as roundRecord,
} from './engine';
import { derivedBoards } from './derived-boards';
import { globalsBoards } from './globals-boards';
import { SOCIAL_GROUP, socialBoards } from './social-boards';
import { recordBoards } from './record-boards';
import { winnerBoards } from './winner-boards';
import { useSocials } from '@/data/useSocials';
import { fieldBoards, poolRankings } from './pool-boards';
import './tenaball.css';
import { usePopularBoards } from './popular';
import { boardQualities, boardSearchFields, pickerLabel } from './board-quality';
import { categorySearch, groupByQuality } from '@/lib/category-search';

const meta = getGame('tenaball')!;

/** "1st", "1st and 2nd", "1st, 2nd and 4th". */
const ranksText = (rows: readonly Placed[]) => {
  const words = rows.map((row) => ordinal(row.rank));
  return words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}` : words[0];
};

/**
 * What a right guess says. One row reads as it always has; a name that went
 * into several rows of the pairs board says every one of them, closed or not.
 */
function placedMessage(name: string, placed: readonly Placed[], team: boolean): string {
  if (placed.length === 1) {
    const [{ rank, remaining }] = placed;
    if (remaining > 0) return `${name} — ${ordinal(rank)}. ${plural(remaining, 'name')} to go on that one.`;
    // A team slot closing is worth saying out loud; a one-name board has
    // nothing to close, so it keeps the flatter wording it always had.
    return team ? `${name} — that completes ${ordinal(rank)}.` : `${name} — number ${rank}.`;
  }
  const closed = placed.filter((row) => row.remaining === 0);
  const open = placed.filter((row) => row.remaining > 0);
  if (!open.length) return `${name} — that completes ${ranksText(closed)}.`;
  const same = open.every((row) => row.remaining === open[0].remaining);
  if (!closed.length && same) return `${name} — ${ranksText(open)}. ${plural(open[0].remaining, 'name')} to go on each.`;
  // "2nd has 1 name to go", "2nd and 4th have 1 name to go each", or row by row when they differ.
  const left = same
    ? `${ranksText(open)} ${open.length > 1 ? 'have' : 'has'} ${plural(open[0].remaining, 'name')} to go${open.length > 1 ? ' each' : ''}`
    : open.map((row) => `${ordinal(row.rank)} has ${plural(row.remaining, 'name')} to go`).join(', ');
  return closed.length ? `${name} — that completes ${ranksText(closed)}; ${left}.` : `${name} — ${left}.`;
}

const DIFFICULTIES: { id: Difficulty; label: string; hint: string }[] = [
  { id: 'easy', label: '🟢 Easy', hint: 'Unlimited guesses.' },
  { id: 'hard', label: '🔴 Hard', hint: `${HARD_LIVES} lives; every wrong answer costs one.` },
];


export default function TenaballGame() {
  const { roster, error: rosterError } = useRoster();
  const { rankings, error: rankingsError } = useRankings();
  const { orgs, error: orgsError } = useOrgs();
  // Every player's finish at every major: the Globals boards are built from it.
  const { majors, error: majorsError } = useMajors();
  const { pools } = usePools();

  return (
    <LiquipediaGate
      error={rosterError ?? rankingsError ?? orgsError ?? majorsError}
      ready={Boolean(roster && rankings && orgs && majors)}
    >
      {roster && rankings && orgs && majors ? (
        <Game roster={roster} rankings={rankings} orgs={orgs} majors={majors} pools={pools} />
      ) : null}
    </LiquipediaGate>
  );
}

function Game({
  roster,
  rankings,
  orgs,
  majors,
  pools,
}: {
  roster: Roster;
  rankings: Rankings;
  orgs: Orgs;
  majors: Majors;
  pools: Pools | null;
}) {
  const [difficulty, setDifficulty] = useState<Difficulty>('easy');
  /** Follower counts: a daily may be a follower board, so the daily waits for them. */
  const socials = useSocials();
  const [dailyOn, setDailyOn] = usePlayMode('tenaball');
  const daily = useDailyRound('tenaball', {
    on: dailyOn,
    ready: socials !== null,
    restore: (puzzle, saved) => restoreDaily(puzzle, rankings, roster, socials, majors, saved, facts),
    snapshot,
    finished: (state) => state.status !== 'playing',
    result: dailyResult,
  });
  const [practice, setPractice] = useState<GameState | null>(null);
  const game = dailyOn ? daily.state : practice;
  const setGame = (next: GameState | null) => (dailyOn ? next && daily.setState(next) : setPractice(next));
  /** A friend's board from a challenge link, and whether the board on screen is it. */
  const { challenge, clear: clearChallenge } = useChallenge();
  const [challenged, setChallenged] = useState(false);

  useRoundRecorder('tenaball', dailyOn ? daily.endedHere : game !== null && game.status !== 'playing', () => ({
    title: `Tenite — ${game!.board.title}`,
    data: rankings.generated,
    setup: dailyOn
      ? { daily: daily.day, level: game!.difficulty }
      : { event, level: game!.difficulty, ...(challenged ? { challenge: true } : {}) },
    ...roundRecord(game!),
  }));
  const shell = { game: meta, dataNote: <RosterNote />, daily: { on: dailyOn, number: daily.number, setOn: setDailyOn } };
  // Green, yellow or red in the picker: completed, tried, not played.
  const { statusOf, mark } = useProgress('tenaball');
  useEffect(() => {
    if (game && game.status !== 'playing') mark(game.board.id, game.status === 'won');
  }, [game, mark]);
  const [query, setQuery] = useState('');
  /** The full category list, behind "All categories" so the popular ones come first. */
  const [showAll, setShowAll] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: string; message: string } | null>(null);
  /** Flags, by page name, for the flag hint. */
  const flags = useMemo(() => new Map(roster.players.map((player) => [player.id, player])), [roster]);
  /** Fame band by page name, for the picker's order (`board-quality.ts`). */
  const tierOf = useCallback((key: string) => flags.get(key)?.tier, [flags]);

  const [event] = useEventMode();
  const pool = activePool(pools, event);

  /**
   * Career facts, loaded for the board picker and inside an event mode.
   *
   * Three of the field boards — LAN appearances, FNCS grand finals played,
   * tournaments played — and the FNCS and Div Cup winners boards need
   * `facts.json`, which is over 700 KB. The daily does not: its board comes
   * pinned in the day's descriptor, so the live site, daily only, never pays
   * for it. The boards appear when it lands, without holding the page up.
   */
  const [facts, setFacts] = useState<Facts | null>(null);
  const wantFacts = Boolean(pool) || !dailyOn;
  useEffect(() => {
    if (!wantFacts) return;
    let cancelled = false;
    loadFacts().then(
      (loaded) => {
        if (!cancelled) setFacts(loaded);
      },
      // A missing facts.json costs two boards, not the game.
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [wantFacts]);

  /**
   * The boards on offer: this field's, or the shipped all-time set.
   *
   * A field that cannot fill even one board falls back rather than showing an
   * empty picker — see the note under the difficulty cards.
   */
  const derived = useMemo(() => {
    if (!pool) return null;
    const built = poolRankings(
      pool,
      poolPlayers(roster, pools, event),
      facts,
      orgs,
      rankings.generated,
    );
    return built.boards.length > 0 ? built : null;
  }, [pool, roster, pools, event, facts, orgs, rankings.generated]);

  /**
   * The all-time set, plus the boards built from the roster in place.
   *
   * Wrapped back into a `Rankings` so the picker, the search and the Random
   * button cannot tell where a board came from — the same trick the field
   * boards use.
   */
  const allTime = useMemo(
    () =>
      new Rankings({
        generated: rankings.generated,
        slots: rankings.slots,
        boards: [
          // The 2026 Solo FNCS field first, a heading of its own while the event
          // is the news (`FIELD_POOLS`).
          ...fieldBoards(pools, roster, facts, orgs),
          ...rankings.boards,
          ...globalsBoards(majors, roster),
          ...derivedBoards(roster.players),
          ...(facts ? [...winnerBoards(facts, roster), ...recordBoards(facts, roster)] : []),
          ...socialBoards(roster, socials),
        ],
        tournaments: rankings.tournaments,
      }),
    [rankings, roster, socials, majors, facts, pools, orgs],
  );

  const active = derived ?? allTime;
  // True when a mode is on but its field was too small to rank ten of anything.
  const fellBack = Boolean(pool) && derived === null;

  // A board id is a score key, and the field boards carry their own prefix, so
  // a best score never leaks between the field and the all-time set.
  //
  // Only on a real change of mode: run on mount too (React runs effects twice
  // in development), it wiped the board a challenge link had just opened.
  const lastEvent = useRef(event);
  useEffect(() => {
    if (lastEvent.current === event) return;
    lastEvent.current = event;
    setPractice(null);
  }, [event]);

  const start = useCallback(
    (board: Board | null, level: Difficulty = difficulty, fromChallenge = false) => {
      if (!board) return;
      setFeedback(null);
      setChallenged(fromChallenge);
      if (!fromChallenge) clearChallenge();
      sendStart('tenaball', false);
      setPractice(createGame(board, level));
    },
    [difficulty, clearChallenge],
  );

  /**
   * A challenge link opens its board straight away, at the sender's level.
   *
   * Waits for `facts.json` when the board is not in the shipped set yet: the
   * winner and record boards are built from it after the page loads. A board
   * that is still not there once it has (another data build) is ignored, and
   * the normal setup shows.
   */
  const tried = useRef(false);
  useEffect(() => {
    if (!challenge || dailyOn || tried.current || practice) return;
    const board = active.boards.find((candidate) => candidate.id === challenge.s);
    if (!board && !facts) return;
    tried.current = true;
    if (board) start(board, option(challenge, 'level', ['easy', 'hard'] as const, 'easy'), true);
  }, [challenge, dailyOn, practice, active, facts, start]);

  // Set on the dashboard (`popular.ts`); the built-in list until it arrives.
  const popularList = usePopularBoards();
  const popular = useMemo(
    () =>
      popularList
        .map(({ id }) => active.boards.find((board) => board.id === id))
        .filter((board): board is Board => Boolean(board)),
    [active, popularList],
  );

  /**
   * What the guess box searches.
   *
   * Deliberately the *whole* population, never the ten answers — searching the
   * board would print the solution into the dropdown. A country board searches
   * every country, so typing "bra" offers Brazil whether or not Brazil is in
   * the top ten, and the board decides.
   */
  const searchPool: readonly Searchable[] = useMemo(() => {
    if (!game) return [];
    if (game.board.entity === 'org') {
      /*
       * Keyed by display name, because that is what an org board ranks on.
       *
       * This was a real bug: the rows carry "FaZe Clan" and this list used to
       * hand back `org.id`, which is the page name "FaZe_Clan". They never
       * matched, so every organisation whose name contains a space — 339 of
       * 979, including seven of the ten on the all-time earnings board — was
       * marked wrong when you typed it correctly.
       *
       * The board's own labels are unioned in afterwards: a handful of orgs
       * earn enough to rank without having a roster entry in `orgs.json`
       * (COOLER Esport, Gentside), and an answer you cannot type is the same
       * bug wearing a different hat.
       */
      const rows = new Map<string, Searchable>();
      for (const org of orgs.orgs) rows.set(org.name, { id: org.name, name: org.name });
      for (const row of [...game.board.rows, game.board.next]) {
        if (!rows.has(row.key)) rows.set(row.key, { id: row.key, name: row.label });
      }
      return [...rows.values()];
    }
    if (game.board.entity === 'country') {
      const names = new Set(roster.players.map((p) => p.countryName).filter(Boolean) as string[]);
      for (const row of [...game.board.rows, game.board.next]) names.add(row.key);
      return [...names].map((name) => ({ id: name, name }));
    }
    if (game.board.entity === 'tournament') {
      // The notebook's list already covers every answer; the union is the same
      // belt-and-braces the org branch above wears, for a board built anywhere
      // else — an event nobody can type is a slot nobody can fill.
      const names = new Set(rankings.tournaments);
      for (const row of [...game.board.rows, game.board.next]) names.add(row.key);
      return [...names].map((name) => ({ id: name, name }));
    }
    return roster.players;
  }, [game, orgs, roster, rankings]);

  const scoreKey = game ? `tenaball:${game.board.id}:${game.difficulty}` : 'tenaball:none';
  const { best, submit: submitScore } = useBestScore(scoreKey);

  if (!game && dailyOn) {
    // A day played before its board was kept: the whole board, then the score
    // (the user, 14 Oct 2026: "have like a full description… even if it [is] the past game").
    const answers = daily.status === 'played' ? daily.answers : null;
    return (
      <GameShell {...shell}>
        <div className="stack tb-play">
          {answers ? (
            <>
              <BoardHead board={answers.board} generated={rankings.generated} />
              <Slots game={answers} reveal />
            </>
          ) : null}
          <DailyPending status={daily.status} error={daily.error} game="tenaball" played={daily.played} />
        </div>
      </GameShell>
    );
  }

  if (!game) {
    return (
      <GameShell {...shell}>
        <div className="stack">
          <section className="card stack">
            <div className="card__title">Difficulty</div>
            <OptionGrid>
              {DIFFICULTIES.map((option) => (
                <OptionCard
                  key={option.id}
                  label={option.label}
                  hint={option.hint}
                  selected={difficulty === option.id}
                  onClick={() => setDifficulty(option.id)}
                />
              ))}
            </OptionGrid>
          </section>

          {pool && !fellBack ? (
            <p className="small muted center" style={{ margin: 0 }}>
              Every board below is the <strong>{pool.label}</strong> field only.
            </p>
          ) : null}
          {fellBack ? (
            <Banner tone="info" title={`${pool?.label} is too small for a top ten`}>
              Not enough of that field can be ranked ten deep on anything, so these are the
              all-time boards.
            </Banner>
          ) : null}

          {/* A field's own boards are all relevant to it; the popular list is for the all-time set. */}
          {!derived && popular.length > 0 ? (
            <>
              <button
                type="button"
                className="btn btn--primary btn--lg btn--block"
                onClick={() => start(pickFresh(popular, statusOf))}
              >
                🎲 Random popular category
              </button>
              <section className="card stack">
                <div className="card__title">Popular categories</div>
                <div className="tb-popular">
                  {popular.map((board) => (
                    <BoardOption key={board.id} board={board} status={statusOf(board.id)} onPick={(picked) => start(picked)} />
                  ))}
                </div>
              </section>
              {showAll ? (
                <>
                  <button
                    type="button"
                    className="btn btn--block"
                    onClick={() => start(pickFresh(active.boards, statusOf))}
                  >
                    🎲 Random from all {active.boards.length}
                  </button>
                  <CategoryPicker
                    rankings={active}
                    query={query}
                    onQuery={setQuery}
                    onPick={(board) => start(board)}
                    statusOf={statusOf}
                    tierOf={tierOf}
                  />
                </>
              ) : (
                <button type="button" className="btn btn--block" onClick={() => setShowAll(true)}>
                  All {active.boards.length} categories: seasons, regions, Div Cups…
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="btn btn--primary btn--lg btn--block"
                onClick={() => start(pickFresh(active.boards, statusOf))}
              >
                🎲 Random category
              </button>

              <CategoryPicker
                rankings={active}
                query={query}
                onQuery={setQuery}
                onPick={(board) => start(board)}
                statusOf={statusOf}
                tierOf={tierOf}
              />
            </>
          )}
        </div>
      </GameShell>
    );
  }

  const { board } = game;
  const slots = slotsIn(game);
  const finished = game.status !== 'playing';

  const guess = (entity: Searchable) => {
    const result = applyGuess(game, entity.id, entity.name);
    setGame(result.state);
    // Recorded here rather than during render — a state setter in the render
    // body re-renders forever.
    if (result.state.status !== 'playing') submitScore(result.state.found.size);
    switch (result.outcome.kind) {
      case 'correct':
      case 'partial': {
        const team = slotsIn(result.state)[result.outcome.rank - 1].members.length > 1;
        setFeedback({ tone: 'var(--success)', message: placedMessage(entity.name, result.outcome.placed, team) });
        break;
      }
      case 'duplicate':
        setFeedback({ tone: 'var(--warning)', message: `${entity.name} is already on the board.` });
        break;
      case 'level':
        setFeedback({
          tone: 'var(--warning)',
          message: `${entity.name} is also ${ordinal(result.outcome.rank)}, level with ${result.outcome.holder} — no penalty.`,
        });
        break;
      case 'eleventh':
        // Wrong, and it cost a life; only how close it was is worth saying.
        setFeedback({
          tone: 'var(--danger)',
          message: result.outcome.level
            ? `${entity.name} is level with 10th but ranked out by the tie rule — not in the top ten.`
            : `${entity.name} is 11th — just outside the top ten.`,
        });
        break;
      default:
        setFeedback({ tone: 'var(--danger)', message: `${entity.name} is not in this top ten.` });
    }
  };

  return (
    <GameShell
      {...shell}
      toolbar={
        dailyOn ? null : (
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              clearChallenge();
              setPractice(null);
            }}
          >
            ↺ New category
          </button>
        )
      }
    >
      {/* `tb-play` is what makes the round fit a laptop screen without
          scrolling: it tightens the shared stats and stacking, and it is the
          container the board measures to decide on two columns of five. */}
      <div className="stack tb-play">
        <div className="stats">
          <Stat label="Found" value={`${game.found.size}/${slots.length}`} />
          {game.difficulty === 'hard' ? (
            <Stat label="Lives" value={<Hearts left={Math.max(0, game.lives)} total={game.maxLives} />} />
          ) : null}
          <Stat label="Best" value={best} />
        </div>

        {!dailyOn && challenged ? <ChallengeNote challenge={challenge} done={finished} /> : null}
        <BoardHead board={board} generated={rankings.generated} />
        <Slots
          game={game}
          hint={(rank) => setGame(takeHint(game, rank))}
          flagOf={(key) => {
            const player = flags.get(key);
            return player ? { code: player.country, name: player.countryName } : null;
          }}
        />
        {!finished && hintsOn(board) ? (
          <p className="tiny faint center" style={{ margin: 0 }}>
            {board.entity === 'player' ? 'Stuck? Tap 🏳️ on a slot to see its flag' : 'Stuck? Tap 🔤 on a slot to see its first letter'}
            {Number.isFinite(game.lives) ? ' (costs a life, not on your last).' : '.'}
          </p>
        ) : null}

        {feedback ? (
          <p className="small center" style={{ color: feedback.tone }}>
            {feedback.message}
          </p>
        ) : null}

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={game.status === 'won' ? 'All ten found!' : 'Board over'}
            >
              {game.status === 'won'
                ? `Every slot filled${game.wrong.length ? ` with ${game.wrong.length} wrong ${game.wrong.length === 1 ? 'answer' : 'answers'}` : ''}.`
                : `You found ${game.found.size} of ${slots.length}. The rest are revealed above.`}
            </Banner>
            {dailyOn ? (
              <DailyEnd
                game="tenaball"
                number={daily.number}
                day={daily.day}
                result={dailyResult(game)}
                grid={shareGrid(game)}
              />
            ) : (
              <>
                <ShareRound
                  game={meta}
                  lines={[
                    `${board.title} — ${game.found.size}/${slots.length}${game.hinted.size ? ` (${plural(game.hinted.size, 'hint')})` : ''}`,
                    ...shareGrid(game).slice(0, Number.isFinite(game.lives) ? 3 : 2),
                  ]}
                  challenge={
                    derived ? null : { s: board.id, o: { level: game.difficulty }, b: `${game.found.size}/${slots.length}` }
                  }
                />
                <button
                  type="button"
                  className="btn btn--primary btn--lg btn--block"
                  onClick={() => {
                    clearChallenge();
                    setPractice(null);
                  }}
                >
                  New category
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="stack-sm">
            <PlayerSearch
              players={searchPool}
              onPick={guess}
              placeholder={
                board.entity === 'org'
                  ? 'Name an organisation…'
                  : board.entity === 'country'
                    ? 'Name a country…'
                    : board.entity === 'tournament'
                      ? 'Name a tournament…'
                      : 'Name a player…'
              }
              buttonLabel="Enter"
              autoFocus
            />
            <div className="row" style={{ justifyContent: 'center' }}>
              <GiveUpButton onGiveUp={() => setGame(giveUp(game))} />
            </div>
          </div>
        )}
      </div>
    </GameShell>
  );
}

/**
 * The date a board's numbers are from: the one a daily was pinned with, or for
 * any other board the data's — today's for the follower counts, which the
 * server fetches daily. None for a board about one tournament, whose results
 * do not move.
 */
function asOfFor(board: Board, generated: string): string | null {
  if (board.asOf) return board.asOf;
  if (board.id.startsWith('tournament:')) return null;
  return board.group === SOCIAL_GROUP ? new Date().toISOString().slice(0, 10) : generated || null;
}

/**
 * The board's name with the date its numbers are from beside it — "Top 10 by
 * career earnings (as of 13 Oct 2026)" (the user, 14 Oct 2026: "career
 * earnings (As of ...) Or something like that, so it's clear from what date
 * it is") — then its tie rule. A past daily keeps the date it was played on.
 */
function BoardHead({ board, generated }: { board: Board; generated: string }) {
  const asOf = asOfFor(board, generated);
  return (
    <section className="card tb-head">
      <div className="tb-head__row">
        <span className="tb-head__group">{board.group}</span>
        <h2 className="tb-head__title">
          {board.title}
          {asOf ? <span className="tb-head__asof"> (as of {dayMonthYear(asOf)})</span> : null}
        </h2>
      </div>
      <p className="tiny faint">{board.tieRule}</p>
      <WhatCounts terms={termsIn(`${board.group} ${board.title}`, board.id)} />
    </section>
  );
}

/**
 * The ten slots. In play, what is named so far; once over, the rest revealed
 * in red. `reveal` is the answer key alone, every row plain — for a day played
 * before its board was kept, where which ones were found is not known.
 */
function Slots({
  game,
  reveal = false,
  hint,
  flagOf,
}: {
  game: GameState;
  reveal?: boolean;
  /** Shows a slot's hint: its flag on a player board, its first letter on the others. */
  hint?: (rank: number) => void;
  flagOf?: (key: string) => { code: string | null; name: string | null } | null;
}) {
  const slots = slotsIn(game);
  const finished = reveal || game.status !== 'playing';
  /*
   * Whether the value column says anything the slot number has not.
   *
   * On a tournament board the value *is* the finishing position, so every row
   * would print its own rank back at itself. Asked of the board rather than of
   * each row, because a board written before the notebook ranked placements has
   * two players per position — 1st is rows 1 and 2 — and there half the numbers
   * do carry information.
   */
  const showValues = slots.some((slot) => slot.row.display !== String(slot.rank));
  return (
    <ol className="tb-list list-reset">
      {slots.map((slot) => {
        const named = namedIn(game, slot.rank);
        const complete = game.found.has(slot.rank);
        const missed = finished && !complete && !reveal;
        const value = showValues ? slot.row.display : '';
        return (
          <li
            key={slot.rank}
            className={`tb-slot${complete ? ' tb-slot--filled' : ''}${
              missed ? ' tb-slot--missed' : ''
            }${!complete && !finished && named.size > 0 ? ' tb-slot--partial' : ''}`}
          >
            <span className={`tb-slot__rank${slot.rank <= 3 ? ` tb-slot__rank--${['gold', 'silver', 'bronze'][slot.rank - 1]}` : ''}`}>
              {slot.rank}
            </span>
            <span className="tb-slot__name">
              {slot.members.map((member) =>
                named.has(member.key) || reveal ? (
                  <span key={member.key} className="tb-member">
                    {member.label}
                  </span>
                ) : finished ? (
                  <span key={member.key} className="tb-member tb-member--revealed">
                    {member.label}
                  </span>
                ) : (
                  <span key={member.key} className="tb-member tb-member--blank">
                    —
                  </span>
                ),
              )}
              {(missed || reveal) && slot.also ? (
                <span className="tb-member tb-member--revealed">
                  or {slot.also.map((member) => member.label).join(' & ')}
                </span>
              ) : null}
            </span>
            {!complete && !finished && game.hinted.has(slot.rank) ? (
              <span className="tb-slot__hint">
                {game.board.entity === 'player'
                  ? slot.members
                      .filter((member) => !named.has(member.key))
                      .map((member) => {
                        const flag = flagOf?.(member.key);
                        return flag?.code ? (
                          <CountryBadge key={member.key} code={flag.code} name={flag.name} />
                        ) : (
                          <span key={member.key} title="No nationality on record">
                            ?
                          </span>
                        );
                      })
                  : slot.members
                      .filter((member) => !named.has(member.key))
                      .map((member) => <span key={member.key}>{member.label.slice(0, 1).toUpperCase()}…</span>)}
              </span>
            ) : null}
            {hint && !complete && !finished && !game.hinted.has(slot.rank) && hintsOn(game.board) ? (
              <button
                type="button"
                className="tb-slot__hint-btn"
                disabled={!canHint(game, slot.rank)}
                onClick={() => hint(slot.rank)}
                aria-label={`${game.board.entity === 'player' ? 'Show the flag' : 'Show the first letter'} for ${ordinal(slot.rank)}${Number.isFinite(game.lives) ? ', costs a life' : ''}`}
                title={game.board.entity === 'player' ? 'Show the flag' : 'Show the first letter'}
              >
                {game.board.entity === 'player' ? '🏳️' : '🔤'}
              </button>
            ) : null}
            <span className="tb-slot__value">{complete || finished ? value : ''}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The category list.
 *
 * About twelve hundred boards: too many for a grid of cards, exactly right for
 * a search box over headed groups — you either know what you want and type two
 * words of it, or you scroll the group you fancy.
 *
 * Unsearched, the groups run best first and so do the boards inside them
 * (`board-quality.ts`: career earnings and the World Cup at the top, single
 * Div Cup seasons of the small regions at the bottom). Searching flattens the
 * groups into one list, best match first (`lib/category-search.ts`): headings
 * over a ranked list would put a weak match under a strong heading above a
 * strong match under a weak one.
 */
function CategoryPicker({
  rankings,
  query,
  onQuery,
  onPick,
  statusOf,
  tierOf,
}: {
  rankings: Rankings;
  query: string;
  onQuery: (value: string) => void;
  onPick: (board: Board) => void;
  statusOf: (board: string) => PuzzleStatus | null;
  /** The roster's fame band for a page name: famous answers rank a board higher. */
  tierOf: (key: string) => string | undefined;
}) {
  const quality = useMemo(() => boardQualities(rankings.boards, tierOf), [rankings, tierOf]);
  const scoreOf = useCallback((board: Board) => quality.get(board.id) ?? 0, [quality]);
  const grouped = useMemo(() => groupByQuality(rankings.boards, (board) => board.group, scoreOf), [rankings, scoreOf]);
  const index = useMemo(() => categorySearch(rankings.boards, boardSearchFields, scoreOf), [rankings, scoreOf]);
  const searching = query.trim() !== '';
  const matches = useMemo(() => (searching ? index.search(query) : null), [index, query, searching]);

  return (
    <section className="card stack">
      <div className="row-between">
        <div className="card__title">Or pick a category</div>
        <span className="tiny faint">
          {matches ? plural(matches.length, 'match', 'matches') : `${rankings.boards.length} available`}
        </span>
      </div>
      <StatusLegend statuses={rankings.boards.map((board) => statusOf(board.id))} />
      <input
        className="input"
        value={query}
        placeholder="Search — “wc”, “eu 2025”, “bugha”, “lan”…"
        onChange={(event) => onQuery(event.target.value)}
        aria-label="Search categories"
        autoComplete="off"
        spellCheck={false}
      />
      {matches && matches.length === 0 ? (
        <p className="small muted">Nothing matches “{query}”.</p>
      ) : (
        <div className="picker-list">
          {matches ? (
            <div className="picker-list__group">
              {matches.map((board) => (
                <BoardOption key={board.id} board={board} status={statusOf(board.id)} onPick={onPick} />
              ))}
            </div>
          ) : (
            grouped.map(([group, boards]) => (
              <div key={group} className="stack-sm">
                <h3 className="picker-list__head">{group}</h3>
                <div className="picker-list__group">
                  {boards.map((board) => (
                    <BoardOption key={board.id} board={board} status={statusOf(board.id)} onPick={onPick} />
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}

/**
 * One board in a picker, by its short name ("Career earnings": every board is
 * a top ten, so the "Top 10" in front of each said nothing), with its dot:
 * green completed, yellow tried, a ring for not played yet. (The rings were
 * taken out on 20 Dec 2026 and put back the same day — the user: "I liked
 * having played, completed for tenite categories".)
 */
function BoardOption({
  board,
  status,
  onPick,
}: {
  board: Board;
  status: PuzzleStatus | null;
  onPick: (board: Board) => void;
}) {
  return (
    <button type="button" className="picker-option" title={board.title} onClick={() => onPick(board)}>
      <StatusDot status={status} />
      {pickerLabel(board.title)}
    </button>
  );
}

