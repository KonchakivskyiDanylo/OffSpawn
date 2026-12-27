import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { poolSetup, sendStart, useRoundRecorder } from '@/analytics/client';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PoolSetup } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, OptionCard, OptionGrid } from '@/components/ui';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import type { Facts } from '@/data/liquipedia/facts';
import type { Orgs } from '@/data/liquipedia/orgs';
import type { Pools } from '@/data/liquipedia/pools';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { activePool, useEventMode } from '@/games/shared/mode';
import { effective, everyone, LEVELS, resolvePool, usePoolChoice, type PoolChoice } from '@/games/shared/pool';
import { getGame } from '@/games/registry';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import {
  BOARD_SIZE,
  check,
  createGame,
  createRound,
  giveUp,
  MAX_MEMBERS,
  MIN_MEMBERS,
  pick,
  toggle,
  verdictOf,
  type GameState,
  type Mode,
  type Verdict,
  record as roundRecord,
} from './engine';
import './impostor.css';
import { useSocials } from '@/data/useSocials';

const meta = getGame('impostor')!;

/**
 * What a board is dealt from, kept so a challenge link can deal it again: the
 * seed, the pool it was drawn from and whether follower rules were in the draw
 * (the counts land after the first paint, so a quick Start can miss them).
 */
interface Deal {
  seed: string;
  choice: PoolChoice;
  socials: boolean;
}

/** A deal as a challenge link carries it: the seed in `s`, the pool and mode in `o`. */
function challengeOf(deal: Deal, mode: Mode, result: string): Challenge {
  const { region, difficulty } = effective(deal.choice);
  return {
    s: deal.seed,
    o: { mode, pick: deal.choice.mode, level: difficulty, socials: deal.socials, ...(region ? { region } : {}) },
    b: result,
  };
}

/** The deal and mode a friend's link names. Any seed deals a board, so every well-formed link is one. */
function readChallenge(challenge: Challenge): { deal: Deal; mode: Mode } {
  const region = challenge.o?.region;
  return {
    deal: {
      seed: challenge.s,
      choice: {
        mode: option(challenge, 'pick', ['random', 'custom'] as const, 'random'),
        region: typeof region === 'string' ? region : null,
        difficulty: option(challenge, 'level', LEVELS, 'any'),
        status: 'all',
      },
      socials: challenge.o?.socials !== false,
    },
    mode: option(challenge, 'mode', ['all-at-once', 'one-by-one'] as const, 'all-at-once'),
  };
}

/**
 * The result in words, for the share text and the friend's note.
 *
 * Never how many fitted: the board hides that on purpose (see the rule card),
 * and the friend gets the same board. Cards called right out of ten says how
 * well it went without it; one by one stops at the first griefer.
 */
function resultOf(game: GameState): string {
  if (game.gaveUp) return 'stuck (gave up)';
  if (game.mode === 'one-by-one' && game.status === 'lost') return `${game.selected.size} right, then a griefer`;
  const right = game.round.board.filter(
    (player) => game.round.memberIds.has(player.id) === game.selected.has(player.id),
  ).length;
  return `${right}/${BOARD_SIZE} cards right`;
}

/** A card's tag once the round is over. */
const VERDICTS: Record<Verdict, string> = {
  right: '✓ You got it',
  wrong: '✗ Wrong pick',
  missed: '! You missed it',
  left: 'Griefer',
};

const MODES: { id: Mode; label: string; hint: string }[] = [
  {
    id: 'all-at-once',
    label: 'All at once',
    hint: 'Select everyone who fits, then check. The selection has to be exactly right.',
  },
  {
    id: 'one-by-one',
    label: 'One by one',
    hint: 'Pick them one at a time, confirming each. One griefer ends the round.',
  },
];

export default function ImpostorGame() {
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
  const [mode, setMode] = useState<Mode>('all-at-once');
  const [game, setGame] = useState<GameState | null>(null);
  /** How the board on screen was dealt, for its challenge link. */
  const [dealt, setDealt] = useState<Deal | null>(null);
  const { challenge, clear } = useChallenge();
  /** The board on screen came from a friend's link. */
  const [challenged, setChallenged] = useState(false);
  /** A link is waiting on the follower counts before it can deal; the setup stays out of the way. */
  const [opening, setOpening] = useState(() => challenge !== null);
  const tried = useRef(false);

  useRoundRecorder('impostor', game !== null && game.status !== 'playing', () => ({
    title: `Griefer — ${game!.round.criterion.label}`,
    data: facts.generated,
    setup: {
      ...poolSetup(event, challenged && dealt ? dealt.choice : choice, game!.mode),
      ...(challenged ? { challenge: true } : {}),
    },
    ...roundRecord(game!),
  }));
  const [error, setError] = useState<string | null>(null);
  /** One-by-one only: the card awaiting confirmation. */
  const [pending, setPending] = useState<RosterPlayer | null>(null);

  // A board needs players with enough recorded career to satisfy a rule — on
  // the whole roster. An event field is dealt whole: a qualifier with two majors
  // on record still has a country, a region and an organisation to fit.
  const inField = Boolean(activePool(pools, event));
  const eligible = useMemo(() => (inField ? everyone : facts.eligible(3)), [facts, inField]);
  const players = useMemo(
    () => resolvePool(roster, pools, event, choice, eligible, 40),
    [roster, pools, event, choice, eligible],
  );

  const start = useCallback(() => {
    // A board of the player's own: the friend's link no longer applies.
    clear();
    setChallenged(false);
    const seed = String(Date.now());
    const round = createRound({ players, facts, orgs, socials }, seed);
    if (!round) {
      setError('Not enough players in this pool to build a fair board. Try a wider one.');
      return;
    }
    setError(null);
    setPending(null);
    sendStart('impostor', false);
    setDealt({ seed, choice, socials: socials !== null });
    setGame(createGame(round, mode));
  }, [players, facts, orgs, socials, mode, choice, clear]);

  /*
   * A friend's link deals their board: the same seed over the same pool, with
   * or without the follower rules as they had it. It waits for the counts to
   * land (or fail), since a board dealt without them can differ.
   */
  useEffect(() => {
    if (!challenge || tried.current || socials === null) return;
    tried.current = true;
    setOpening(false);
    const link = readChallenge(challenge);
    const round = createRound(
      {
        players: resolvePool(roster, pools, event, link.deal.choice, eligible, 40),
        facts,
        orgs,
        socials: link.deal.socials ? socials : null,
      },
      link.deal.seed,
    );
    if (!round) return;
    sendStart('impostor', false);
    setMode(link.mode);
    setDealt(link.deal);
    setChallenged(true);
    setGame(createGame(round, link.mode));
  }, [challenge, socials, roster, pools, event, eligible, facts, orgs]);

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
            startLabel="Start round"
            extra={
              <section className="card stack">
                <div className="card__title">Mode</div>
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

  const { round } = game;
  const finished = game.status !== 'playing';

  const onCardClick = (player: RosterPlayer) => {
    if (finished) return;
    if (game.mode === 'all-at-once') {
      setGame((prev) => (prev ? toggle(prev, player) : prev));
    } else {
      // Confirmed below rather than acted on here: a stray tap used to end the
      // round outright.
      setPending((current) => (current?.id === player.id ? null : player));
    }
  };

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
          ↺ New round
        </button>
      }
    >
      <div className="stack">
        {challenged ? <ChallengeNote challenge={challenge} done={finished} /> : null}
        <section className="card">
          <div className="card__title">The rule</div>
          <h2>
            Find every player who <span style={{ color: 'var(--primary)' }}>{round.criterion.label}</span>
          </h2>
          {/*
            No count, on purpose.
            "3 of these 8 do" made the last pick arithmetic rather than
            knowledge — once you had two you knew exactly how many were left and
            could stop reading. Between four and six of the ten fit; which of
            them is the whole game.
          */}
          <p className="small muted" style={{ marginTop: 6 }}>
            Between {MIN_MEMBERS} and {MAX_MEMBERS} of these {round.board.length} do. The rest
            are griefers.
            {game.mode === 'all-at-once'
              ? ' Select them all, then hit Check.'
              : ' Pick them one at a time — a griefer ends the round.'}
            {finished ? ` ${round.memberIds.size} fitted the rule.` : ''}
          </p>
        </section>

        <div className="imp-grid">
          {round.board.map((player) => {
            const isSelected = game.selected.has(player.id);
            const isPending = pending?.id === player.id;
            const classes = ['imp-card'];
            if (isSelected && !finished) classes.push('imp-card--selected');
            if (isPending) classes.push('imp-card--pending');
            const verdict = finished ? verdictOf(game, player) : null;
            if (verdict) classes.push(`imp-card--${verdict}`);
            if (game.mode === 'one-by-one' && isSelected && !finished) classes.push('imp-card--caught');

            return (
              <button
                key={player.id}
                type="button"
                className={classes.join(' ')}
                disabled={finished || (game.mode === 'one-by-one' && isSelected)}
                aria-pressed={isSelected || isPending}
                onClick={() => onCardClick(player)}
              >
                {/*
                 * The handle and nothing else. A flag or an org badge here
                 * answers half the rules on its own — "competes in Brazil" was
                 * literally written on every card.
                 */}
                <span className="imp-card__name">{player.name}</span>
                {verdict ? <span className="imp-card__tag">{VERDICTS[verdict]}</span> : null}
              </button>
            );
          })}
        </div>

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={game.status === 'won' ? 'All of them found!' : 'Round lost'}
            >
              {game.status === 'won' ? 'Exactly the right selection.' : <Verdicts game={game} />}
            </Banner>
            {dealt ? (
              <ShareRound
                game={meta}
                lines={[`Every player who ${round.criterion.label} — ${resultOf(game)}`]}
                challenge={challengeOf(dealt, game.mode, resultOf(game))}
              />
            ) : null}
            <button type="button" className="btn btn--primary btn--lg btn--block" onClick={start}>
              Next round
            </button>
          </div>
        ) : (
          <div className="stack-sm">
            {game.mode === 'all-at-once' ? (
              <button
                type="button"
                className="btn btn--primary btn--lg btn--block"
                disabled={game.selected.size === 0}
                onClick={() => setGame((prev) => (prev ? check(prev) : prev))}
              >
                Check {game.selected.size > 0 ? `(${game.selected.size} selected)` : ''}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn--primary btn--lg btn--block"
                disabled={!pending}
                onClick={() => {
                  if (!pending) return;
                  setGame((prev) => (prev ? pick(prev, pending) : prev));
                  setPending(null);
                }}
              >
                {pending ? `Confirm ${pending.name}` : 'Tap a player, then confirm'}
              </button>
            )}
            <div className="row" style={{ justifyContent: 'center' }}>
              <GiveUpButton onGiveUp={() => setGame(giveUp(game))} />
            </div>
          </div>
        )}
      </div>
    </GameShell>
  );
}

/** Who was picked wrong and who was missed, by name: the cards say it too, one at a time. */
function Verdicts({ game }: { game: GameState }) {
  const named = (verdict: Verdict) => game.round.board.filter((player) => verdictOf(game, player) === verdict);
  const lines: [string, string, RosterPlayer[]][] = [
    ['wrong', 'Picked, but do not fit', named('wrong')],
    ['missed', 'Fit, but you missed them', named('missed')],
    ['right', 'Right', named('right')],
  ];
  return (
    <ul className="imp-verdicts list-reset">
      {lines.map(([key, label, players]) =>
        players.length ? (
          <li key={key} className={`imp-verdicts--${key}`}>
            <strong>
              {label} ({players.length}):
            </strong>{' '}
            {players.map((player) => player.name).join(', ')}
          </li>
        ) : null,
      )}
    </ul>
  );
}
