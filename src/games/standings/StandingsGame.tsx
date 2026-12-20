import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, OptionCard, OptionGrid, Stat } from '@/components/ui';
import { loadSideEvents, type Majors } from '@/data/liquipedia/majors';
import type { Roster } from '@/data/liquipedia/roster';
import { useMajors } from '@/data/liquipedia/useMajors';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame } from '@/games/registry';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { monthYear, ordinal, plural } from '@/lib/format';
import {
  answered,
  breakdown,
  buildEvents,
  buildSideEvents,
  canHint,
  check,
  checkPointsText,
  choose,
  createH2H,
  createSort,
  DISTANCE_POINTS,
  distanceOf,
  drawEvent,
  drawPairs,
  emojiRow,
  fateOf,
  giveUp,
  h2hRecord,
  h2hRow,
  h2hScore,
  hint,
  HINT_POINTS,
  inPlace,
  isFixed,
  LEVELS,
  MAX_HINTS,
  MODE_LABEL,
  moveTo,
  neighbour,
  newSeed,
  nextCheckPoints,
  nextPair,
  nudge,
  PAIRS,
  pointsFor,
  rightSide,
  score,
  SIZE,
  sortRecord,
  swap,
  togglePin,
  type Clue,
  type Difficulty,
  type H2HState,
  type Mode,
  type SortState,
  type StandingsEvent,
  type Team,
} from './engine';
import './standings.css';

const meta = getGame('standings')!;

const LEVEL_IDS: Difficulty[] = ['easy', 'medium', 'hard'];
const LEVEL_EMOJI: Record<Difficulty, string> = { easy: '🟢', medium: '🟡', hard: '🔴' };
const LEVEL_NAME: Record<Difficulty, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** The level cards say what the level means in the mode picked beside them. */
const LEVEL_OPTIONS: Record<Mode, LevelOption<Difficulty>[]> = {
  sort: [
    { id: 'easy', label: '🟢 Easy', hint: 'The Globals, the World Cup and recent EU and NA finals. Check as often as you like; sooner scores more.' },
    { id: 'medium', label: '🟡 Medium', hint: `Any European, NA or Brazilian final since 2019. ${LEVELS.medium.checks} checks.` },
    { id: 'hard', label: '🔴 Hard', hint: 'Every region, every year. One check.' },
  ],
  h2h: [
    { id: 'easy', label: '🟢 Easy', hint: `Famous events, teams at least ${LEVELS.easy.gap[0]} places apart.` },
    {
      id: 'medium',
      label: '🟡 Medium',
      hint: `European, NA and Brazilian finals, ${LEVELS.medium.gap[0]} to ${LEVELS.medium.gap[1]} places apart.`,
    },
    { id: 'hard', label: '🔴 Hard', hint: `Any final, ${LEVELS.hard.gap[0]} to ${LEVELS.hard.gap[1]} places apart.` },
  ],
};

/** Which tournaments a top ten is dealt from. */
type Pool = 'majors' | 'lans';
const POOLS: { id: Pool; label: string; hint: string }[] = [
  { id: 'majors', label: '🎮 Epic’s events', hint: 'The FNCS, the Globals and the World Cup. Hard adds DreamHack and the big LANs.' },
  {
    id: 'lans',
    label: '🏟️ DreamHack & big LANs',
    hint: 'DreamHack, Gamers8, the Esports World Cup and the other big LANs Epic did not run. The hard one.',
  },
];
const LAN_LEVELS: LevelOption<Difficulty>[] = [
  { id: 'easy', label: '🟢 Easy', hint: 'The LANs whose top ten are mostly names you know. Check as often as you like.' },
  { id: 'medium', label: '🟡 Medium', hint: `Every LAN, from DreamHack Winter 2019 to Games of the Future. ${LEVELS.medium.checks} checks.` },
  { id: 'hard', label: '🔴 Hard', hint: 'The online DreamHack Open finals of 2020 and 2021 too. One check.' },
];

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: 'sort', label: '🏆 Top 10', hint: 'One tournament’s top ten, shuffled. Put it back in order.' },
  { id: 'h2h', label: '⚔️ Head to Head', hint: `${PAIRS} quick pairs: tap the team that finished higher.` },
];

/** How many of this session's last events a new board steers clear of. */
const RECENT = 8;

export default function StandingsGame() {
  const { roster, error: rosterError } = useRoster();
  const { majors, error: majorsError } = useMajors();

  return (
    <LiquipediaGate error={rosterError ?? majorsError} ready={Boolean(roster && majors)}>
      {roster && majors ? <Game roster={roster} majors={majors} /> : null}
    </LiquipediaGate>
  );
}

type Round = { kind: 'sort'; state: SortState } | { kind: 'h2h'; state: H2HState };

function Game({ roster, majors }: { roster: Roster; majors: Majors }) {
  const { pools } = usePools();
  /** DreamHack and the big LANs, loaded beside the majors; `undefined` until the file has answered. */
  const [side, setSide] = useState<Majors | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    loadSideEvents().then((loaded) => live && setSide(loaded));
    return () => {
      live = false;
    };
  }, []);
  const events = useMemo(
    () => [...buildEvents(majors, roster), ...(side ? buildSideEvents(side, roster) : [])],
    [majors, roster, side],
  );
  const [pool, setPool] = useState<Pool>('majors');
  const { challenge, clear: clearChallenge } = useChallenge();
  const [level, setLevel] = useState<Difficulty>('easy');
  const [mode, setMode] = useState<Mode>('sort');
  const [round, setRound] = useState<Round | null>(null);
  /** Whether the round on screen came from a friend's link. */
  const [challenged, setChallenged] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** This session's last few events, so "Next tournament" does not deal one again straight away. */
  const recent = useRef<string[]>([]);

  const sortGame = round?.kind === 'sort' ? round.state : null;
  const h2hGame = round?.kind === 'h2h' ? round.state : null;
  const withChallenge = challenged ? { challenge: true } : {};

  useRoundRecorder('standings', sortGame !== null && sortGame.status !== 'playing', () => ({
    title: `Standings — ${sortGame!.event.title}`,
    data: majors.generated,
    setup: {
      level: sortGame!.difficulty,
      mode: 'sort',
      ...(sortGame!.event.series ? { category: sortGame!.event.series } : {}),
      ...withChallenge,
    },
    ...sortRecord(sortGame!),
  }));
  useRoundRecorder('standings', h2hGame !== null && h2hGame.status === 'over', () => ({
    title: `Standings — Head to Head (${LEVEL_NAME[h2hGame!.difficulty]})`,
    data: majors.generated,
    setup: { level: h2hGame!.difficulty, mode: 'h2h', ...withChallenge },
    ...h2hRecord(h2hGame!),
  }));

  const startSort = useCallback(
    (lvl: Difficulty, event: StandingsEvent | null = null, seed: string = newSeed(), fromChallenge = false, lans = false) => {
      const chosen = event ?? drawEvent(events, lvl, seed, recent.current, lans);
      if (!chosen) {
        setError('Could not find a tournament with a full top ten in this data.');
        return;
      }
      recent.current = [chosen.name, ...recent.current.filter((name) => name !== chosen.name)].slice(0, RECENT);
      setError(null);
      setChallenged(fromChallenge);
      if (!fromChallenge) clearChallenge();
      sendStart('standings', false);
      setRound({ kind: 'sort', state: createSort(chosen, lvl, seed) });
    },
    [events, clearChallenge],
  );

  const startH2H = useCallback(
    (lvl: Difficulty, seed: string = newSeed(), fromChallenge = false) => {
      const pairs = drawPairs(events, lvl, seed);
      if (!pairs) {
        setError('Could not find pairs to play in this data.');
        return;
      }
      setError(null);
      setChallenged(fromChallenge);
      if (!fromChallenge) clearChallenge();
      sendStart('standings', false);
      setRound({ kind: 'h2h', state: createH2H(pairs, lvl, seed) });
    },
    [events, clearChallenge],
  );

  /**
   * A challenge link opens its round straight away, at the sender's level:
   * the same event and shuffle (the event's name and the seed), or the same
   * ten pairs (the seed). Guarded by a ref, so the effect running twice — a
   * dev server's StrictMode does that on mount — starts it once. An event the
   * data no longer has leaves the setup on screen with a note.
   */
  const tried = useRef(false);
  useEffect(() => {
    // Wait for the side events, so a link to a DreamHack board finds it.
    if (!challenge || tried.current || side === undefined) return;
    tried.current = true;
    const lvl = option(challenge, 'level', LEVEL_IDS, 'easy');
    const kind = option(challenge, 'mode', ['sort', 'h2h'] as const, 'sort');
    setLevel(lvl);
    setMode(kind);
    if (kind === 'h2h') {
      startH2H(lvl, challenge.s, true);
      return;
    }
    const event = events.find((each) => each.name === challenge.s && each.complete);
    const seed = challenge.o?.seed;
    if (event?.series) setPool('lans');
    if (event && seed !== undefined) startSort(lvl, event, String(seed), true);
    else {
      clearChallenge();
      setError('The tournament in that link is not in the data any more. Pick a level and play another.');
    }
  }, [challenge, events, side, startSort, startH2H, clearChallenge]);

  const toSetup = () => {
    clearChallenge();
    setChallenged(false);
    setRound(null);
  };

  if (!round) {
    return (
      <GameShell game={meta} dataNote={<RosterNote />}>
        <div className="stack">
          <LevelSetup
            pools={pools}
            event={null}
            levels={mode === 'sort' && pool === 'lans' ? LAN_LEVELS : LEVEL_OPTIONS[mode]}
            value={level}
            onChange={setLevel}
            onStart={() => (mode === 'sort' ? startSort(level, null, newSeed(), false, pool === 'lans') : startH2H(level))}
            startLabel={mode === 'sort' ? 'Deal a top 10' : 'Start Head to Head'}
            extra={
              <section className="card stack">
                <div className="card__title">Mode</div>
                <OptionGrid>
                  {MODES.map((item) => (
                    <OptionCard
                      key={item.id}
                      label={item.label}
                      hint={item.hint}
                      selected={mode === item.id}
                      onClick={() => setMode(item.id)}
                    />
                  ))}
                </OptionGrid>
                {mode === 'sort' && side ? (
                  <>
                    <div className="card__title">Events</div>
                    <OptionGrid>
                      {POOLS.map((item) => (
                        <OptionCard
                          key={item.id}
                          label={item.label}
                          hint={item.hint}
                          selected={pool === item.id}
                          onClick={() => setPool(item.id)}
                        />
                      ))}
                    </OptionGrid>
                  </>
                ) : null}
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

  return (
    <GameShell
      game={meta}
      dataNote={<RosterNote />}
      toolbar={
        <button type="button" className="icon-btn" onClick={toSetup}>
          ⚙ Setup
        </button>
      }
    >
      {round.kind === 'sort' ? (
        <SortRound
          key={`${round.state.event.name}|${round.state.seed}`}
          game={round.state}
          setGame={(state) => setRound({ kind: 'sort', state })}
          challenge={challenged ? challenge : null}
          onNext={() => startSort(round.state.difficulty, null, newSeed(), false, pool === 'lans')}
        />
      ) : (
        <H2HRound
          key={round.state.seed}
          game={round.state}
          setGame={(state) => setRound({ kind: 'h2h', state })}
          challenge={challenged ? challenge : null}
          onNext={() => startH2H(round.state.difficulty)}
        />
      )}
    </GameShell>
  );
}

// -------------------------------------------------------------- pieces --

/** A team as handles with flags, one chip per player, wrapping on a phone. */
function TeamMembers({ team }: { team: Team }) {
  return (
    <span className="std-team">
      {team.members.map((member) => (
        <span key={member.id} className="std-team__member">
          <CountryBadge code={member.country} name={member.countryName} />
          <span className="std-team__name">{member.name}</span>
        </span>
      ))}
    </span>
  );
}

/** The event above the board: name, then month, region (or LAN) and mode. */
function EventHead({ event, kicker }: { event: StandingsEvent; kicker: string }) {
  return (
    <section className="card std-head">
      <span className="std-head__kicker">{kicker}</span>
      <h2 className="std-head__title">{event.title}</h2>
      <p className="small muted std-head__meta">
        {monthYear(event.date)} · {event.lan ? 'LAN' : (event.region ?? 'Online')} · {MODE_LABEL[event.mode] ?? event.mode}
      </p>
    </section>
  );
}

// ------------------------------------------------------------------ sort --

function SortRound({
  game,
  setGame,
  challenge,
  onNext,
}: {
  game: SortState;
  setGame: (next: SortState) => void;
  challenge: Challenge | null;
  onNext: () => void;
}) {
  /** The row picked up by a tap, waiting for a second tap to swap with. */
  const [selected, setSelected] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const finished = game.status !== 'playing';
  const { event, difficulty } = game;
  const limited = Number.isFinite(LEVELS[difficulty].checks);

  const apply = (next: SortState) => {
    setGame(next);
    setSelected(null);
  };

  const move = (next: SortState) => {
    apply(next);
    setFeedback(null);
  };

  /** A tap, or Enter on a focused card: pick up, put down, or swap. */
  const tap = (position: number) => {
    if (finished || game.locked.has(game.order[position].id)) return;
    if (game.pinned.has(game.order[position].id)) {
      setFeedback(`${game.order[position].name} is locked where it is. Tap 🔒 to unlock it.`);
      return;
    }
    if (selected === null) setSelected(position);
    else if (selected === position) setSelected(null);
    else move(swap(game, selected, position));
  };

  const onPin = (position: number) => {
    const team = game.order[position];
    const next = togglePin(game, position);
    if (next === game) return;
    setGame(next);
    if (selected === position) setSelected(null);
    setFeedback(
      next.pinned.has(team.id)
        ? `🔒 ${team.name} stays at ${ordinal(position + 1)} until you unlock it or a check says otherwise.`
        : `🔓 ${team.name} can move again.`,
    );
  };

  const onCheck = () => {
    const next = check(game);
    const mine = [...game.pinned];
    const held = mine.filter((id) => next.locked.has(id)).length;
    apply(next);
    if (next.status !== 'playing') {
      setFeedback(null);
      return;
    }
    const right = next.locked.size;
    const locks = mine.length
      ? ` Your locks: ${held} of ${mine.length} right${held < mine.length ? ', the rest unlocked' : ''}.`
      : '';
    setFeedback(
      `${right} of ${SIZE} in place${right ? ' and locked' : ''}.${locks} The arrows say which way the rest finished${
        limited ? ` — ${plural(next.checksLeft, 'check')} left` : ''
      }.`,
    );
  };

  const onHint = () => {
    const next = hint(game);
    const placed = next.order.find((team) => next.hinted.has(team.id) && !game.hinted.has(team.id));
    apply(next);
    setFeedback(placed ? `💡 ${placed.name} finished ${ordinal(placed.placement)}. Locked in.` : null);
  };

  const points = score(game);
  const right = inPlace(game);
  const lines = finished ? breakdown(game) : [];
  const firstTry = game.answer.filter((team) => {
    const fate = fateOf(game, team);
    return fate.kind === 'check' && fate.on === 1;
  }).length;
  const extras = [
    ...(LEVELS[difficulty].checks > 1 && game.checks > 0 ? [plural(game.checks, 'check')] : []),
    ...(game.hints ? [plural(game.hints, 'hint')] : []),
  ];
  const headline =
    game.status === 'won'
      ? `${event.title} — sorted, ${points}/100${extras.length ? ` (${extras.join(', ')})` : ''}`
      : `${event.title} — ${points}/100, ${right}/${SIZE} in place${extras.length ? ` (${extras.join(', ')})` : ''}`;

  return (
    <div className="stack std-play">
      <div className="stats">
        {finished ? (
          <>
            <Stat label="Score" value={`${points}/100`} />
            <Stat label="First check" value={`${firstTry}/${SIZE}`} />
            <Stat label="In place" value={`${right}/${SIZE}`} />
          </>
        ) : (
          <>
            <Stat label="Right" value={`${game.locked.size}/${SIZE}`} />
            <Stat
              label={limited ? 'Checks left' : 'Checks'}
              value={limited ? `${game.checksLeft}/${LEVELS[difficulty].checks}` : game.checks}
            />
            <Stat label="Hints left" value={MAX_HINTS - game.hints} />
          </>
        )}
      </div>

      <ChallengeNote challenge={challenge} done={finished} />
      <EventHead event={event} kicker={`${LEVEL_EMOJI[difficulty]} Top 10 · 1st at the top`} />

      {finished ? (
        <Answer game={game} />
      ) : (
        <Board
          game={game}
          selected={selected}
          onTap={tap}
          onPin={onPin}
          onMove={(from, to) => move(moveTo(game, from, to))}
          onNudge={(position, dir) => move(nudge(game, position, dir))}
        />
      )}

      {finished ? (
        <div className="stack">
          <Banner
            tone={game.status === 'won' ? 'success' : 'danger'}
            title={game.status === 'won' ? 'Standings sorted!' : game.gaveUp ? 'Gave up' : 'Out of checks'}
          >
            {game.status === 'won'
              ? `All ten in place${game.checks ? ` in ${plural(game.checks, 'check')}` : ''}${
                  game.hints ? `, ${plural(game.hints, 'hint')} used` : ''
                }: ${points} points.`
              : `${right} of ${SIZE} were in the right place: ${points} points. The list above is how they finished.`}
          </Banner>
          <p className="small center std-breakdown" style={{ margin: 0 }}>
            {lines.length
              ? lines.map((line, index) => (
                  <Fragment key={line.label}>
                    {index ? ' · ' : ''}
                    <span className="std-breakdown__item">
                      {line.label}: <strong>{line.points}</strong>
                    </span>
                  </Fragment>
                ))
              : 'No points this time.'}
          </p>
          <p className="tiny muted center" style={{ margin: 0 }}>
            Right on the {checkPointsText(LEVELS[difficulty].checks)} · a hint {HINT_POINTS} · never right: {DISTANCE_POINTS[1]} one off, {DISTANCE_POINTS[2]}{' '}
            two off, {DISTANCE_POINTS[3]} three off{game.gaveUp ? ' · giving up scores only the green teams' : ''}.
          </p>
          <ShareRound
            game={meta}
            lines={[headline, emojiRow(game)]}
            challenge={{ s: event.name, o: { level: difficulty, mode: 'sort', seed: game.seed }, b: `${points}/100` }}
          />
          <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onNext}>
            Next tournament
          </button>
        </div>
      ) : (
        <div className="stack-sm">
          <p className="small center muted std-feedback" aria-live="polite">
            {feedback ??
              (selected !== null
                ? `Now tap the team to swap with ${game.order[selected].name}.`
                : 'Drag a team, tap two to swap them, or use ▲ ▼. 🔓 locks a team you are sure of.')}
          </p>
          <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onCheck}>
            {game.checksLeft === 1 ? 'Final check' : 'Check'}
          </button>
          <p className="tiny muted center" style={{ margin: 0 }}>
            Each team right on this check: {nextCheckPoints(game)} points.
          </p>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button type="button" className="icon-btn std-hint" onClick={onHint} disabled={!canHint(game)}>
              💡 Place one for me ({MAX_HINTS - game.hints} left)
            </button>
            <GiveUpButton onGiveUp={() => apply(giveUp(game))} />
          </div>
        </div>
      )}
    </div>
  );
}

/** "▲ higher" on the row the check saw it on; "▲ above 5th" once it has moved. */
function ClueTag({ clue, position }: { clue: Clue; position: number }) {
  const up = clue.dir === 'up';
  return (
    <span className={`std-clue std-clue--${clue.dir}`} aria-hidden="true">
      {up ? '▲' : '▼'} {clue.at === position ? (up ? 'higher' : 'lower') : `${up ? 'above' : 'below'} ${ordinal(clue.at + 1)}`}
    </span>
  );
}

/**
 * The board while playing: ranks 1 to 10 fixed on the left, the teams beside
 * them movable three ways, and a lock of your own on each row.
 *
 * - Drag: pointer events, not HTML drag and drop (which does nothing on a
 *   phone). With a mouse the whole card drags; with a finger only the grip
 *   does, so a swipe across the cards still scrolls the page — ten rows fill
 *   a phone screen. Dropping slides the rows in between along, stepping over
 *   green and locked ones. The target is the free row nearest the pointer,
 *   found by the rows' boxes, because the card being dragged is always under
 *   the finger.
 * - Tap two cards to swap them (Enter or Space on a focused card is a tap).
 * - ▲ and ▼ on each row, one step past the next row that can move. Focus
 *   follows the team to its new row, so a keyboard can walk it up the table.
 * - 🔓 / 🔒 holds a row where it is: the player's guess, not a check's
 *   verdict, so it is blue rather than green and comes off with a tap.
 */
function Board({
  game,
  selected,
  onTap,
  onPin,
  onMove,
  onNudge,
}: {
  game: SortState;
  selected: number | null;
  onTap: (position: number) => void;
  onPin: (position: number) => void;
  onMove: (from: number, to: number) => void;
  onNudge: (position: number, dir: -1 | 1) => void;
}) {
  const list = useRef<HTMLOListElement>(null);
  const rows = useRef(new Map<number, HTMLLIElement>());
  const press = useRef<{ position: number; x: number; y: number; moved: boolean; drags: boolean } | null>(null);
  const [drag, setDrag] = useState<{ position: number; dy: number; over: number | null } | null>(null);
  /** The team whose ▲ or ▼ was just pressed. */
  const follow = useRef<{ id: string; dir: -1 | 1 } | null>(null);

  useEffect(() => {
    const target = follow.current;
    follow.current = null;
    if (!target || !list.current) return;
    const position = game.order.findIndex((team) => team.id === target.id);
    const buttons = [...list.current.querySelectorAll<HTMLButtonElement>(`[data-row="${position}"] .std-move`)];
    const preferred = buttons[target.dir === -1 ? 0 : 1];
    (preferred && !preferred.disabled ? preferred : buttons.find((button) => !button.disabled))?.focus();
  }, [game.order]);

  const targetAt = (y: number): number | null => {
    let best: number | null = null;
    let nearest = Number.POSITIVE_INFINITY;
    for (const [position, element] of rows.current) {
      if (isFixed(game, position)) continue;
      const box = element.getBoundingClientRect();
      const distance = Math.abs(y - (box.top + box.bottom) / 2);
      if (distance < nearest) {
        nearest = distance;
        best = position;
      }
    }
    return best;
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, position: number) => {
    if (event.button !== 0 || game.locked.has(game.order[position].id)) return;
    // A locked row of the player's own does not drag, but a tap on it still
    // says how to unlock it.
    const drags =
      !isFixed(game, position) &&
      (event.pointerType !== 'touch' || (event.target as HTMLElement).closest('.std-card__grip') !== null);
    press.current = { position, x: event.clientX, y: event.clientY, moved: false, drags };
    if (!drags) return;
    try {
      // Keeps the moves coming when the pointer leaves the card. Some browsers
      // refuse it for a pointer they consider gone; the drag works without it.
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* no capture — moves still arrive while over the card */
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = press.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (!start.moved && Math.hypot(dx, dy) < 8) return;
    // A finger off the grip: no drag, and no longer a tap either.
    start.moved = true;
    if (!start.drags) return;
    setDrag({ position: start.position, dy, over: targetAt(event.clientY) });
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const start = press.current;
    press.current = null;
    setDrag(null);
    if (!start) return;
    if (!start.moved) {
      onTap(start.position);
      return;
    }
    if (!start.drags) return;
    const target = targetAt(event.clientY);
    if (target !== null && target !== start.position) onMove(start.position, target);
  };

  const onPointerCancel = () => {
    press.current = null;
    setDrag(null);
  };

  return (
    <ol ref={list} className="std-board" aria-label="Your order, 1st at the top">
      {game.order.map((team, position) => {
        const locked = game.locked.has(team.id);
        const pinned = game.pinned.has(team.id);
        const fixed = locked || pinned;
        const clue = locked ? undefined : game.clues.get(team.id);
        const dragging = drag?.position === position;
        const up = fixed ? null : neighbour(game, position, -1);
        const down = fixed ? null : neighbour(game, position, 1);
        const rowClasses = ['std-row'];
        if (locked) rowClasses.push('std-row--right');
        if (drag && drag.over === position && drag.over !== drag.position) {
          rowClasses.push(drag.over > drag.position ? 'std-row--drop-after' : 'std-row--drop-before');
        }
        const cardClasses = ['std-card'];
        if (locked) cardClasses.push('std-card--locked');
        if (pinned) cardClasses.push('std-card--pinned');
        if (clue) cardClasses.push('std-card--clued');
        if (selected === position) cardClasses.push('std-card--selected');
        if (dragging) cardClasses.push('std-card--dragging');
        const said = [
          locked ? 'right and locked' : null,
          pinned ? 'locked by you' : null,
          clue ? `finished ${clue.dir === 'up' ? 'above' : 'below'} ${ordinal(clue.at + 1)}` : null,
        ]
          .filter(Boolean)
          .map((part) => `, ${part}`)
          .join('');
        return (
          <li
            key={position}
            data-row={position}
            ref={(element) => {
              if (element) rows.current.set(position, element);
              else rows.current.delete(position);
            }}
            className={rowClasses.join(' ')}
          >
            <span className="std-row__rank" aria-hidden="true">
              {position + 1}
            </span>
            <button
              type="button"
              className={cardClasses.join(' ')}
              style={dragging ? { transform: `translateY(${drag.dy}px)` } : undefined}
              aria-pressed={selected === position}
              aria-disabled={fixed || undefined}
              aria-label={`${ordinal(position + 1)}: ${team.name}${said}`}
              onPointerDown={(event) => onPointerDown(event, position)}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              // Pointer taps are handled on pointer up; this is the keyboard.
              onClick={(event) => event.detail === 0 && onTap(position)}
            >
              {locked ? (
                <span className="std-card__lock" aria-hidden="true">
                  {game.hinted.has(team.id) ? '💡' : '✓'}
                </span>
              ) : (
                <span className={`std-card__grip${pinned ? ' std-card__grip--off' : ''}`} aria-hidden="true">
                  ⠿
                </span>
              )}
              <TeamMembers team={team} />
              {clue ? <ClueTag clue={clue} position={position} /> : null}
            </button>
            {locked ? (
              <span className="std-pin std-pin--none" aria-hidden="true" />
            ) : (
              <button
                type="button"
                className={`std-pin${pinned ? ' std-pin--on' : ''}`}
                aria-label={`Lock ${team.name} in place`}
                aria-pressed={pinned}
                title={pinned ? 'Unlock' : 'Lock in place'}
                onClick={() => onPin(position)}
              >
                {pinned ? '🔒' : '🔓'}
              </button>
            )}
            <span className="std-row__moves">
              {fixed ? null : (
                <>
                  <button
                    type="button"
                    className="std-move"
                    aria-label={`Move ${team.name} up`}
                    disabled={up === null}
                    onClick={() => {
                      follow.current = { id: team.id, dir: -1 };
                      onNudge(position, -1);
                    }}
                  >
                    ▲
                  </button>
                  <button
                    type="button"
                    className="std-move"
                    aria-label={`Move ${team.name} down`}
                    disabled={down === null}
                    onClick={() => {
                      follow.current = { id: team.id, dir: 1 };
                      onNudge(position, 1);
                    }}
                  >
                    ▼
                  </button>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** "1st check", "💡 hint", "you: 4" — how a team on the answer list got its points. */
function fateLabel(game: SortState, team: Team, at: number): string {
  const fate = fateOf(game, team);
  if (fate.kind === 'check') return `✓ ${ordinal(fate.on)} check`;
  if (fate.kind === 'hint') return '💡 hint';
  if (at === team.placement - 1) return '✓ not checked';
  return `you: ${at + 1}`;
}

/**
 * How they really finished, once the round is over, with where you had each
 * team and what it scored: green right on the first check, lighter green on a
 * later one, yellow one off, red further.
 */
function Answer({ game }: { game: SortState }) {
  return (
    <ol className="std-board std-board--answer" aria-label="How they finished">
      {game.answer.map((team) => {
        const at = game.order.findIndex((each) => each.id === team.id);
        const distance = distanceOf(game, team);
        const fate = fateOf(game, team);
        const tone =
          fate.kind === 'check' && fate.on > 1
            ? 'later'
            : fate.kind === 'hint'
              ? 'hinted'
              : distance === 0
                ? 'right'
                : distance === 1
                  ? 'near'
                  : 'off';
        const points = pointsFor(game, team);
        return (
          <li key={team.id} className={`std-row std-row--${tone}`}>
            <span className="std-row__rank">{ordinal(team.placement)}</span>
            <div className="std-card std-card--static">
              <TeamMembers team={team} />
              <span className="std-card__was">{fateLabel(game, team, at)}</span>
            </div>
            <span className="std-row__points" aria-label={`${points} points`}>
              +{points}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ---------------------------------------------------------- head to head --

function H2HRound({
  game,
  setGame,
  challenge,
  onNext,
}: {
  game: H2HState;
  setGame: (next: H2HState) => void;
  challenge: Challenge | null;
  onNext: () => void;
}) {
  const finished = game.status === 'over';
  const right = h2hScore(game);
  const { difficulty } = game;
  const duel = useRef<HTMLDivElement>(null);

  // "Next pair" goes away once pressed, which drops keyboard focus on the
  // page; put it on the first team of the new pair instead.
  useEffect(() => {
    if (game.index > 0 && document.activeElement === document.body) duel.current?.querySelector('button')?.focus();
  }, [game.index]);

  if (finished) {
    return (
      <div className="stack std-play">
        <div className="stats">
          <Stat label="Called right" value={`${right}/${PAIRS}`} />
          <Stat label="Level" value={`${LEVEL_EMOJI[difficulty]} ${LEVEL_NAME[difficulty]}`} />
        </div>
        <ChallengeNote challenge={challenge} done />
        <Banner tone={right >= 7 ? 'success' : 'info'} title={`${right} of ${PAIRS} called right`}>
          {right === PAIRS ? 'A perfect run.' : 'Every pair below, with where both teams finished.'}
        </Banner>
        <ol className="std-pairs" aria-label="Every pair">
          {game.pairs.map((pair, index) => {
            const ok = rightSide(pair, game.picks[index]);
            const [higher, lower] = pair.a.placement < pair.b.placement ? [pair.a, pair.b] : [pair.b, pair.a];
            return (
              <li key={index} className={`std-pairs__item std-pairs__item--${ok ? 'right' : 'wrong'}`}>
                <span className="std-pairs__mark" aria-label={ok ? 'Right' : 'Wrong'}>
                  {ok ? '✓' : '✗'}
                </span>
                <div className="std-pairs__body">
                  <div className="tiny muted">{pair.event.title}</div>
                  <div className="small">
                    {higher.name} <strong>{ordinal(higher.placement)}</strong> · {lower.name}{' '}
                    <strong>{ordinal(lower.placement)}</strong>
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
        <ShareRound
          game={meta}
          lines={[`Head to Head ${LEVEL_EMOJI[difficulty]} — ${right}/${PAIRS}`, h2hRow(game)]}
          challenge={{ s: game.seed, o: { level: difficulty, mode: 'h2h' }, b: `${right}/${PAIRS}` }}
        />
        <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onNext}>
          {PAIRS} more pairs
        </button>
      </div>
    );
  }

  const pair = game.pairs[game.index];
  const done = answered(game);
  const picked = game.picks[game.index];
  const ok = done && rightSide(pair, picked);
  const [higher, lower] = pair.a.placement < pair.b.placement ? [pair.a, pair.b] : [pair.b, pair.a];

  return (
    <div className="stack std-play">
      <div className="stats">
        <Stat label="Pair" value={`${game.index + 1}/${PAIRS}`} />
        <Stat label="Right" value={right} />
      </div>
      <ChallengeNote challenge={challenge} />
      <EventHead event={pair.event} kicker={`${LEVEL_EMOJI[difficulty]} Who finished higher?`} />

      <div ref={duel} className="std-duel" role="group" aria-label="Tap the team that finished higher">
        {(['a', 'b'] as const).map((side, index) => {
          const team = pair[side];
          const classes = ['std-duel__team'];
          if (done) {
            classes.push(team === higher ? 'std-duel__team--higher' : 'std-duel__team--lower');
            if (side === picked) classes.push('std-duel__team--picked');
          }
          return (
            <Fragment key={side}>
              {index === 1 ? (
                <span className="std-duel__vs" aria-hidden="true">
                  vs
                </span>
              ) : null}
              <button
                type="button"
                className={classes.join(' ')}
                aria-disabled={done || undefined}
                aria-label={done ? `${team.name}, ${ordinal(team.placement)}` : team.name}
                onClick={() => setGame(choose(game, side))}
              >
                <TeamMembers team={team} />
                {done ? <span className="std-duel__place">{ordinal(team.placement)}</span> : null}
              </button>
            </Fragment>
          );
        })}
      </div>

      <p className="small center std-feedback" aria-live="polite" style={done ? { color: ok ? 'var(--success)' : 'var(--danger)' } : undefined}>
        {done
          ? `${ok ? '✓ Right.' : '✗ Not this time.'} ${higher.name} finished ${ordinal(higher.placement)}, ${lower.name} ${ordinal(lower.placement)}.`
          : 'Tap the team that finished higher.'}
      </p>
      {done ? (
        // Focus moves here after a tap, so Enter is the next pair on a keyboard.
        <button type="button" className="btn btn--primary btn--lg btn--block" autoFocus onClick={() => setGame(nextPair(game))}>
          {game.index === PAIRS - 1 ? 'See my score' : 'Next pair'}
        </button>
      ) : null}
    </div>
  );
}
