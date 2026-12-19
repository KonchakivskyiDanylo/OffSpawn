import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { DailyEnd, DailyPending } from '@/components/DailyEnd';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { SecretCard } from '@/components/SecretCard';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Stat } from '@/components/ui';
import type { Facts } from '@/data/liquipedia/facts';
import type { Majors } from '@/data/liquipedia/majors';
import type { Orgs } from '@/data/liquipedia/orgs';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import type { Teammates } from '@/data/liquipedia/teammates';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useMajors } from '@/data/liquipedia/useMajors';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import { useTeammates } from '@/data/liquipedia/useTeammates';
import { useDailyRound, usePlayMode } from '@/daily/useDailyRound';
import { getGame } from '@/games/registry';
import { dealFresh, LEVEL_IDS, LEVEL_LABEL, levelPlayers, type Level } from '@/games/shared/levels';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { plural } from '@/lib/format';
import {
  ATTRIBUTES,
  bandOf,
  createGame,
  DEFAULT_EVENT_WEIGHTS,
  DEFAULT_HALF_LIFE,
  DEFAULT_WEIGHTS,
  eligible,
  giveUp,
  hintFor,
  rankAll,
  record as roundRecord,
  submitGuess,
  type EventWeights,
  type GameState,
  type Scored,
  type Weights,
} from './engine';
import { restoreDaily, result as dailyResult, shareGrid, snapshot as dailySnapshot } from './daily';
import { Knobs } from './Knobs';
import './contextinho.css';

const meta = getGame('contextinho')!;

const LEVELS: LevelOption<Level>[] = [
  { id: 'easy', label: LEVEL_LABEL.easy, hint: 'A name everyone knows.' },
  { id: 'medium', label: LEVEL_LABEL.medium, hint: 'A regular of the scene.' },
  { id: 'hard', label: LEVEL_LABEL.hard, hint: 'Anyone who has played with a teammate.' },
];

/**
 * The tuning panel the roadmap's V1 asks for. Dev builds only: on the live
 * site the game plays on `DEFAULT_WEIGHTS` and nobody sees the knobs.
 */
const SHOW_LAB = import.meta.env.DEV;

export default function ContextinhoGame() {
  const { roster, error: rosterError } = useRoster();
  const { teammates, error: matesError } = useTeammates();
  // Each of these feeds a few parts and may be missing — those parts then
  // score 0 — but the round waits until each has loaded or failed: one that
  // arrived mid-round would re-rank every guess already made.
  const { orgs, error: orgsError } = useOrgs();
  const { facts, error: factsError } = useFacts();
  const { majors, error: majorsError } = useMajors();
  const settled = Boolean((orgs || orgsError) && (facts || factsError) && (majors || majorsError));
  return (
    <LiquipediaGate error={rosterError ?? matesError} ready={Boolean(roster && teammates && settled)}>
      {roster && teammates && settled ? (
        <Game roster={roster} teammates={teammates} orgs={orgs} facts={facts} majors={majors} />
      ) : null}
    </LiquipediaGate>
  );
}

function Game({
  roster,
  teammates,
  orgs,
  facts,
  majors,
}: {
  roster: Roster;
  teammates: Teammates;
  orgs: Orgs | null;
  facts: Facts | null;
  majors: Majors | null;
}) {
  const { pools } = usePools();
  // The daily from 26 Oct 2026 (`DAILY_FROM`): one secret for everyone; unlimited before it.
  const [dailyOn, setDailyOn] = usePlayMode('contextinho');
  const byId = useMemo(() => new Map(roster.players.map((player) => [player.id, player])), [roster]);
  const { challenge, clear } = useChallenge();
  // A friend's link opens straight on their player, in unlimited only: the
  // daily is already the same player for everyone.
  const [opened] = useState(() => (dailyOn ? null : fromChallenge(challenge, byId, teammates)));
  /** The challenge this round is, until the player deals one of their own (`clear`). */
  const friend = opened && !dailyOn ? challenge : null;
  const [level, setLevel] = useState<Level>(opened?.level ?? 'easy');
  const [practice, setPractice] = useState<GameState | null>(opened?.game ?? null);
  const daily = useDailyRound('contextinho', {
    on: dailyOn,
    ready: true,
    restore: (puzzle, saved) => restoreDaily(puzzle, byId, saved),
    snapshot: dailySnapshot,
    finished: (state) => state.status !== 'playing',
    result: dailyResult,
  });
  const game = dailyOn ? daily.state : practice;
  const setGame = (next: GameState | null) => (dailyOn ? next && daily.setState(next) : setPractice(next));
  const [error, setError] = useState<string | null>(null);
  const [weights, setWeights] = useState<Weights>(DEFAULT_WEIGHTS);
  const [events, setEvents] = useState<EventWeights>(DEFAULT_EVENT_WEIGHTS);
  const [halfLife, setHalfLife] = useState(DEFAULT_HALF_LIFE);
  const [display, setDisplay] = useState<'rank' | 'score'>('rank');
  const [showParts, setShowParts] = useState(false);
  const [peek, setPeek] = useState(false);

  const ranking = useMemo(
    () => (game ? rankAll(game.secret, roster.players, weights, { teammates, orgs, facts, majors, events, halfLife }) : null),
    [game?.secret, roster, weights, events, halfLife, teammates, orgs, facts, majors],
  );

  const counted = useRef(false);
  useEffect(() => {
    // Once: StrictMode runs a mount effect twice in development.
    if (!opened || counted.current) return;
    counted.current = true;
    sendStart('contextinho', false);
  }, [opened]);

  useRoundRecorder('contextinho', dailyOn ? daily.endedHere : game !== null && game.status !== 'playing', () => ({
    title: `Contextinho — ${game!.secret.name}`,
    data: teammates.generated,
    setup: dailyOn ? { daily: daily.day } : { level, ...(friend ? { challenge: true } : {}) },
    ...roundRecord(game!),
  }));
  const shell = { game: meta, dataNote: <RosterNote />, daily: { on: dailyOn, number: daily.number, setOn: setDailyOn } };

  const start = useCallback(() => {
    clear();
    const pick = dealFresh(meta.id, [level], levelPlayers(roster, level, eligible(teammates)));
    if (!pick) {
      setError('Nobody at this level has a teammate on record.');
      return;
    }
    setError(null);
    sendStart('contextinho', false);
    setPractice(createGame(pick));
  }, [roster, teammates, level, clear]);

  if (dailyOn && (!game || !ranking)) {
    const played = daily.status === 'played' ? daily.answers : null;
    return (
      <GameShell {...shell}>
        <div className="stack">
          {/* A day played before its round was kept: who the secret was, then the score. */}
          {played ? <SecretCard player={played.secret} /> : null}
          <DailyPending status={daily.status} error={daily.error} game="contextinho" played={daily.played} />
        </div>
      </GameShell>
    );
  }

  if (!game || !ranking) {
    return (
      <GameShell {...shell}>
        <div className="stack">
          <LevelSetup pools={pools} event={null} levels={LEVELS} value={level} onChange={setLevel} onStart={start} />
          {error ? (
            <Banner tone="danger" title="Cannot start">
              {error}
            </Banner>
          ) : null}
        </div>
      </GameShell>
    );
  }

  const finished = game.status !== 'playing';
  const everyone = ranking.size;
  const scoredGuesses = game.guesses.map((g) => ({ ...ranking.get(g.player.id)!, hint: g.hint }));
  const latest = scoredGuesses[scoredGuesses.length - 1];
  const sorted = [...scoredGuesses].sort((a, b) => a.rank - b.rank);
  const best = sorted[0]?.rank ?? null;
  const hint = finished ? null : hintFor(game, ranking, everyone);
  const closest = [...ranking.values()].sort((a, b) => a.rank - b.rank).slice(1, 11);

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
      <div className="stack cx-play">
        <ChallengeNote challenge={finished ? null : friend} />
        <div className="stats">
          <Stat label="Guesses" value={game.guesses.length} />
          <Stat label="Best" value={best === null ? '—' : `#${best}`} />
          <Stat label="Hints" value={game.hints} />
        </div>

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={game.status === 'won' ? `Found in ${plural(game.guesses.length, 'guess', 'guesses')}!` : 'Round over'}
            >
              The secret player was <strong>{game.secret.name}</strong>.
            </Banner>
            <SecretCard player={game.secret} />
          </div>
        ) : (
          <div className="stack-sm">
            <PlayerSearch
              players={roster.players}
              onPick={(player) => setGame(submitGuess(game, player))}
              exclude={new Set(game.guesses.map((g) => g.player.id))}
              placeholder="Guess any player…"
              autoFocus
            />
            <div className="action-pair">
              <button
                type="button"
                className="btn"
                disabled={!hint}
                onClick={() => hint && setGame(submitGuess(game, hint, true))}
              >
                {hint ? '💡 Hint' : best !== null && best <= 2 ? 'So close — no hint left' : '💡 Hint'}
              </button>
              <GiveUpButton onGiveUp={() => setGame(giveUp(game))} variant="danger" />
            </div>
          </div>
        )}

        {latest && !finished ? (
          <div className="stack-sm">
            <div className="field-label">Last guess</div>
            <GuessRow entry={latest} everyone={everyone} display={display} showParts={showParts} isLatest />
          </div>
        ) : null}

        {sorted.length ? (
          <section className="card stack-sm">
            <div className="card__title">Your guesses, closest first</div>
            <ol className="cx-list list-reset">
              {sorted.map((entry) => (
                <li key={entry.player.id}>
                  <GuessRow entry={entry} everyone={everyone} display={display} showParts={showParts} />
                </li>
              ))}
            </ol>
          </section>
        ) : (
          <p className="small muted center" style={{ margin: 0 }}>
            Guess anyone to start — the rank says how close they are, out of {everyone.toLocaleString('en-US')}.
          </p>
        )}

        {finished || peek ? (
          <section className="card stack-sm">
            <div className="card__title">The ten closest to {finished ? game.secret.name : 'the secret'}</div>
            <ol className="cx-list list-reset">
              {closest.map((entry) => (
                <li key={entry.player.id}>
                  <GuessRow entry={{ ...entry, hint: false }} everyone={everyone} display={display} showParts={showParts} />
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {finished && dailyOn ? (
          <DailyEnd
            game="contextinho"
            number={daily.number}
            day={daily.day}
            result={dailyResult(game)}
            grid={shareGrid(game, ranking)}
          />
        ) : finished ? (
          <div className="stack">
            <ChallengeNote challenge={friend} done />
            <ShareRound
              game={meta}
              lines={[`${LEVEL_LABEL[level]} · ${headline(game)}`, ...shareGrid(game, ranking)]}
              challenge={{ s: game.secret.id, o: { level }, b: dailyResult(game).score }}
            />
            <button type="button" className="btn btn--primary btn--lg btn--block" onClick={start}>
              Next player
            </button>
          </div>
        ) : null}

        {SHOW_LAB ? (
          <Lab
            weights={weights}
            onWeights={setWeights}
            events={events}
            onEvents={setEvents}
            halfLife={halfLife}
            onHalfLife={setHalfLife}
            display={display}
            onDisplay={setDisplay}
            showParts={showParts}
            onShowParts={setShowParts}
            peek={peek}
            onPeek={setPeek}
          />
        ) : null}
      </div>
    </GameShell>
  );
}

/**
 * The round a friend's challenge link names: their secret, looked up by page
 * name rather than dealt, so this browser's own rotation does not move, at
 * their level. Null when the link names nobody with a teammate on record.
 */
function fromChallenge(
  challenge: Challenge | null,
  byId: ReadonlyMap<string, RosterPlayer>,
  teammates: Teammates,
): { level: Level; game: GameState } | null {
  const secret = challenge ? byId.get(challenge.s) : undefined;
  if (!secret || eligible(teammates)([secret]).length === 0) return null;
  return { level: option(challenge, 'level', LEVEL_IDS, 'easy'), game: createGame(secret) };
}

/** Share's headline: how many guesses it took, never who it was. */
function headline(game: GameState): string {
  const guesses = plural(game.guesses.length, 'guess', 'guesses');
  const hints = game.hints ? ` (${game.hints} 💡)` : '';
  return game.status === 'won' ? `found in ${guesses}${hints}` : `gave up after ${guesses}${hints}`;
}

function GuessRow({
  entry,
  everyone,
  display,
  showParts,
  isLatest,
}: {
  entry: Scored & { hint: boolean };
  everyone: number;
  display: 'rank' | 'score';
  showParts: boolean;
  isLatest?: boolean;
}) {
  const secret = entry.rank === 1;
  // How full the bar is: rank on a log scale, so #10 and #100 look different
  // and #3,000 and #5,000 do not.
  const fill = secret ? 1 : Math.max(0.03, 1 - Math.log(entry.rank) / Math.log(everyone));
  const tone = secret ? 'win' : bandOf(entry.rank);
  return (
    <div
      className={`cx-row cx-row--${tone}${isLatest ? ' cx-row--latest' : ''}`}
      style={{ '--cx-fill': `${(fill * 100).toFixed(1)}%` } as React.CSSProperties}
    >
      <div className="cx-row__main">
        <span className="cx-row__name">
          {entry.player.name}
          {entry.hint ? <span className="cx-row__tag">hint</span> : null}
        </span>
        <span className="cx-row__value">
          {secret ? '🎯' : display === 'rank' ? `#${entry.rank.toLocaleString('en-US')}` : entry.score}
        </span>
      </div>
      {showParts && !secret ? <Parts entry={entry} /> : null}
    </div>
  );
}

function Parts({ entry }: { entry: Scored }) {
  return (
    <div className="cx-parts">
      {ATTRIBUTES.map((attribute) => (
        <span key={attribute.id} className="cx-part" title={attribute.hint}>
          {attribute.label} <strong>{Math.round(entry.parts[attribute.id] * 100)}</strong>
        </span>
      ))}
    </div>
  );
}

function Lab({
  weights,
  onWeights,
  events,
  onEvents,
  halfLife,
  onHalfLife,
  display,
  onDisplay,
  showParts,
  onShowParts,
  peek,
  onPeek,
}: {
  weights: Weights;
  onWeights: (next: Weights) => void;
  events: EventWeights;
  onEvents: (next: EventWeights) => void;
  halfLife: number;
  onHalfLife: (next: number) => void;
  display: 'rank' | 'score';
  onDisplay: (next: 'rank' | 'score') => void;
  showParts: boolean;
  onShowParts: (next: boolean) => void;
  peek: boolean;
  onPeek: (next: boolean) => void;
}) {
  return (
    <details className="card cx-lab">
      <summary className="card__title" style={{ marginBottom: 0, cursor: 'pointer' }}>
        🧪 Similarity lab (dev only)
      </summary>
      <div className="stack" style={{ marginTop: 12 }}>
        <p className="tiny faint" style={{ margin: 0 }}>
          Any player’s whole ranking, with every score taken apart: <a href="/analytics/contextinho">/analytics/contextinho</a>.
        </p>
        <Knobs
          weights={weights}
          onWeights={onWeights}
          events={events}
          onEvents={onEvents}
          halfLife={halfLife}
          onHalfLife={onHalfLife}
        />
        <div className="row">
          <div className="difficulty-switch">
            <button type="button" className="difficulty-switch__btn" aria-pressed={display === 'rank'} onClick={() => onDisplay('rank')}>
              Rank #
            </button>
            <button type="button" className="difficulty-switch__btn" aria-pressed={display === 'score'} onClick={() => onDisplay('score')}>
              Score 0–100
            </button>
          </div>
          <label className="small row" style={{ gap: 6 }}>
            <input type="checkbox" checked={showParts} onChange={(event) => onShowParts(event.target.checked)} /> Parts on every row
          </label>
          <label className="small row" style={{ gap: 6 }}>
            <input type="checkbox" checked={peek} onChange={(event) => onPeek(event.target.checked)} /> Peek at the ten closest
          </label>
        </div>
      </div>
    </details>
  );
}
