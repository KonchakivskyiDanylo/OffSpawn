import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { poolSetup, sendStart, useRoundRecorder } from '@/analytics/client';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PoolSetup } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Hearts, Stat } from '@/components/ui';
import type { Facts } from '@/data/liquipedia/facts';
import type { Orgs } from '@/data/liquipedia/orgs';
import type { Pools } from '@/data/liquipedia/pools';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import { activePool, useEventMode } from '@/games/shared/mode';
import { effective, everyone, LEVELS, RANDOM_MIX, resolvePool, usePoolChoice, type PoolChoice } from '@/games/shared/pool';
import { getGame } from '@/games/registry';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { plural } from '@/lib/format';
import {
  canReveal,
  createGame,
  generatePuzzle,
  giveUp,
  GROUP_SIZE,
  livesLeft,
  MAX_MISTAKES,
  revealConnection,
  shareRows,
  submit,
  toggle,
  unsolvedGroups,
  type GameState,
  type Group,
  record as roundRecord,
} from './engine';
import './connections.css';
import { useSocials } from '@/data/useSocials';

const meta = getGame('connections')!;

const GROUP_TONES = ['a', 'b', 'c', 'd'];

/**
 * What a board is dealt from, kept so a challenge link can deal it again: the
 * seed, the pool (Random's fame mix comes with it) and whether follower
 * connections were in the draw — the counts land after the first paint, so a
 * quick Start can miss them.
 */
interface Deal {
  seed: string;
  choice: PoolChoice;
  socials: boolean;
}

/** A deal as a challenge link carries it: the seed in `s`, the pool in `o`. */
function challengeOf(deal: Deal, result: string): Challenge {
  const { region, difficulty } = effective(deal.choice);
  return {
    s: deal.seed,
    o: { pick: deal.choice.mode, level: difficulty, socials: deal.socials, ...(region ? { region } : {}) },
    b: result,
  };
}

/** The deal a friend's link names. Any seed deals a board, so every well-formed link is one. */
function readChallenge(challenge: Challenge): Deal {
  const region = challenge.o?.region;
  return {
    seed: challenge.s,
    choice: {
      mode: option(challenge, 'pick', ['random', 'custom'] as const, 'random'),
      region: typeof region === 'string' ? region : null,
      difficulty: option(challenge, 'level', LEVELS, 'any'),
      status: 'all',
    },
    socials: challenge.o?.socials !== false,
  };
}

/** The result in words, for the share text and the friend's note. */
function resultOf(game: GameState): string {
  const revealed = game.revealed.length ? `, ${plural(game.revealed.length, 'hint')}` : '';
  return game.status === 'won'
    ? `4/4 groups, ${plural(game.mistakes, 'mistake')}${revealed}`
    : `${game.solved.length}/4 groups${revealed}`;
}

export default function ConnectionsGame() {
  const { roster, error: rosterError } = useRoster();
  const { facts, error: factsError } = useFacts();
  const { orgs, error: orgsError } = useOrgs();
  const { pools } = usePools();

  return (
    <LiquipediaGate
      error={rosterError ?? factsError ?? orgsError}
      ready={Boolean(roster && facts && orgs)}
    >
      {roster && facts && orgs ? (
        <Game roster={roster} facts={facts} orgs={orgs} pools={pools} />
      ) : null}
    </LiquipediaGate>
  );
}

function Game({
  roster,
  facts,
  orgs,
  pools,
}: {
  roster: Roster;
  facts: Facts;
  orgs: Orgs;
  pools: Pools | null;
}) {
  const [choice, setChoice] = usePoolChoice();
  const [event] = useEventMode();
  const socials = useSocials();
  const [game, setGame] = useState<GameState | null>(null);
  /** How the board on screen was dealt, for its challenge link. */
  const [dealt, setDealt] = useState<Deal | null>(null);
  const { challenge, clear } = useChallenge();
  /** The board on screen came from a friend's link. */
  const [challenged, setChallenged] = useState(false);
  /** A link is waiting on the follower counts before it can deal; the setup stays out of the way. */
  const [opening, setOpening] = useState(() => challenge !== null);
  const tried = useRef(false);

  useRoundRecorder('connections', game !== null && game.status !== 'playing', () => ({
    title: meta.title,
    data: facts.generated,
    setup: {
      ...poolSetup(event, challenged && dealt ? dealt.choice : choice),
      ...(challenged ? { challenge: true } : {}),
    },
    ...roundRecord(game!),
  }));
  const [error, setError] = useState<string | null>(null);

  // A board needs players with enough recorded career to satisfy a rule — on
  // the whole roster. An event field is dealt whole: a qualifier with two majors
  // on record still has a country, a region and an organisation to fit.
  const inField = Boolean(activePool(pools, event));
  const eligible = useMemo(() => (inField ? everyone : facts.eligible(3)), [facts, inField]);
  const players = useMemo(
    () => resolvePool(roster, pools, event, choice, eligible, 80),
    [roster, pools, event, choice, eligible],
  );

  // Random leans towards names people know, as every game's Random does; a
  // chosen tier or an event field is dealt evenly.
  const mixFor = useCallback(
    (pick: PoolChoice) => (!pools?.get(event) && pick.mode === 'random' ? RANDOM_MIX : undefined),
    [pools, event],
  );

  const start = useCallback(() => {
    // A board of the player's own: the friend's link no longer applies.
    clear();
    setChallenged(false);
    const seed = String(Date.now());
    const puzzle = generatePuzzle({ players, facts, orgs, socials }, seed, mixFor(choice));
    if (!puzzle) {
      setError('Could not find four clean groups of four in this pool. Try a wider one.');
      return;
    }
    setError(null);
    sendStart('connections', false);
    setDealt({ seed, choice, socials: socials !== null });
    setGame(createGame(puzzle));
  }, [players, facts, orgs, socials, choice, mixFor, clear]);

  /*
   * A friend's link deals their board: the same seed over the same pool, with
   * or without the follower connections as they had it. It waits for the
   * counts to land (or fail), since a board dealt without them can differ.
   */
  useEffect(() => {
    if (!challenge || tried.current || socials === null) return;
    tried.current = true;
    setOpening(false);
    const deal = readChallenge(challenge);
    const puzzle = generatePuzzle(
      {
        players: resolvePool(roster, pools, event, deal.choice, eligible, 80),
        facts,
        orgs,
        socials: deal.socials ? socials : null,
      },
      deal.seed,
      mixFor(deal.choice),
    );
    if (!puzzle) return;
    sendStart('connections', false);
    setDealt(deal);
    setChallenged(true);
    setGame(createGame(puzzle));
  }, [challenge, socials, roster, pools, event, eligible, facts, orgs, mixFor]);

  if (!game && opening) {
    return (
      <GameShell game={meta} dataNote={<RosterNote />}>
        <p className="center muted">Dealing your friend’s board…</p>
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
            startLabel="New board"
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
  const solvedIds = new Set(game.solved.flatMap((group) => group.players.map((player) => player.id)));
  const remaining = game.puzzle.board.filter((player) => !solvedIds.has(player.id));

  const toneOf = (group: Group) =>
    GROUP_TONES[game.puzzle.groups.findIndex((candidate) => candidate.id === group.id)] ?? 'a';

  const onTile = (player: RosterPlayer) => setGame((prev) => (prev ? toggle(prev, player) : prev));
  /** The connections hints named, while their groups are still to find. */
  const revealed = finished ? [] : unsolvedGroups(game).filter((group) => game.revealed.includes(group.id));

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
          ↺ New board
        </button>
      }
    >
      <div className="stack cx-board">
        {challenged ? <ChallengeNote challenge={challenge} done={finished} /> : null}
        <div className="stats">
          <Stat label="Groups" value={`${game.solved.length}/4`} />
          <Stat label="Hearts" value={<Hearts left={livesLeft(game)} total={MAX_MISTAKES} />} />
        </div>

        {/* Solved rows and the tiles left are one board: a solved group takes a row's place. */}
        <div className="cx-rows">
          {game.solved.map((group) => (
            <SolvedGroup key={group.id} group={group} tone={toneOf(group)} />
          ))}
          {finished
            ? unsolvedGroups(game).map((group) => (
                <SolvedGroup key={group.id} group={group} tone={toneOf(group)} missed />
              ))
            : null}
          {!finished ? (
            <div className="cx-grid">
              {remaining.map((player) => (
                <button
                  key={player.id}
                  type="button"
                  className={`cx-tile${player.name.length > 10 ? ' cx-tile--long' : ''}${game.selected.includes(player.id) ? ' cx-tile--selected' : ''}`}
                  aria-pressed={game.selected.includes(player.id)}
                  onClick={() => onTile(player)}
                >
                  {player.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        {/*
         * One away, and only one away.
         *
         * The engine reports `near` for three-of-four and nothing else — see
         * the note on `submit`. Two of any four landing in the same group is
         * close to chance on a sixteen-card board, so saying so every time was
         * noise that buried the one hint worth reading.
         */}
        {game.near !== null && !finished ? (
          <Banner tone="info">
            <strong>
              {game.near} of those {GROUP_SIZE}
            </strong>{' '}
            belong to one group — swap one out.
          </Banner>
        ) : null}

        {/* The title only: who is in the group is still the puzzle. */}
        {revealed.length ? (
          <ul className="cx-named list-reset" aria-label="Connections still to find" aria-live="polite">
            {revealed.map((group) => (
              <li key={group.id} className={`cx-named__item cx-group--${toneOf(group)}`}>
                💡 {group.label.charAt(0).toUpperCase() + group.label.slice(1)}
              </li>
            ))}
          </ul>
        ) : null}

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={game.status === 'won' ? 'Board solved!' : livesLeft(game) === 0 ? 'Out of hearts' : 'Round over'}
            >
              {game.status === 'won'
                ? `Four groups with ${game.mistakes} ${game.mistakes === 1 ? 'mistake' : 'mistakes'}.`
                : 'The remaining connections are revealed above.'}
            </Banner>
            {dealt ? (
              <ShareRound
                game={meta}
                lines={[resultOf(game), ...shareRows(game)]}
                challenge={challengeOf(dealt, resultOf(game))}
              />
            ) : null}
            <button type="button" className="btn btn--primary btn--lg btn--block" onClick={start}>
              New board
            </button>
          </div>
        ) : (
          <div className="stack-sm">
            <div className="cx-actions">
              <button
                type="button"
                className="btn"
                disabled={game.selected.length === 0}
                onClick={() => setGame((prev) => (prev ? { ...prev, selected: [], near: null } : prev))}
              >
                Clear
              </button>
              <button
                type="button"
                className="btn btn--primary"
                disabled={game.selected.length !== GROUP_SIZE}
                onClick={() => setGame((prev) => (prev ? submit(prev) : prev))}
              >
                Submit ({game.selected.length}/{GROUP_SIZE})
              </button>
            </div>
            <div className="row" style={{ justifyContent: 'center' }}>
              {canReveal(game) ? (
                <button
                  type="button"
                  className="icon-btn"
                  title="Names what one group has in common, not who is in it"
                  onClick={() => setGame((prev) => (prev ? revealConnection(prev) : prev))}
                >
                  💡 Reveal a connection (−1 ♥)
                </button>
              ) : null}
              <GiveUpButton onGiveUp={() => setGame(giveUp(game))} />
            </div>
          </div>
        )}
      </div>
    </GameShell>
  );
}

function SolvedGroup({ group, tone, missed }: { group: Group; tone: string; missed?: boolean }) {
  return (
    <div className={`cx-group cx-group--${tone}${missed ? ' cx-group--missed' : ''}`}>
      <div className="cx-group__label">
        {missed ? 'Missed · ' : ''}
        {group.label.charAt(0).toUpperCase() + group.label.slice(1)}
      </div>
      <div className="cx-group__players">{group.players.map((player) => player.name).join(' · ')}</div>
    </div>
  );
}
