import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { DailyEnd, DailyPending } from '@/components/DailyEnd';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { GameShell } from '@/components/GameShell';
import { useDailyRound, usePlayMode } from '@/daily/useDailyRound';
import { useToday } from '@/daily/useDay';
import { RosterNote } from '@/components/LiquipediaGate';
import { GiveUpButton } from '@/components/GiveUpButton';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { Banner, OptionCard, OptionGrid, Stat } from '@/components/ui';
import type { Facts } from '@/data/liquipedia/facts';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useSocials } from '@/data/useSocials';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import type { Pools } from '@/data/liquipedia/pools';
import { EXPORT_DATE, type Roster, type RosterPlayer } from '@/data/liquipedia/roster';
import { DIFFICULTIES, DIFFICULTY_META } from '@/games/shared/difficulty';
import { activePool, useEventMode } from '@/games/shared/mode';
import { poolPlayers } from '@/games/shared/pool';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { money, ordinal, playerMoney, plural } from '@/lib/format';
import { CountryBadge } from '@/components/CountryBadge';
import { readLocal, useBestScore, useLocalState, writeLocal } from '@/lib/storage';
import { newId } from '@/lib/uuid';
import { daysBetween, isDayKey } from '@/daily/day';
import { getGame } from '@/games/registry';
import {
  CATEGORIES,
  EARNINGS_YEAR,
  SOCIAL_CATEGORIES,
  answerLabel,
  correctAnswer,
  createGame,
  freshest,
  giveUp,
  hasEqualButton,
  isOffered,
  mixedCategories,
  nextRound,
  submitAnswer,
  valueOf,
  withPlacements,
  type Answer,
  type Category,
  type CategoryMeta,
  type Choice,
  type Contender,
  type Difficulty,
  type GameState,
  record as roundRecord,
} from './engine';
import {
  answer as answerDaily,
  finished as dailyFinished,
  pairsIn,
  record as dailyRecord,
  restoreDaily,
  result as dailyResult,
  rightAt,
  scoreOf,
  shareGrid,
  snapshot as dailySnapshot,
  truthAt,
  type DailyState,
} from './daily';
import { choicesOn, withFame, writeAnswers, type Deal } from './deal';
import { Leaderboard, type FinishedRun } from './Leaderboard';
import { sendRunStart, useDeck, type Deck } from './online';
import './higher-lower.css';

const meta = getGame('higher-lower')!;

/** Runs dealt for each start, of which the one with the fewest players seen lately is played. */
const SEEDS = 5;
/** The players of the last few runs in this browser, latest first. */
const RECENT = 'higher-lower:recent';
const RECENT_KEPT = 40;

/**
 * The levels, each described by who it asks about and how fast it closes in —
 * in the same words as How to play, not the schedule behind them (see the
 * pairing notes in `engine.ts`).
 */
const LEVELS: LevelOption<Difficulty>[] = [
  { id: 'easy', label: '🟢 Easy', hint: 'Players most fans know. Gets closer slowly.' },
  { id: 'medium', label: '🟡 Medium', hint: 'Famous players first, then regulars. Gets closer sooner.' },
  { id: 'hard', label: '🔴 Hard', hint: 'Famous players first, then some deep cuts. Gets close fast.' },
];

function displayValue(player: Contender, category: Category): string {
  if (category === 'age') return `${player.age} years old`;
  if (category === 'fncsWins') return plural(player.fncsWins, 'FNCS win');
  if (category === 'fncsFinals') return plural(player.fncsFinals ?? 0, 'FNCS final');
  if (category === 'placement') return `${ordinal(player.placement?.place ?? 0)} place`;
  if (category === 'twitch') return `${(player.twitch ?? 0).toLocaleString('en-US')} followers`;
  if (category === 'youtube') return `${(player.youtube ?? 0).toLocaleString('en-US')} subscribers`;
  if (category === 'yearEarnings') return `${money(valueOf(player, category))} in ${EARNINGS_YEAR}`;
  return playerMoney(player);
}

const BORN = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/**
 * The fact shown under the revealed value: something true about the player
 * that is not the answer to the round they just played. Not the wins on an
 * FNCS Finals round, where a player's titles are a floor under their finals.
 * On Age it is the birthday, which is what decides the round: two players on
 * the same whole years are still one older than the other.
 */
function secondaryFact(player: Contender, category: Category): string {
  if (category === 'age' && player.birthDate) return `born ${BORN.format(new Date(player.birthDate))}`;
  if (category === 'yearEarnings') return `${playerMoney(player)} in their career`;
  return category === 'fncsWins' || category === 'fncsFinals' || category === 'placement' || SOCIAL_CATEGORIES.includes(category)
    ? playerMoney(player)
    : plural(player.fncsWins, 'FNCS win');
}

/** How long a seasonal category is still here, for the corner of its card. */
function timeLeft(item: CategoryMeta, today: string): string | undefined {
  if (!item.until) return undefined;
  const left = daysBetween(today, item.until);
  return `⏳ ${left <= 0 ? 'Last day' : `${plural(left + 1, 'day')} left`}`;
}

/**
 * What a challenge link may name on `today`: Mixed, or a category the setup
 * offers on the whole scene — the same list Mixed draws from. Placement is a
 * question about an event field the link does not carry, the hidden ones need
 * data a link cannot promise is there, and a seasonal one is gone once its
 * season is over.
 */
const linkable = choicesOn;

/**
 * The run a friend's challenge link names: its seed, category (or Mixed) and
 * level.
 *
 * Each round's challenger — and in Mixed its category — is drawn from the seed
 * and the streak alone (`nextRound`), never from which button was pressed, so
 * the same link deals the same players in the same order for as long as the
 * friend keeps answering right. That takes the day it was dealt on too, for how
 * known everyone was and how past rounds had gone; a link from before 27 Dec
 * 2026 has none and is dealt as today's. Null for a link this page cannot deal.
 */
function readChallenge(
  challenge: Challenge | null,
  today: string,
): Deal | null {
  const category = linkable(today).find((id) => id === challenge?.o?.category);
  if (!challenge || !category) return null;
  const day = linkDay(challenge);
  return {
    seed: challenge.s,
    category,
    level: option(challenge, 'level', DIFFICULTIES, 'easy'),
    day: day ?? today,
    rated: day !== null && challenge.o?.rated === true,
  };
}

const linkDay = (challenge: Challenge | null): string | null => {
  const day = challenge?.o?.day;
  return isDayKey(day) ? day : null;
};

/** A finished run as its Share button sends it: category, level and streak, then the answers as squares. */
function shareLines(game: GameState): string[] {
  const title = game.mixed ? 'Mixed' : CATEGORIES.find((item) => item.id === game.category)!.title;
  const streak = `streak of ${game.score}${game.status === 'cleared' ? ', every pair cleared' : ''}`;
  // Up to twenty squares; past that the number says it and a wall of green does not.
  const row = game.history.map((pair) => (pair.correct ? '🟩' : '🟥')).join('');
  const short = game.history.length > 0 && game.history.length <= 20;
  return [`${title} · ${DIFFICULTY_META[game.difficulty].label} — ${streak}`, ...(short ? [row] : [])];
}

export default function HigherLowerGame() {
  const { roster, error: loadError } = useRoster();
  const { pools } = usePools();
  const { facts, error: factsError } = useFacts();
  const today = useToday();
  const deck = useDeck(today);
  // The day the link was dealt on, as it was when the page opened; today's again without one.
  const { challenge } = useChallenge();
  const [linked] = useState(() => linkDay(challenge));
  const linkedDeck = useDeck(linked ?? today);
  const failed = loadError ?? factsError;

  if (failed) {
    return (
      <div className="card banner banner--danger">
        <div>
          <div className="banner__title">Player data unavailable</div>
          <div className="small">{failed}</div>
        </div>
      </div>
    );
  }
  if (!roster || !facts || !deck || !linkedDeck) return <div className="card center muted">Loading players…</div>;
  return <Game roster={roster} pools={pools} facts={facts} deck={deck} linkedDeck={linkedDeck} />;
}

function Game({
  roster,
  pools,
  facts,
  deck,
  linkedDeck,
}: {
  roster: Roster;
  pools: Pools | null;
  facts: Facts;
  /** What a new run is dealt with. */
  deck: Deck;
  /** What the friend's run in the address was dealt with. */
  linkedDeck: Deck;
}) {
  const [event] = useEventMode();
  const pool = activePool(pools, event);
  const socials = useSocials();
  const [dailyOn, setDailyOn] = usePlayMode('higher-lower');
  /** The day, for the seasonal category: offered until its `until`, in the setup and in Mixed. */
  const today = useToday();
  // A challenge link opens straight onto the friend's run. Not in event mode,
  // whose runs are over a field the link does not carry, and not while the
  // daily is on, which is the shared round.
  const { challenge, clear } = useChallenge();
  const challenged = useMemo(
    () => (dailyOn || event ? null : readChallenge(challenge, today)),
    [dailyOn, event, challenge, today],
  );
  // The friend's category and level become this page's setup (the level once
  // mounted, further down), so Play again carries on in them and the run
  // counts toward the best score it belongs to.
  const [picked, setCategory] = useState<Choice>(() => challenged?.category ?? 'earnings');
  // Placement is a question about the event's results. With no mode, or a mode
  // whose results are not in yet, it falls back to the default rather than
  // leaving the setup on a card that is not there.
  const hasResults = Object.keys(pool?.placements ?? {}).length > 0;
  // A follower category whose platform the server has nothing fresh for is not offered either.
  const offline = (id: Category) => (id === 'twitch' || id === 'youtube') && !socials?.has(id);
  // Hidden, or a seasonal one past its season.
  const closed = (id: Category) => !isOffered(CATEGORIES.find((item) => item.id === id)!, today);
  const category: Choice =
    picked === 'mixed'
      ? 'mixed'
      : (picked === 'placement' && !hasResults) || offline(picked) || closed(picked)
        ? 'earnings'
        : picked;
  const [difficulty, setDifficulty] = useLocalState<Difficulty>('higher-lower:level', 'easy');
  /*
   * A friend's run is dealt from the initial state. Over the whole roster
   * as it is, without the follower counts and FNCS finals the page attaches
   * later: no category a link may name reads them, and the ranking is the
   * same either way, so the seed gives the sender's players.
   */
  const [game, setGame] = useState<GameState | null>(() =>
    challenged
      ? createGame(
          withFame(roster.players, facts, challenged.day),
          challenged.category,
          challenged.level,
          challenged.seed,
          false,
          mixedCategories(challenged.day),
          challenged.rated ? linkedDeck.rates : null,
        )
      : null,
  );
  /** What the run on the board was dealt from: what its share link names, and with a token what the leaderboard takes. */
  const [dealt, setDealt] = useState<{ deal: Deal; token: Promise<string | null> | null } | null>(() =>
    challenged ? { deal: { ...challenged, rated: challenged.rated && linkedDeck.rates !== null }, token: null } : null,
  );
  // Once: StrictMode runs a mount effect twice on the dev server.
  const adopted = useRef(false);
  useEffect(() => {
    if (!challenged || adopted.current) return;
    adopted.current = true;
    setDifficulty(challenged.level);
    // Dealt from the initial state, it is a round started like any other.
    if (game) sendStart('higher-lower', false);
    // Once, on arriving with the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The daily: ten fixed pairs, every one played (`daily.ts`).
  const byId = useMemo(() => new Map(roster.players.map((player) => [player.id, player])), [roster]);
  const daily = useDailyRound('higher-lower', {
    on: dailyOn,
    ready: true,
    restore: (puzzle, saved) => restoreDaily(puzzle, byId, saved),
    snapshot: dailySnapshot,
    finished: dailyFinished,
    result: dailyResult,
  });
  useRoundRecorder('higher-lower', dailyOn && daily.endedHere, () => ({
    title: `Higher or Lower — daily ${daily.day}, ${scoreOf(daily.state!)}/${pairsIn(daily.state!)}`,
    data: EXPORT_DATE,
    setup: { daily: daily.day, category: daily.state!.category },
    ...dailyRecord(daily.state!),
  }));

  useRoundRecorder(
    'higher-lower',
    !dailyOn && game !== null && (game.status === 'gameover' || game.status === 'cleared'),
    () => ({
      title: `Higher or Lower — ${game!.mixed ? 'mixed' : game!.category}, ${game!.score} in a row`,
      data: EXPORT_DATE,
      setup: {
        event,
        level: game!.difficulty,
        category: game!.mixed ? 'mixed' : game!.category,
        ...(challenged ? { challenge: true } : {}),
      },
      ...roundRecord(game!),
    }),
  );
  const [error, setError] = useState<string | null>(null);

  // Keyed by the level alone now that it is the only setting. Scores from the
  // old region / fame / status scopes are left where they are: they were
  // earned under a different pairing and are not the same record.
  const scope = `higher-lower:${category}:${event ? `event:${event}` : 'roster'}:${difficulty}`;
  const { best, submit: submitBest } = useBestScore(scope);

  /**
   * The whole roster, or the event's field with its finishes attached. The
   * level narrows it round by round from the top earners down, so nothing is
   * cut from it up front.
   */
  const players = useMemo((): Contender[] => {
    const field = poolPlayers(roster, pools, event);
    const base = withFame(field.length > 0 ? field : roster.players, facts, deck.day);
    const counted = base.map((p) => ({
      ...p,
      fncsFinals: facts.of(p.id).fncsApps,
      ...(socials ? { twitch: socials.of('twitch', p) ?? undefined, youtube: socials.of('youtube', p) ?? undefined } : {}),
    }));
    return withPlacements(counted, pool?.placements);
  }, [roster, pools, event, facts, deck.day, pool, socials]);

  const start = useCallback(() => {
    // A field takes its regions in turn; the whole scene has no such promise.
    const spread = Boolean(pools?.get(event));
    const created = freshest(
      Array.from({ length: SEEDS }, newId),
      (seed) => createGame(players, category, difficulty, seed, spread, mixedCategories(deck.day), deck.rates),
      readLocal<string[]>(RECENT, []),
    );
    if (!created) {
      setError('Not enough players in this field have that value on record.');
      return;
    }
    setError(null);
    // A run of their own: the friend's link stops applying.
    clear();
    sendStart('higher-lower', false);
    const deal: Deal = { seed: created.seed, category, level: difficulty, day: deck.day, rated: deck.rates !== null };
    // A field's run is not the whole scene's, which is what the boards compare.
    setDealt({ deal, token: event || !choicesOn(deck.day).includes(category) ? null : sendRunStart(deal) });
    setGame(created);
  }, [players, category, difficulty, pools, event, deck, clear]);

  // Reveal the answer for a beat, then slide to the next pair.
  useEffect(() => {
    if (game?.status !== 'revealed') return;
    const timer = window.setTimeout(() => setGame((prev) => (prev ? nextRound(prev) : prev)), 1100);
    return () => window.clearTimeout(timer);
  }, [game?.status, game?.challenger.id]);

  useEffect(() => {
    if (!game || (game.status !== 'gameover' && game.status !== 'cleared')) return;
    submitBest(game.score);
    const recent = readLocal<string[]>(RECENT, []).filter((id) => !game.shown.has(id));
    writeLocal(RECENT, [...[...game.shown].reverse(), ...recent].slice(0, RECENT_KEPT));
  }, [game, submitBest]);

  const run = useMemo((): FinishedRun | null => {
    if (!game || !dealt?.token || (game.status !== 'gameover' && game.status !== 'cleared')) return null;
    return { deal: dealt.deal, token: dealt.token, answers: writeAnswers(game.history.map((pair) => pair.answer)) };
  }, [game, dealt]);

  const answer = (choiceMade: Answer) =>
    setGame((prev) => (prev ? submitAnswer(prev, choiceMade) : prev));

  const dailyShell = { on: dailyOn, number: daily.number, setOn: setDailyOn };
  if (dailyOn) {
    const played = daily.status === 'played' ? daily.answers : null;
    return (
      <GameShell game={meta} dataNote={<RosterNote />} daily={dailyShell}>
        {daily.state ? (
          <DailyBoard
            state={daily.state}
            onAnswer={(given) => daily.setState(answerDaily(daily.state!, given))}
            end={
              <DailyEnd
                game="higher-lower"
                number={daily.number}
                day={daily.day}
                result={dailyResult(daily.state)}
                grid={shareGrid(daily.state)}
              />
            }
          />
        ) : (
          <div className="stack">
            {/* A day played before its pairs were kept: the ten pairs, then the score. */}
            {played ? <Recap state={played} /> : null}
            <DailyPending status={daily.status} error={daily.error} game="higher-lower" played={daily.played} />
          </div>
        )}
      </GameShell>
    );
  }

  return (
    <GameShell
      game={meta}
      dataNote={<RosterNote />}
      daily={dailyShell}
      toolbar={
        game ? (
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              clear();
              setGame(null);
            }}
          >
            ⚙ Setup
          </button>
        ) : null
      }
    >
      {!game ? (
        <div className="stack">
          <LevelSetup
            pools={pools}
            event={event}
            levels={LEVELS}
            value={difficulty}
            onChange={setDifficulty}
            onStart={start}
            startLabel="Start endless run"
            extra={
              <section className="card stack">
                <div className="card__title">Category</div>
                <OptionGrid>
                  {CATEGORIES.filter((item) => isOffered(item, today) && (!item.eventOnly || pool) && !offline(item.id)).map((item) => {
                    const waiting = item.id === 'placement' && !hasResults;
                    return (
                      <OptionCard
                        key={item.id}
                        label={item.label}
                        hint={waiting ? 'Where each player finished. Opens once the results are in.' : item.hint}
                        badge={timeLeft(item, today)}
                        selected={category === item.id}
                        disabled={waiting}
                        onClick={() => setCategory(item.id)}
                      />
                    );
                  })}
                  <OptionCard
                    label={
                      <>
                        <span aria-hidden="true">🔀</span> Mixed
                      </>
                    }
                    hint="A different category every round. Each pair says what it asks."
                    selected={category === 'mixed'}
                    onClick={() => setCategory('mixed')}
                  />
                </OptionGrid>
              </section>
            }
          />
          {error ? (
            <Banner tone="danger" title="Cannot start">
              {error}
            </Banner>
          ) : null}
          <p className="tiny faint center">Endless mode · one mistake ends the run</p>
          {!event && linkable(today).includes(category) ? <Leaderboard category={category} level={difficulty} /> : null}
        </div>
      ) : (
        <Board
          game={game}
          best={best}
          eventLabel={pool?.label ?? null}
          challenge={challenged ? challenge : null}
          deal={dealt?.deal ?? null}
          run={run}
          linkable={!event && linkable(today).includes(game.mixed ? 'mixed' : game.category)}
          onAnswer={answer}
          onRestart={start}
          onGiveUp={() => setGame(giveUp(game))}
        />
      )}
    </GameShell>
  );
}

function Board({
  game,
  best,
  eventLabel,
  challenge,
  deal,
  run,
  linkable,
  onAnswer,
  onRestart,
  onGiveUp,
}: {
  game: GameState;
  best: number;
  /** The event in force, named in the Placement prompt. */
  eventLabel: string | null;
  /** The friend's challenge this run was opened from, if it was. */
  challenge: Challenge | null;
  deal: Deal | null;
  /** The run once it is over, when it counts for the leaderboard. */
  run: FinishedRun | null;
  /** Whether a link can deal this run again: not one over an event field, which the link does not carry. */
  linkable: boolean;
  onAnswer: (answer: Answer) => void;
  onRestart: () => void;
  onGiveUp: () => void;
}) {
  const categoryMeta = CATEGORIES.find((c) => c.id === game.category)!;
  const revealed = game.status !== 'playing';
  const finished = game.status === 'gameover' || game.status === 'cleared';
  const truth = correctAnswer(game);

  return (
    <div className="stack">
      {finished ? null : <ChallengeNote challenge={challenge} />}
      <div className="stats">
        <Stat label="Score" value={game.score} />
        <Stat label="Best" value={Math.max(best, game.score)} />
      </div>

      {/*
        Mixed asks a different category every round, so the round's question
        is said big, above the pair, before anyone answers it.
      */}
      {game.mixed ? (
        <div className="hl-mixed" aria-live="polite">
          <span className="chip">🔀 Mixed · {categoryMeta.title}</span>
          <h2 className="hl-mixed__question">{categoryMeta.question}</h2>
        </div>
      ) : (
        <div className="hl-prompt">
          <span className="chip chip--primary">{categoryMeta.title}</span>
        </div>
      )}

      <div className="hl-board">
        <PlayerPanel
          player={game.current}
          category={game.category}
          value={displayValue(game.current, game.category)}
        />
        <div className="hl-vs" aria-hidden="true">
          VS
        </div>
        <PlayerPanel
          player={game.challenger}
          category={game.category}
          value={revealed ? displayValue(game.challenger, game.category) : null}
          countUp={revealed ? countUpFor(game.challenger, game.category) : null}
          tone={
            revealed && game.lastAnswer ? (game.status === 'gameover' ? 'wrong' : 'right') : undefined
          }
        />
      </div>

      {finished ? (
        <div className="stack">
          {game.status === 'cleared' ? (
            <Banner tone="success" title="🎉 You ran out of players! You won!">
              {/* Not necessarily the whole pool: FNCS Wins stops once there is
                  no title-holder left to pair against, because a round where
                  neither player has won one is not a question. */}
              You scored {game.score} and exhausted every pair this category had left.
            </Banner>
          ) : (
            <Banner tone="danger" title={game.lastAnswer ? 'Run over' : 'Gave up'}>
              {game.challenger.name} was {displayValue(game.challenger, game.category)} — the answer was{' '}
              <strong>{answerLabel(game.category, truth)}</strong>. Final score: {game.score}.
            </Banner>
          )}
          <ChallengeNote challenge={challenge} done />
          {/* The link is the seed, category, level and day: the friend gets the same players in the same order. */}
          <ShareRound
            game={meta}
            lines={shareLines(game)}
            challenge={
              linkable && deal
                ? {
                    s: deal.seed,
                    // In Mixed the seed draws the categories too.
                    o: { category: deal.category, level: deal.level, day: deal.day, rated: deal.rated },
                    b: `a streak of ${game.score}`,
                  }
                : null
            }
          />
          <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onRestart}>
            Play again
          </button>
          {run ? <Leaderboard category={run.deal.category} level={run.deal.level} run={run} /> : null}
          {challenge ? <p className="tiny faint center">A friend’s run does not count for the leaderboard.</p> : null}
        </div>
      ) : (
        <div className="stack-sm">
          <div className="hl-answers">
            <button
              type="button"
              className="btn btn--lg hl-answer"
              disabled={revealed}
              onClick={() => onAnswer('higher')}
            >
              {game.category === 'age' ? '▲ Older' : '▲ Higher'}
            </button>
            {hasEqualButton(game.category) ? (
              <button
                type="button"
                className="btn btn--lg hl-answer"
                disabled={revealed}
                onClick={() => onAnswer('equal')}
              >
                = Equal
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn--lg hl-answer"
              disabled={revealed}
              onClick={() => onAnswer('lower')}
            >
              {game.category === 'age' ? '▼ Younger' : '▼ Lower'}
            </button>
          </div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <GiveUpButton onGiveUp={onGiveUp} />
          </div>
        </div>
      )}

      <p className="tiny faint center">{promptFor(game, eventLabel)}</p>
    </div>
  );
}

/**
 * The daily's board: the ten pairs one after another. A pair answered stays up
 * for a beat with its number showing, green or red, then the next comes; a
 * wrong answer does not end the day. The row of squares above is how it is
 * going, the one the Share button posts.
 */
function DailyBoard({
  state,
  onAnswer,
  end,
}: {
  state: DailyState;
  onAnswer: (answer: Answer) => void;
  /** The day's result and Share, shown once the ten are answered. */
  end: ReactNode;
}) {
  const total = pairsIn(state);
  const done = dailyFinished(state);
  /** The pair just answered, held on screen for a beat. */
  const [holding, setHolding] = useState<number | null>(null);
  useEffect(() => {
    if (holding === null) return;
    const timer = window.setTimeout(() => setHolding(null), 1100);
    return () => window.clearTimeout(timer);
  }, [holding]);

  const index = holding ?? Math.min(state.answers.length, total - 1);
  const revealed = holding !== null || done;
  const current = state.chain[index];
  const challenger = state.chain[index + 1];
  const categoryMeta = CATEGORIES.find((c) => c.id === state.category)!;
  const pair = { current, challenger, category: state.category };

  const choose = (given: Answer) => {
    if (revealed) return;
    setHolding(index);
    onAnswer(given);
  };

  return (
    <div className="stack">
      <div className="stats">
        <Stat label="Pair" value={`${index + 1}/${total}`} />
        <Stat label="Right" value={scoreOf(state)} />
      </div>

      <div className="hl-prompt">
        <span className="chip chip--primary">{categoryMeta.title}</span>
      </div>

      <div className="hl-progress" aria-label={`${state.answers.length} of ${total} answered`}>
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={`hl-progress__dot${i < state.answers.length ? (rightAt(state, i) ? ' hl-progress__dot--right' : ' hl-progress__dot--wrong') : ''}${i === index ? ' hl-progress__dot--current' : ''}`}
          />
        ))}
      </div>

      <div className="hl-board">
        <PlayerPanel player={current} category={state.category} value={displayValue(current, state.category)} />
        <div className="hl-vs" aria-hidden="true">
          VS
        </div>
        <PlayerPanel
          player={challenger}
          category={state.category}
          value={revealed ? displayValue(challenger, state.category) : null}
          countUp={revealed ? countUpFor(challenger, state.category) : null}
          tone={revealed ? (rightAt(state, index) ? 'right' : 'wrong') : undefined}
        />
      </div>

      {done ? (
        <div className="stack">
          <Recap state={state} />
          {end}
        </div>
      ) : (
        <div className="stack-sm">
          <div className="hl-answers">
            <button type="button" className="btn btn--lg hl-answer" disabled={revealed} onClick={() => choose('higher')}>
              {state.category === 'age' ? '▲ Older' : '▲ Higher'}
            </button>
            {hasEqualButton(state.category) ? (
              <button type="button" className="btn btn--lg hl-answer" disabled={revealed} onClick={() => choose('equal')}>
                = Equal
              </button>
            ) : null}
            <button type="button" className="btn btn--lg hl-answer" disabled={revealed} onClick={() => choose('lower')}>
              {state.category === 'age' ? '▼ Younger' : '▼ Lower'}
            </button>
          </div>
          {revealed && !rightAt(state, index) ? (
            <p className="small center" style={{ margin: 0 }}>
              It was <strong>{answerLabel(state.category, truthAt(state, index))}</strong> — on to the next pair.
            </p>
          ) : null}
        </div>
      )}

      {!done ? <p className="tiny faint center">{promptFor(pair, null)}</p> : null}
    </div>
  );
}

/**
 * The day's ten pairs with both numbers, and how each was answered: the end of
 * a daily, and the whole puzzle for a day played before its pairs were kept.
 */
function Recap({ state }: { state: DailyState }) {
  return (
    <section className="card stack-sm">
      <div className="card__title">The ten pairs</div>
      <ol className="hl-recap list-reset">
        {state.chain.slice(1).map((hidden, i) => {
          const shown = state.chain[i];
          const given = state.answers[i];
          const mark = given === undefined ? '' : rightAt(state, i) ? '🟩' : '🟥';
          return (
            <li key={hidden.id} className="hl-recap__row small">
              <span className="hl-recap__mark" aria-hidden="true">
                {mark || `${i + 1}.`}
              </span>
              <span>
                <strong>{hidden.name}</strong> {displayValue(hidden, state.category)}{' '}
                <span className="faint">
                  — {truthAt(state, i) === 'equal' ? 'level with' : `${answerLabel(state.category, truthAt(state, i))} than`}{' '}
                  {shown.name}, {displayValue(shown, state.category)}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * The question under the board, in each category's own words. Only FNCS Wins
 * is ever dealt a tie, so only its question mentions one.
 */
function promptFor(game: Pick<GameState, 'current' | 'challenger' | 'category'>, eventLabel: string | null): string {
  const hidden = game.challenger.name;
  const shown = game.current.name;
  switch (game.category) {
    case 'age':
      return `Is ${hidden} older or younger than ${shown}?`;
    case 'yearEarnings':
      return `Did ${hidden} win more or less prize money than ${shown} in ${EARNINGS_YEAR}?`;
    case 'earnings':
      return `Are ${hidden}’s career earnings higher or lower than ${shown}’s?`;
    case 'fncsWins':
      return `Does ${hidden} have more or fewer FNCS wins than ${shown} — or the same number? Two players with none are level too.`;
    case 'fncsFinals':
      return `Has ${hidden} reached more or fewer FNCS grand finals than ${shown}?`;
    case 'placement':
      return `Did ${hidden} place higher or lower than ${shown}${eventLabel ? ` at ${eventLabel}` : ''}?`;
    case 'twitch':
      return `Does ${hidden} have more or fewer Twitch followers than ${shown}?`;
    case 'youtube':
      return `Does ${hidden} have more or fewer YouTube subscribers than ${shown}?`;
  }
}

/**
 * The big numbers count up as they are revealed — money and followers, where
 * watching $1.2M climb past the number on the left is half the fun. Small
 * counts and ages just appear.
 */
function countUpFor(player: Contender, category: Category): { to: number; format: (n: number) => string } | null {
  if (category === 'earnings' && player.earningsKnown) return { to: player.earnings, format: money };
  if (category === 'yearEarnings') {
    return { to: valueOf(player, category), format: (n) => `${money(n)} in ${EARNINGS_YEAR}` };
  }
  if (category === 'twitch') return { to: player.twitch ?? 0, format: (n) => `${n.toLocaleString('en-US')} followers` };
  if (category === 'youtube') return { to: player.youtube ?? 0, format: (n) => `${n.toLocaleString('en-US')} subscribers` };
  return null;
}

function useCountUp(target: { to: number; format: (n: number) => string } | null, ms = 650): string | null {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!target) {
      setShown(null);
      return;
    }
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setShown(target.format(target.to));
      return;
    }
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      // Ease out, so it slows into the real number.
      setShown(target.format(Math.round(target.to * (1 - (1 - t) ** 3))));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.to, target === null]);
  return shown;
}

function PlayerPanel({
  player,
  category,
  value,
  countUp = null,
  tone,
}: {
  player: RosterPlayer;
  category: Category;
  value: string | null;
  countUp?: { to: number; format: (n: number) => string } | null;
  tone?: 'right' | 'wrong';
}) {
  const counting = useCountUp(countUp);
  value = value !== null && counting !== null ? counting : value;
  return (
    <div className={`hl-panel${tone ? ` hl-panel--${tone}` : ''}`}>
      <PlayerAvatar player={player} size={72} />
      <div className="hl-panel__name">{player.name}</div>
      <div className="hl-panel__meta">
        {player.country ? (
          <>
            <CountryBadge code={player.country} name={player.countryName ?? player.country} />{' '}
          </>
        ) : null}
        {player.countryName ?? 'Unknown'}
      </div>
      <div className={`hl-panel__value${value ? '' : ' hl-panel__value--hidden'}`}>{value ?? '???'}</div>
      {/* Only shown once the value is out — the two numbers correlate. */}
      <div className="tiny faint">{value ? secondaryFact(player, category) : ' '}</div>
    </div>
  );
}
