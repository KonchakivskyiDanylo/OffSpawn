import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { poolSetup, sendStart, useRoundRecorder } from '@/analytics/client';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { PoolSetup } from '@/components/PoolSetup';
import { SecretCard } from '@/components/SecretCard';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { DailyEnd, DailyPending } from '@/components/DailyEnd';
import { CountryBadge } from '@/components/CountryBadge';
import { Banner, Hearts, OptionCard, OptionGrid, Stat } from '@/components/ui';
import { clueGrid, clueResult, snapClues } from '@/daily/clue-round';
import { useDailyRound, usePlayMode } from '@/daily/useDailyRound';
import { restoreDaily } from './daily';
import type { MajorResult, Majors } from '@/data/liquipedia/majors';
import type { Pools } from '@/data/liquipedia/pools';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { useMajors } from '@/data/liquipedia/useMajors';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import { LIVES } from '@/games/shared/lives';
import { rotationKey } from '@/games/shared/rotation';
import { activePool, useEventMode } from '@/games/shared/mode';
import { dealSecret, poolPlayers, poolScope, resolvePool, usePoolChoice } from '@/games/shared/pool';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { moneyShort, ordinal, plural } from '@/lib/format';
import { readLocal, writeLocal } from '@/lib/storage';
import { getGame } from '@/games/registry';
import {
  canHint,
  canHintCountry,
  canPay,
  cluesLeft,
  createGame,
  giveUp,
  heartsLeft,
  hintsLeft,
  revealNext,
  showTeammates,
  submitGuess,
  takeCountryHint,
  teammatesAt,
  type GameState,
  type Mode,
  record as roundRecord,
} from './engine';
import './career-path.css';

const meta = getGame('career-path')!;

// Order first and the default since 27 Dec 2026 (the user: "Order is probably the better mode").
const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'order', label: 'Order', hint: 'Results from across the career, oldest first.' },
  { id: 'random', label: 'Random', hint: 'Results from any year, best results last.' },
];

export default function CareerPathGame() {
  const { roster, error: rosterError } = useRoster();
  const { majors, error: majorsError } = useMajors();
  const { pools } = usePools();

  return (
    <LiquipediaGate error={rosterError ?? majorsError} ready={Boolean(roster && majors)}>
      {roster && majors ? <Game roster={roster} majors={majors} pools={pools} /> : null}
    </LiquipediaGate>
  );
}

/**
 * The round a friend's challenge link names: the secret by page name, the
 * clue order, and the seed the clues were drawn with — the same three give the
 * same clues in the same order (`createGame`). Null for a link this game
 * cannot deal: a player no longer on the roster, or one with no major.
 */
function readChallenge(
  challenge: Challenge | null,
  byId: ReadonlyMap<string, RosterPlayer>,
  majors: Majors,
): { secret: RosterPlayer; mode: Mode; seed: string } | null {
  const secret = challenge ? byId.get(challenge.s) : undefined;
  if (!challenge || !secret || majors.resultsFor(secret.id).length === 0) return null;
  const seed = challenge.o?.seed;
  return {
    secret,
    mode: option(challenge, 'mode', ['order', 'random'] as const, 'order'),
    seed: typeof seed === 'string' && seed ? seed : secret.id,
  };
}

function Game({ roster, majors, pools }: { roster: Roster; majors: Majors; pools: Pools | null }) {
  const [choice, setChoice] = usePoolChoice();
  const [event] = useEventMode();
  const byId = useMemo(() => new Map(roster.players.map((player) => [player.id, player])), [roster]);
  const [dailyOn, setDailyOn] = usePlayMode('career-path');
  // A challenge link opens straight onto the friend's round; the daily, when
  // it is on, is the shared round and takes no links.
  const { challenge, clear } = useChallenge();
  const challenged = useMemo(
    () => (dailyOn ? null : readChallenge(challenge, byId, majors)),
    [dailyOn, challenge, byId, majors],
  );
  // The friend's clue order becomes this page's, so Next player carries on in it.
  const [mode, setMode] = useState<Mode>(() => challenged?.mode ?? 'order');
  const daily = useDailyRound('career-path', {
    on: dailyOn,
    ready: true,
    restore: (puzzle, saved) => restoreDaily(puzzle, majors, byId, saved),
    snapshot: snapClues,
    finished: (state) => state.status !== 'playing',
    result: clueResult,
  });
  /**
   * The seed the unlimited round's clues were drawn with, kept so its
   * challenge link can draw the same ones. A friend's round starts from the
   * initial state, with the link's seed.
   */
  const [seed, setSeed] = useState(() => challenged?.seed ?? '');
  const [practice, setPractice] = useState<GameState | null>(() =>
    challenged
      ? createGame(challenged.secret, majors.resultsFor(challenged.secret.id), challenged.mode, majors, challenged.seed)
      : null,
  );
  // A friend's round dealt from the initial state is a round started like any
  // other. Counted once: StrictMode runs a mount effect twice on the dev server.
  const counted = useRef(false);
  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    if (challenged && practice) sendStart('career-path', false);
    // Once, on arriving with the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  /** Choosing which result's teammates the hint shows. */
  const [picking, setPicking] = useState(false);
  const game = dailyOn ? daily.state : practice;
  const setGame = (next: GameState) => (dailyOn ? daily.setState(next) : setPractice(next));

  useRoundRecorder('career-path', dailyOn ? daily.endedHere : game !== null && game.status !== 'playing', () => ({
    title: `Career Path — ${game!.secret.name}`,
    data: majors.generated,
    setup: dailyOn
      ? { daily: daily.day, mode: game!.mode }
      : challenged
        ? { event, mode: game!.mode, challenge: true }
        : poolSetup(event, choice, game!.mode),
    ...roundRecord(game!),
  }));
  const shell = { game: meta, dataNote: <RosterNote />, daily: { on: dailyOn, number: daily.number, setOn: setDailyOn } };
  const [error, setError] = useState<string | null>(null);

  // An event field asks about anyone in it with a major; the whole roster only
  // about careers long enough to read (see `Majors.inField`).
  const field = activePool(pools, event);
  const eligible = field ? majors.inField : majors.eligible;

  /** Who the guess box takes: every usual answer, plus the field's own when one is in force. */
  const answerable = useMemo(() => {
    const usual = majors.eligible(roster.players);
    const known = new Set(usual.map((player) => player.id));
    const listed = field
      ? [...usual, ...majors.inField(poolPlayers(roster, pools, event)).filter((player) => !known.has(player.id))]
      : usual;
    // A friend's secret may come from a field this page is not in.
    const friend = challenged?.secret;
    return friend && !listed.some((player) => player.id === friend.id) ? [...listed, friend] : listed;
  }, [roster, majors, field, pools, event, challenged]);

  const players = useMemo(
    () => resolvePool(roster, pools, event, choice, eligible, 10),
    [roster, pools, event, choice, eligible],
  );

  const start = useCallback(() => {
    const key = rotationKey(meta.id, ...poolScope(event, choice));
    const drawn = dealSecret(players, readLocal<string[]>(key, []), pools, event, choice);
    if (!drawn) {
      setError(
        field
          ? 'Nobody in this field has a major on record.'
          : `No player in this pool has ${majors.minAppearances} majors on record.`,
      );
      return;
    }
    writeLocal(key, drawn.seen);
    setError(null);
    setPicking(false);
    // A round of their own: the friend's link stops applying.
    clear();
    sendStart('career-path', false);
    const next = String(Date.now());
    setSeed(next);
    setPractice(createGame(drawn.pick, majors.resultsFor(drawn.pick.id), mode, majors, next));
  }, [players, pools, event, choice, majors, mode, field, clear]);

  if (!game && dailyOn) {
    return (
      <GameShell {...shell}>
        <DailyPending status={daily.status} error={daily.error} game="career-path" played={daily.played} />
      </GameShell>
    );
  }

  if (!game) {
    return (
      <GameShell {...shell}>
        <div className="stack">
          <PoolSetup
            roster={roster}
            pools={pools}
            event={event}
            value={choice}
            onChange={setChoice}
            eligible={eligible}
            onStart={start}
            startLabel="Start"
            extra={
              <section className="card stack">
                <div className="card__title">Clue order</div>
                <OptionGrid>
                  {MODES.map((option) => (
                    <OptionCard
                      key={option.id}
                      label={option.label}
                      hint={option.hint}
                      selected={mode === option.id}
                      onClick={() => setMode(option.id)}
                    />
                  ))}
                </OptionGrid>
              </section>
            }
          />
          {error ? (
            <Banner tone="danger" title="Cannot start">
              {error}
            </Banner>
          ) : null}
          <p className="tiny faint center">
            {plural(majors.tournaments.length, 'major')} on record ·{' '}
            {field
              ? `${players.length} of the field's ${plural(field.players.length, 'player')} with at least one`
              : `${plural(answerable.length, 'player')} with at least ${majors.minAppearances} of them`}
          </p>
        </div>
      </GameShell>
    );
  }

  const finished = game.status !== 'playing';
  const visible = game.clues.slice(0, game.revealed);
  const guessedIds = new Set(game.guesses.map((p) => p.id));
  const hints = hintsLeft(game);
  const hintable = visible.some((_clue, index) => canHint(game, index, majors));
  const choosing = picking && !finished && hintable;
  /** The names a hint showed on clue `index`; a partner off the roster by their page name. */
  const teammatesOf = (index: number) =>
    game.hints.includes(index)
      ? (teammatesAt(game.clues[index].result, game.secret.id, majors) ?? [])
          .map((id) => byId.get(id)?.name ?? id.replace(/_/g, ' '))
          .join(' & ')
      : undefined;

  return (
    <GameShell
      {...shell}
      toolbar={
        dailyOn ? null : (
          <>
            <button type="button" className="icon-btn" onClick={start}>
              ↺ New player
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={() => {
                clear();
                setPractice(null);
              }}
            >
              ⚙ Setup
            </button>
          </>
        )
      }
    >
      <div className="stack">
        {finished ? null : <ChallengeNote challenge={challenged ? challenge : null} />}
        <div className="stats">
          <Stat label="Clues used" value={`${finished ? game.earned : game.revealed}/${game.clues.length}`} />
          <Stat label="Hearts" value={<Hearts left={heartsLeft(game)} total={LIVES} />} />
          {dailyOn ? null : <Stat label="Mode" value={game.mode === 'order' ? 'Order' : 'Random'} />}
        </div>

        <section className="card stack">
          <div className="card__title">
            {game.mode === 'order' ? 'Career path — oldest first' : 'Career path — best results last'}
          </div>
          {/*
            One list, start to finish. Ending the round fills in the rest of the
            clues *here*, continuing what you were already reading, rather than
            printing a second copy of the career in a card underneath the
            answer. Clues you never needed are dimmed.
          */}
          {/*
            Every clue's slot is on the board from the start, the ones still
            to come dashed with a ?, so you can see how much career is left.
            Numbered, so Order reads oldest first without arrows to wrap.
          */}
          <ol className="board-grid board-grid--four list-reset">
            {game.clues.map((clue, index) => (
              <li key={clue.result.tournament.name} className="board-step">
                {index < visible.length ? (
                  <ResultCard
                    number={index + 1}
                    result={clue.result}
                    isNew={index === visible.length - 1 && !finished && !choosing}
                    dim={finished && index >= game.earned}
                    teammates={teammatesOf(index)}
                    pick={
                      !choosing
                        ? undefined
                        : canHint(game, index, majors)
                          ? () => {
                              setGame(showTeammates(game, index, majors));
                              setPicking(false);
                            }
                          : null
                    }
                  />
                ) : (
                  <div className="board-card board-card--hidden">
                    <span className="board-card__num">{index + 1}</span>
                    <span className="board-card__q">?</span>
                  </div>
                )}
              </li>
            ))}
          </ol>
          <div className="board-progress" aria-hidden="true">
            {game.clues.map((clue, index) => (
              <span
                key={clue.result.tournament.name}
                className={index < (finished ? game.earned : game.revealed) ? 'is-on' : ''}
              />
            ))}
          </div>
          {finished && game.clues.length > game.earned ? (
            <p className="tiny faint" style={{ margin: 0 }}>
              You got there on {plural(game.earned, 'clue')} — the dimmed{' '}
              {plural(game.clues.length - game.earned, 'result')} below{' '}
              {game.clues.length - game.earned === 1 ? 'was' : 'were'} still to come.
            </p>
          ) : null}
          {/*
            The teammate hint: pick a duo, trio or squad result already showing
            and it names who the player finished it with. Solo results, and
            teams the data cannot name in full, cannot be picked.
          */}
          {game.countryHint ? (
            <p className="wy-country" aria-live="polite">
              🌍 Hint: the player represents{' '}
              {game.secret.country ? <CountryBadge code={game.secret.country} name={game.secret.countryName} /> : null}{' '}
              <strong>{game.secret.countryName ?? 'no country on record'}</strong>.
            </p>
          ) : null}
          {!canPay(game) || (hints === 0 && !canHintCountry(game)) ? null : choosing ? (
            <div className="cp-hint">
              <span className="small muted">Pick a highlighted result to see who they played it with.</span>
              <button type="button" className="btn btn--ghost" onClick={() => setPicking(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <div className="cp-hint">
              {hints > 0 ? (
                <button type="button" className="btn btn--ghost" onClick={() => setPicking(true)} disabled={!hintable}>
                  💡 A teammate (−1 ♥)
                </button>
              ) : null}
              {canHintCountry(game) ? (
                <button type="button" className="btn btn--ghost" onClick={() => setGame(takeCountryHint(game))}>
                  🌍 Their country (−1 ♥)
                </button>
              ) : null}
              {hints === 0 || hintable ? null : <span className="tiny faint">The teammate hint needs a duo, trio or squad result.</span>}
            </div>
          )}
        </section>

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={
                game.status === 'won'
                  ? `Got it in ${game.guesses.length}!`
                  : game.gaveUp
                    ? 'Round over'
                    : 'Out of hearts'
              }
            >
              The player was <strong>{game.secret.name}</strong>.
            </Banner>
            <SecretCard player={game.secret} />

            {dailyOn ? (
              <DailyEnd
                game="career-path"
                number={daily.number}
                day={daily.day}
                result={clueResult(game)}
                grid={clueGrid(game)}
              />
            ) : (
              <>
                <ChallengeNote challenge={challenged ? challenge : null} done />
                {/*
                  The link carries the secret, the clue order and the seed, so
                  the friend reads the same results in the same order. The
                  text says how many clues it took, never who it was.
                */}
                <ShareRound
                  game={meta}
                  lines={[
                    `${game.mode === 'order' ? 'Order' : 'Random'} · ${
                      game.status === 'won'
                        ? `got it on ${game.earned} of ${plural(game.clues.length, 'clue')}`
                        : game.gaveUp
                          ? `gave up after ${game.earned} of ${plural(game.clues.length, 'clue')}`
                          : `out of hearts after ${game.earned} of ${plural(game.clues.length, 'clue')}`
                    }`,
                    ...clueGrid(game),
                  ]}
                  challenge={{
                    s: game.secret.id,
                    o: { mode: game.mode, seed },
                    b: clueResult(game).score,
                  }}
                />
                <button type="button" className="btn btn--primary btn--lg btn--block" onClick={start}>
                  Next player
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="stack-sm">
            <PlayerSearch
              players={answerable}
              onPick={(player) => setGame(submitGuess(game, player))}
              exclude={guessedIds}
              autoFocus
            />
            {/*
              Side by side: taking a clue and quitting are the two ways out of a
              round you are stuck in, and they belong on the same line so you
              can weigh one against the other. Give up is the red one, on the
              right, where a destructive action is expected.
            */}
            <div className="action-pair">
              <button
                type="button"
                className="btn"
                onClick={() => setGame(revealNext(game))}
                disabled={cluesLeft(game) === 0}
              >
                {cluesLeft(game) > 0
                  ? `Skip to the next clue (${cluesLeft(game)} left)`
                  : 'All clues revealed'}
              </button>
              <GiveUpButton onGiveUp={() => setGame(giveUp(game))} variant="danger" />
            </div>
          </div>
        )}

        {game.guesses.length > 0 ? (
          <section className="card stack-sm">
            <div className="card__title">Your guesses</div>
            <div className="row">
              {game.guesses.map((player) => (
                <span
                  key={player.id}
                  className={`chip ${player.id === game.secret.id ? 'chip--success' : 'chip--danger'}`}
                >
                  {player.name}
                </span>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </GameShell>
  );
}

/** A finish as a medal: gold, silver, bronze, the top ten in green. */
function medalClass(placement: number): string {
  if (placement === 1) return 'medal medal--gold';
  if (placement === 2) return 'medal medal--silver';
  if (placement === 3) return 'medal medal--bronze';
  return placement <= 10 ? 'medal medal--top10' : 'medal';
}

function ResultCard({
  number,
  result,
  isNew,
  dim,
  teammates,
  pick,
}: {
  number: number;
  result: MajorResult;
  isNew?: boolean;
  /** A clue the round never needed, once it is over. */
  dim?: boolean;
  /** Who a hint showed the player finished this with. */
  teammates?: string;
  /** While a hint is being placed: what picking this card does, or null when it cannot be picked. */
  pick?: (() => void) | null;
}) {
  const { tournament, placement } = result;
  const className =
    `board-card${isNew ? ' board-card--new' : ''}${dim ? ' board-card--late' : ''}` +
    (pick ? ' board-card--pick' : pick === null ? ' board-card--nopick' : '');
  const body = (
    <>
      <span className="board-card__num">{number}</span>
      {isNew ? <span className="board-card__flag">new</span> : null}
      <span className={medalClass(placement)} aria-label={`Placed ${ordinal(placement)}`}>
        {ordinal(placement)}
      </span>
      <span className="board-card__title">{tournament.shortName}</span>
      <span className="board-card__meta">
        {tournament.mode ? `${tournament.mode} · ` : ''}
        {tournament.year}
        {tournament.prizePool ? ` · ${moneyShort(tournament.prizePool)}` : ''}
      </span>
      {teammates ? <span className="board-card__with">with {teammates}</span> : null}
    </>
  );
  return pick ? (
    <button type="button" className={className} onClick={pick} aria-label={`Show the teammates at ${tournament.shortName}`}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}
