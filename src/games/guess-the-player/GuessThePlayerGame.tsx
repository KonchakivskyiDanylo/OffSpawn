import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EXPORT_DATE } from '@/data/liquipedia/roster';
import { poolSetup, sendStart, useRoundRecorder } from '@/analytics/client';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { CountryBadge } from '@/components/CountryBadge';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { PlayerSearch } from '@/components/PlayerSearch';
import { PoolSetup } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Hearts, OptionCard, OptionGrid, Stat } from '@/components/ui';
import type { Facts } from '@/data/liquipedia/facts';
import type { Majors } from '@/data/liquipedia/majors';
import type { Pools } from '@/data/liquipedia/pools';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useMajors } from '@/data/liquipedia/useMajors';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import type { Socials } from '@/data/socials';
import { useSocials } from '@/data/useSocials';
import { linked, teammateGraph } from '@/games/link-up/engine';
import { rotationKey } from '@/games/shared/rotation';
import { activePool, useEventMode } from '@/games/shared/mode';
import { dealSecret, poolPlayers, poolScope, resolvePool, usePoolChoice } from '@/games/shared/pool';
import { option, useChallenge } from '@/lib/challenge';
import { playerMoney, plural } from '@/lib/format';
import { readLocal, writeLocal } from '@/lib/storage';
import { getGame } from '@/games/registry';
import {
  answerable,
  answerableInField,
  gameFor,
  giveUp,
  livesLeft,
  MAX_GUESSES,
  submitGuess,
  type AttributeResult,
  type Extras,
  type FeedbackMode,
  type GameState,
  record as roundRecord,
} from './engine';
import './guess-the-player.css';

const meta = getGame('guess-the-player')!;

const COLUMNS: { key: string; label: string }[] = [
  { key: 'player', label: 'Guess' },
  { key: 'region', label: 'Region' },
  { key: 'country', label: 'Country' },
  { key: 'status', label: 'Status' },
  { key: 'age', label: 'Age' },
  { key: 'earnings', label: 'Earnings' },
  { key: 'fncsWins', label: 'FNCS wins' },
  { key: 'fncsFinals', label: 'FNCS finals' },
  { key: 'together', label: 'Major together' },
  { key: 'twitch', label: 'Twitch' },
];

const MODES: { id: FeedbackMode; label: string; hint: string }[] = [
  {
    id: 'exact',
    label: 'Exact',
    hint: 'Age and the FNCS counts are right or wrong, nothing in between. Earnings still use direction.',
  },
  {
    id: 'direction',
    label: 'Direction',
    hint: 'Arrows on every number show whether the secret player is higher or lower.',
  },
];

/** The optional columns, for whichever of their files have arrived. */
/**
 * The round as a share line and a grid: one square a guess, the right one
 * green. Never the player's name — the friend is about to guess them.
 */
function shareLines(game: GameState): string[] {
  const guesses = plural(game.rows.length, 'guess', 'guesses');
  return [
    game.status === 'won'
      ? `Found the player in ${guesses}`
      : livesLeft(game) === 0
        ? `Missed the player in ${guesses}`
        : `Gave up after ${guesses}`,
    // No row for a round given up before the first guess.
    ...(game.rows.length ? [game.rows.map((row) => (row.correct ? '🟩' : '🟥')).join('')] : []),
  ];
}

function extrasFrom(roster: Roster | null, facts: Facts | null, majors: Majors | null, socials: Socials | null): Extras {
  const teams = roster && majors ? teammateGraph(majors, roster) : null;
  return {
    fncsFinals: facts ? (id) => facts.of(id).fncsApps : undefined,
    together: teams ? (a, b) => linked(teams, a, b) : undefined,
    twitch: socials?.has('twitch') ? (id) => socials.of('twitch', id) : undefined,
  };
}

export default function GuessThePlayerGame() {
  const { roster, error } = useRoster();
  const { pools } = usePools();
  /*
   * Not gated on, unlike the roster. Both files are generated and a missing one
   * is a supported state: the round then plays without that column rather than
   * not at all. Start waits for each to either arrive or fail.
   */
  const { facts, error: factsError } = useFacts();
  const { majors, error: majorsError } = useMajors();
  const socials = useSocials();
  const settled = Boolean((facts || factsError) && (majors || majorsError) && socials);
  const extras = useMemo(() => extrasFrom(roster, facts, majors, socials), [roster, facts, majors, socials]);

  return (
    <LiquipediaGate error={error} ready={Boolean(roster)}>
      {roster ? (
        <Game
          roster={roster}
          pools={pools}
          extras={extras}
          settled={settled}
        />
      ) : null}
    </LiquipediaGate>
  );
}

function Game({
  roster,
  pools,
  extras,
  settled,
}: {
  roster: Roster;
  pools: Pools | null;
  extras: Extras;
  /** Whether the optional files have finished loading, one way or the other. */
  settled: boolean;
}) {
  const [choice, setChoice] = usePoolChoice();
  const [event] = useEventMode();
  const [mode, setMode] = useState<FeedbackMode>('direction');
  const [game, setGame] = useState<GameState | null>(null);
  const { challenge, clear } = useChallenge();
  /** The round on screen came from a friend's link. */
  const [challenged, setChallenged] = useState(false);
  /** A link is waiting on the optional files before it can deal; the setup stays out of the way. */
  const [opening, setOpening] = useState(() => challenge !== null);
  const tried = useRef(false);

  useRoundRecorder('guess-the-player', game !== null && game.status !== 'playing', () => ({
    title: `Guess the Player — ${game!.secret.name}`,
    data: EXPORT_DATE,
    // A friend's round was not drawn from this player's pool: only the mode applies.
    setup: challenged ? { mode: game!.mode, challenge: true } : poolSetup(event, choice, game!.mode),
    ...roundRecord(game!),
  }));
  const [error, setError] = useState<string | null>(null);

  // A field deals everyone in it, a missing birthday included — see `answerableInField`.
  const eligible = activePool(pools, event) ? answerableInField : answerable;
  const players = useMemo(
    () => resolvePool(roster, pools, event, choice, eligible, 20),
    [roster, pools, event, choice, eligible],
  );
  /*
   * Who the guess box takes: anyone, the way Tic Tac Toe does. It used to be
   * `players`, the pool the secret is drawn from, so on Hard you could not
   * guess Bugha to read his row — and a name missing from the list told you it
   * was not the answer. In an event mode it is the field, as everywhere else.
   */
  const guessable = useMemo(() => {
    const field = poolPlayers(roster, pools, event);
    return field.length > 0 ? field : roster.players;
  }, [roster, pools, event]);

  const start = useCallback(() => {
    // A round of the player's own: the friend's link no longer applies.
    clear();
    setChallenged(false);
    // A no-repeat cycle per pool, so the same secret does not come round twice
    // in an evening. See `games/shared/rotation.ts`.
    const key = rotationKey(meta.id, ...poolScope(event, choice));
    const drawn = dealSecret(players, readLocal<string[]>(key, []), pools, event, choice);
    if (!drawn) {
      setError('No player in this pool has a published birthday and earnings figure.');
      return;
    }
    writeLocal(key, drawn.seen);
    setError(null);
    sendStart('guess-the-player', false);
    setGame(gameFor(drawn.pick, mode, extras));
  }, [players, pools, event, choice, mode, extras, clear]);

  /*
   * A friend's link names the secret player by page name and the feedback
   * style: that round is dealt directly, outside the rotation (which is this
   * player's own and is left alone). It waits for the optional files, as Start
   * does, so the friend gets the same columns.
   */
  useEffect(() => {
    if (!challenge || tried.current || !settled) return;
    tried.current = true;
    setOpening(false);
    const secret = roster.players.find((player) => player.id === challenge.s);
    if (!secret) return;
    const linkMode = option(challenge, 'mode', ['exact', 'direction'] as const, 'direction');
    sendStart('guess-the-player', false);
    setMode(linkMode);
    setChallenged(true);
    setGame(gameFor(secret, linkMode, extras));
  }, [challenge, settled, roster, extras]);

  if (!game && opening) {
    return (
      <GameShell game={meta} dataNote={<RosterNote />}>
        <p className="center muted">Loading your friend’s player…</p>
      </GameShell>
    );
  }

  if (!game) {
    return (
      <GameShell game={meta} dataNote={<RosterNote />}>
        <div className="stack">
          <PoolSetup
            roster={roster}
            pools={pools}
            event={event}
            value={choice}
            onChange={setChoice}
            eligible={eligible}
            onStart={start}
            startLabel={settled ? 'Start' : 'Loading…'}
            canStart={settled}
            extra={
              <section className="card stack">
                <div className="card__title">Feedback style</div>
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
        </div>
      </GameShell>
    );
  }

  const finished = game.status !== 'playing';
  const guessedIds = new Set(game.rows.map((row) => row.player.id));
  const columns = COLUMNS.filter(
    (column) =>
      (column.key !== 'fncsFinals' || game.extras.fncsFinals) &&
      (column.key !== 'together' || game.extras.together) &&
      (column.key !== 'twitch' || game.extras.twitch),
  );
  // Guess, then one column per attribute this round compares.
  const attributes = columns.length - 1;

  return (
    <GameShell
      game={meta}
      dataNote={<RosterNote />}
      toolbar={
        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            clear();
            setChallenged(false);
            setGame(null);
          }}
        >
          ↺ New player
        </button>
      }
    >
      <div className="stack">
        {challenged ? <ChallengeNote challenge={challenge} done={finished} /> : null}
        <div className="stats">
          <Stat label="Lives" value={<Hearts left={livesLeft(game)} total={MAX_GUESSES} />} />
          <Stat label="Mode" value={game.mode === 'exact' ? 'Exact' : 'Direction'} />
        </div>

        {!finished ? (
          <div className="stack-sm">
            <PlayerSearch
              players={guessable}
              onPick={(player) => setGame(submitGuess(game, player))}
              exclude={guessedIds}
              autoFocus
            />
            <div className="row" style={{ justifyContent: 'center' }}>
              <GiveUpButton onGiveUp={() => setGame(giveUp(game))} />
            </div>
          </div>
        ) : null}

        {/* The secret player's own row stands in until the first guess, so the columns explain themselves. */}
        {game.rows.length > 0 || !finished ? (
          <div className="scroll-x">
            <div
              className="gp-table"
              style={{
                gridTemplateColumns: `minmax(120px, 1.3fr) repeat(${attributes}, minmax(66px, 1fr))`,
                minWidth: 125 + attributes * 71,
              }}
            >
              {columns.map((column) => (
                <div key={column.key} className="gp-th">
                  {column.label}
                </div>
              ))}
              {game.rows.length === 0 ? <SecretRow attributes={attributes} /> : null}
              {game.rows.map((row) => (
                <Row key={row.player.id} player={row.player} attributes={row.attributes} />
              ))}
            </div>
          </div>
        ) : null}
        {game.rows.length === 0 && !finished ? (
          <p className="center muted small">Start with anyone you know. Every guess is compared with the secret player.</p>
        ) : null}

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={game.status === 'won' ? `Found in ${game.rows.length}!` : 'Out of guesses'}
            >
              The player was <strong>{game.secret.name}</strong>.
            </Banner>
            <div className="card row" style={{ gap: 14 }}>
              <PlayerAvatar player={game.secret} size={54} />
              <div>
                <div className="bold">{game.secret.name}</div>
                <div className="small muted">
                  <CountryBadge code={game.secret.country} name={game.secret.countryName} />{' '}
                  {game.secret.countryName} · {game.secret.region} ·{' '}
                  {game.secret.age === null ? 'age unknown' : `${game.secret.age} yrs`} ·{' '}
                  {playerMoney(game.secret)} · {game.secret.fncsWins} FNCS
                </div>
              </div>
            </div>
            <ShareRound
              game={meta}
              lines={shareLines(game)}
              challenge={{
                s: game.secret.id,
                o: { mode: game.mode },
                b: game.status === 'won' ? `it in ${plural(game.rows.length, 'guess', 'guesses')}` : 'a miss',
              }}
            />
            <button type="button" className="btn btn--primary btn--lg btn--block" onClick={start}>
              Next player
            </button>
          </div>
        ) : null}

        <section className="card stack-sm">
          <div className="card__title">Reading the feedback</div>
          <div className="row small">
            <span className="gp-swatch gp-swatch--hit" /> match
            <span className="gp-swatch gp-swatch--miss" /> no match
            {game.secret.age === null ? (
              <>
                <span className="gp-swatch gp-swatch--unknown" /> no birthday on record
              </>
            ) : null}
          </div>
          <p className="tiny faint">
            {game.mode === 'exact'
              ? 'Exact mode: age and the FNCS counts show no arrows — they either match or they do not. Career earnings still show direction.'
              : 'Direction mode: ▲ means the secret player is higher, ▼ means lower.'}
            {game.extras.together
              ? ' Major together turns green when your guess and the secret player were on the same team at one major or more.'
              : ''}
          </p>
        </section>
      </div>
    </GameShell>
  );
}

/** The board before the first guess: the secret player, every column still a question. */
function SecretRow({ attributes }: { attributes: number }) {
  return (
    <>
      <div className="gp-cell gp-cell--player gp-cell--secret">
        <span className="gp-secret" aria-hidden="true">
          ?
        </span>
        <span className="bold">Secret player</span>
      </div>
      {Array.from({ length: attributes }, (_, index) => (
        <div key={index} className="gp-cell gp-cell--secret">
          ?
        </div>
      ))}
    </>
  );
}

function Row({ player, attributes }: { player: RosterPlayer; attributes: AttributeResult[] }) {
  return (
    <>
      <div className="gp-cell gp-cell--player">
        <PlayerAvatar player={player} size={26} />
        <span className="bold">{player.name}</span>
      </div>
      {attributes.map((attribute) => (
        <div key={attribute.key} className={`gp-cell gp-cell--${attribute.state}`}>
          <span>{attribute.display}</span>
          {attribute.direction ? (
            <span className="gp-arrow" aria-label={attribute.direction === 'up' ? 'higher' : 'lower'}>
              {attribute.direction === 'up' ? '▲' : '▼'}
            </span>
          ) : null}
        </div>
      ))}
    </>
  );
}
