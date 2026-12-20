import { useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Hearts, Stat } from '@/components/ui';
import type { Majors } from '@/data/liquipedia/majors';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { useMajors } from '@/data/liquipedia/useMajors';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame } from '@/games/registry';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { ordinal, plural } from '@/lib/format';
import {
  bestPath,
  createGame,
  endOf,
  generatePuzzle,
  giveUp,
  HINTS,
  hintLevel,
  hintsUsed,
  hintTarget,
  LIVES,
  linksUsed,
  maskName,
  name,
  parseKey,
  puzzleFor,
  puzzleKey,
  record as roundRecord,
  sharedEvents,
  stars,
  takeHint,
  teammateGraph,
  undo,
  type Difficulty,
  type GameState,
  type Graph,
  type Puzzle,
} from './engine';
import { ChainMode } from './ChainMode';
import { ModeSwitch, type LinkUpMode, type ModeProps } from './ModeSwitch';
import { TeamMajors } from './parts';
import './link-up.css';

const meta = getGame('link-up')!;

const LEVEL_IDS = ['easy', 'medium', 'hard'] as const;

const DIFFICULTIES: LevelOption<Difficulty>[] = [
  { id: 'easy', label: '🟢 Easy', hint: 'Two famous pros, one player between them.' },
  { id: 'medium', label: '🟡 Medium', hint: 'Known names, one or two players between them.' },
  { id: 'hard', label: '🔴 Hard', hint: 'Two famous pros, two or three known names between them.' },
];

/**
 * The friend's puzzle from a challenge link, or null when there is none this
 * data can rebuild. Links from before Chain mode carry no mode: they are this one.
 */
function challengedPuzzle(graph: Graph, challenge: Challenge | null): Puzzle | null {
  if (challenge?.o?.mode === 'chain') return null;
  const ends = challenge ? parseKey(challenge.s) : null;
  if (!ends) return null;
  return puzzleFor(graph, ends[0], ends[1], option(challenge, 'level', LEVEL_IDS, 'easy'));
}

export default function LinkUpGame() {
  const { roster, error: rosterError } = useRoster();
  const { majors, error: majorsError } = useMajors();

  return (
    <LiquipediaGate error={rosterError ?? majorsError} ready={Boolean(roster && majors)}>
      {roster && majors ? <Game roster={roster} majors={majors} /> : null}
    </LiquipediaGate>
  );
}

function Game({ roster, majors }: { roster: Roster; majors: Majors }) {
  const graph = useMemo(() => teammateGraph(majors, roster), [majors, roster]);
  const people = useMemo(() => new Map(roster.players.map((player) => [player.id, player])), [roster]);
  const { challenge } = useChallenge();
  // A Chain challenge opens on Chain; anything else, older links included, on Connect.
  const [mode, setMode] = useState<LinkUpMode>(() => (challenge?.o?.mode === 'chain' ? 'chain' : 'connect'));

  return mode === 'chain' ? (
    <ChainMode graph={graph} people={people} roster={roster} majors={majors} onMode={setMode} />
  ) : (
    <ConnectMode graph={graph} people={people} roster={roster} majors={majors} onMode={setMode} />
  );
}

function ConnectMode({ graph, people, roster, majors, onMode }: ModeProps) {
  const { challenge, clear } = useChallenge();

  /*
   * A challenge link skips the setup and deals the friend's puzzle. It is the
   * initial state rather than something an effect sets, and no effect here
   * ever clears the game: StrictMode runs mount effects twice on a dev server,
   * and an effect that reset the board would wipe the challenge it just dealt.
   */
  const [initial] = useState(() => challengedPuzzle(graph, challenge));
  const [difficulty, setDifficulty] = useState<Difficulty>(initial?.difficulty ?? 'easy');
  const [game, setGame] = useState<GameState | null>(() => (initial ? createGame(initial) : null));
  const [challenged, setChallenged] = useState(initial !== null);
  const [error, setError] = useState<string | null>(null);

  // Counted once, however many times StrictMode mounts the effect.
  const counted = useRef(false);
  useEffect(() => {
    if (!initial || counted.current) return;
    counted.current = true;
    sendStart('link-up', false);
  }, [initial]);

  const nameOf = (id: string) => people.get(id)?.name ?? id;

  useRoundRecorder('link-up', game !== null && game.status !== 'playing', () => ({
    title: `Link Up — ${nameOf(game!.puzzle.from)} → ${nameOf(game!.puzzle.to)}`,
    data: majors.generated,
    setup: challenged ? { level: game!.puzzle.difficulty, challenge: true } : { level: game!.puzzle.difficulty },
    ...roundRecord(game!, (id) => people.get(id)?.name),
  }));

  /** A puzzle of the player's own, at the chosen level. */
  const start = () => {
    clear();
    setChallenged(false);
    const puzzle = generatePuzzle(graph, difficulty, undefined, game ? puzzleKey(game.puzzle) : null);
    if (!puzzle) {
      setError('Could not find two players to link at this level.');
      return;
    }
    setError(null);
    sendStart('link-up', false);
    setGame(createGame(puzzle));
  };

  const toSetup = () => {
    clear();
    setChallenged(false);
    setGame(null);
  };

  if (!game) {
    return (
      <GameShell game={meta}>
        <div className="stack">
          <ModeSwitch
            value="connect"
            onChange={(next) => {
              clear();
              onMode(next);
            }}
          />
          <LevelSetup
            pools={null}
            event={null}
            levels={DIFFICULTIES}
            value={difficulty}
            onChange={setDifficulty}
            onStart={start}
            startLabel="New puzzle"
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

  const { puzzle } = game;
  const finished = game.status !== 'playing';

  return (
    <GameShell
      game={meta}
      toolbar={
        <button type="button" className="icon-btn" onClick={toSetup}>
          ↺ New puzzle
        </button>
      }
    >
      <div className="stack lu-play">
        {challenged ? <ChallengeNote challenge={challenge} done={finished} /> : null}

        <div className="stats">
          <Stat label="Par" value={puzzle.par} />
          <Stat label="Links" value={linksUsed(game)} />
          <Stat label="Lives" value={<Hearts left={Math.max(0, game.lives)} total={LIVES} />} />
        </div>

        <p className="small muted center lu-goal">
          Link <strong>{nameOf(puzzle.from)}</strong> to <strong>{nameOf(puzzle.to)}</strong> through players
          who were on their team at a major.
        </p>

        {finished ? (
          <End graph={graph} people={people} game={game} onNext={start} />
        ) : (
          <Play graph={graph} people={people} roster={roster} game={game} onChange={setGame} />
        )}
      </div>
    </GameShell>
  );
}

// ------------------------------------------------------------------- play --

function Play({
  graph,
  people,
  roster,
  game,
  onChange,
}: {
  graph: Graph;
  people: ReadonlyMap<string, RosterPlayer>;
  roster: Roster;
  game: GameState;
  onChange: (next: GameState) => void;
}) {
  const end = endOf(game);
  const endName = people.get(end)?.name ?? end;
  const inChain = useMemo(() => new Set(game.chain), [game.chain]);
  const feedback = feedbackFor(graph, people, game);

  return (
    <>
      <section className="card lu-board">
        <Chain graph={graph} people={people} chain={game.chain} to={game.puzzle.to} label="Your chain" live />
      </section>

      <div className="stack-sm">
        <p
          className={`small center lu-feedback${feedback.tone ? ` lu-feedback--${feedback.tone}` : ''}`}
          aria-live="polite"
        >
          {feedback.text}
        </p>
        <PlayerSearch
          players={roster.players}
          exclude={inChain}
          onPick={(player) => onChange(name(graph, game, player.id))}
          placeholder={`A teammate of ${endName}…`}
          buttonLabel="Link"
          autoFocus
        />
        <div className="row lu-actions">
          <button
            type="button"
            className="icon-btn"
            disabled={game.chain.length < 2}
            onClick={() => onChange(undo(game))}
          >
            ↶ Undo last link
          </button>
          <GiveUpButton onGiveUp={() => onChange(giveUp(game))} />
        </div>
      </div>

      <Clues graph={graph} people={people} game={game} onHint={() => onChange(takeHint(graph, game))} />
    </>
  );
}

/** The line under the board: what the last name did, or what to do next. */
function feedbackFor(
  graph: Graph,
  people: ReadonlyMap<string, RosterPlayer>,
  game: GameState,
): { text: string; tone: 'success' | 'danger' | null } {
  const nameOf = (id: string) => people.get(id)?.name ?? id;
  const end = nameOf(endOf(game));
  const move = game.last;
  switch (move?.kind) {
    case 'linked': {
      const shared = sharedEvents(graph, move.after, move.id)[0];
      return {
        text: `✓ ${nameOf(move.id)} played ${shared.label} with ${nameOf(move.after)} (${ordinal(shared.placement)}). Now a teammate of ${end}.`,
        tone: 'success',
      };
    }
    case 'wrong':
      return {
        text: `✗ ${nameOf(move.id)} was never on a team with ${nameOf(move.after)} at a major. You lose a life.`,
        tone: 'danger',
      };
    case 'again':
      return { text: `You already tried ${nameOf(move.id)} after ${nameOf(move.after)}. No life lost.`, tone: null };
    case 'in-chain':
      return { text: `${nameOf(move.id)} is already in your chain.`, tone: null };
    case 'undo':
      return { text: `Took ${nameOf(move.id)} off. Name a teammate of ${end}.`, tone: null };
    default:
      return { text: `Name someone who played on a team with ${end}.`, tone: null };
  }
}

// ------------------------------------------------------------------ clues --

/**
 * Help, in two kinds. Free: where each end of the gap played on a team, so a
 * fan can think "who was his duo at that final?". Paid, a star each: three
 * hints about the next player on a shortest chain from the last player — the
 * country and the event they shared, the first letter and length, the name.
 */
function Clues({
  graph,
  people,
  game,
  onHint,
}: {
  graph: Graph;
  people: ReadonlyMap<string, RosterPlayer>;
  game: GameState;
  onHint: () => void;
}) {
  const end = endOf(game);
  const level = hintLevel(game);
  const target = hintTarget(graph, game);
  const player = target ? people.get(target) : undefined;
  const shared = target ? sharedEvents(graph, end, target)[0] : undefined;
  const endName = people.get(end)?.name ?? end;
  const used = hintsUsed(game);

  return (
    <section className="card stack lu-clues">
      <div className="stack-sm">
        <div className="card__title" style={{ marginBottom: 0 }}>
          Clues
        </div>
        {[end, game.puzzle.to].map((id) => (
          <TeamMajors key={id} graph={graph} player={people.get(id)} id={id} />
        ))}
      </div>

      <div className="stack-sm lu-hints">
        <div className="row-between">
          <span className="bold small">Hints</span>
          <span className="tiny muted">
            {used ? `${plural(used, 'hint')} taken · ` : ''}each costs a star
          </span>
        </div>
        {!player || !shared ? (
          <p className="small muted" style={{ margin: 0 }}>
            Every way on from {endName} goes back through your chain. Undo a link to find another.
          </p>
        ) : (
          <>
            {level >= 1 ? (
              <p className="small lu-hint">
                <span className="lu-hint__n" aria-hidden="true">
                  1
                </span>
                <span>
                  The next player on a shortest chain{' '}
                  {player.country ? (
                    <>
                      is from <CountryBadge code={player.country} name={player.countryName} /> {player.countryName}
                    </>
                  ) : (
                    'has no nationality on record'
                  )}
                  , and played {shared.label} with {endName} ({ordinal(shared.placement)}).
                </span>
              </p>
            ) : null}
            {level >= 2 ? (
              <p className="small lu-hint">
                <span className="lu-hint__n" aria-hidden="true">
                  2
                </span>
                <span>
                  <Mask handle={player.name} />{' '}
                  <span className="muted">({plural([...player.name].length, 'character')})</span>
                </span>
              </p>
            ) : null}
            {level >= 3 ? (
              <p className="small lu-hint">
                <span className="lu-hint__n" aria-hidden="true">
                  3
                </span>
                <span>
                  It’s <CountryBadge code={player.country} name={player.countryName} /> <strong>{player.name}</strong>
                  . Name them to link.
                </span>
              </p>
            ) : null}
            {level < HINTS.length ? (
              <button type="button" className="btn btn--block lu-hint-btn" onClick={onHint}>
                💡 Hint {level + 1} of {HINTS.length}: {HINTS[level]}
              </button>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}

/** "T _ _ _ _ _" as letter boxes, read out as the first letter and the length. */
function Mask({ handle }: { handle: string }) {
  const cells = maskName(handle);
  return (
    <span className="lu-mask" role="img" aria-label={`Starts with ${cells[0]}, ${plural(cells.length, 'character')}`}>
      {cells.map((cell, index) => (
        <span
          key={index}
          className={`lu-mask__cell${cell === ' ' ? ' lu-mask__cell--space' : ''}`}
          aria-hidden="true"
        >
          {cell === '_' ? '' : cell}
        </span>
      ))}
    </span>
  );
}

// ------------------------------------------------------------------ board --

/**
 * A chain top to bottom: player cards joined by lines, each line captioned
 * with the event the two played together (their best finish when there were
 * several). Until it closes, a dashed gap stands between the last player and
 * the far end. Vertical everywhere: it is the shape a phone has room for, and
 * a chain of five reads as well down a page as across one.
 */
function Chain({
  graph,
  people,
  chain,
  to,
  label,
  live = false,
  missed = false,
}: {
  graph: Graph;
  people: ReadonlyMap<string, RosterPlayer>;
  chain: readonly string[];
  to: string;
  label: string;
  /** Being played: the last player is the one to find a teammate for. */
  live?: boolean;
  /** The round ended with the gap still open. */
  missed?: boolean;
}) {
  const closed = chain[chain.length - 1] === to;
  return (
    <ol className="list-reset lu-chain" aria-label={label}>
      {chain.map((id, index) => {
        const role = index === 0 ? 'Start' : id === to ? 'Target' : null;
        const state = closed && id === to ? 'reached' : live && index === chain.length - 1 ? 'current' : null;
        return (
          <li key={id} className="lu-step">
            {index > 0 ? <LinkLine graph={graph} a={chain[index - 1]} b={id} /> : null}
            <PlayerCard player={people.get(id)} id={id} role={role} state={state} />
          </li>
        );
      })}
      {closed ? null : (
        <li className="lu-step">
          <div className="lu-link lu-link--gap">
            <span className="lu-link__line" aria-hidden="true" />
            <span className="lu-link__caption">{missed ? 'not linked' : 'not linked yet'}</span>
            <span className="lu-link__line" aria-hidden="true" />
          </div>
          <PlayerCard player={people.get(to)} id={to} role="Target" state={missed ? 'missed' : null} />
        </li>
      )}
    </ol>
  );
}

function LinkLine({ graph, a, b }: { graph: Graph; a: string; b: string }) {
  const [best, ...more] = sharedEvents(graph, a, b);
  return (
    <div className="lu-link">
      <span className="lu-link__line" aria-hidden="true" />
      <span className="lu-link__caption">
        {best ? `${best.label} · ${ordinal(best.placement)}` : 'teammates'}
        {more.length ? <span className="lu-link__more"> +{more.length} more</span> : null}
      </span>
      <span className="lu-link__line" aria-hidden="true" />
    </div>
  );
}

function PlayerCard({
  player,
  id,
  role,
  state,
}: {
  player: RosterPlayer | undefined;
  id: string;
  role: string | null;
  state: 'current' | 'reached' | 'missed' | null;
}) {
  return (
    <div className={`lu-player${role ? ' lu-player--end' : ''}${state ? ` lu-player--${state}` : ''}`}>
      {role ? <span className="lu-player__role">{role}</span> : null}
      <span className="lu-player__name">
        <CountryBadge code={player?.country ?? null} name={player?.countryName} /> {player?.name ?? id}
      </span>
    </div>
  );
}

// -------------------------------------------------------------------- end --

function End({
  graph,
  people,
  game,
  onNext,
}: {
  graph: Graph;
  people: ReadonlyMap<string, RosterPlayer>;
  game: GameState;
  onNext: () => void;
}) {
  const { puzzle } = game;
  const won = game.status === 'won';
  const used = linksUsed(game);
  const hints = hintsUsed(game);
  const score = stars(game);
  const shortest = bestPath(graph, puzzle.from, puzzle.to) ?? [];
  const same = won && shortest.join('|') === game.chain.join('|');
  const nameOf = (id: string) => people.get(id)?.name ?? id;
  const ends = `${nameOf(puzzle.from)} → ${nameOf(puzzle.to)}`;

  // "Link Up — Bugha → Mongraal in 3 links (par 2) ⭐⭐" and 🟦🔗🟦🔗🟦🔗🟦.
  const result = won ? `${plural(used, 'link')} (par ${puzzle.par}) ${'⭐'.repeat(score)}` : 'no chain';
  const headline = won ? `Link Up — ${ends} in ${result}` : `Link Up — ${ends} (par ${puzzle.par}): no chain`;
  const squares = game.chain.map(() => '🟦').join('🔗');
  const row = won ? squares : `${squares} ✂️ 🟥`;

  return (
    <div className="stack">
      <Banner
        tone={won ? 'success' : 'danger'}
        title={won ? `Linked! ${'⭐'.repeat(score)}` : game.gaveUp ? 'Gave up' : 'Out of lives'}
      >
        {won
          ? `${plural(used, 'link')}, par ${puzzle.par}${used === puzzle.par ? ' — no chain is shorter' : ''}.${hints ? ` ${plural(hints, 'hint')} taken.` : ''}`
          : `${nameOf(puzzle.to)} was ${plural(puzzle.par, 'link')} from ${nameOf(puzzle.from)}. A shortest chain is below.`}
      </Banner>

      <div className="lu-compare">
        <section className="card lu-board">
          <div className="card__title">Your chain</div>
          <Chain graph={graph} people={people} chain={game.chain} to={puzzle.to} label="Your chain" missed={!won} />
        </section>
        {same || shortest.length === 0 ? null : (
          <section className="card lu-board">
            <div className="card__title">{won && used === puzzle.par ? 'Another shortest chain' : 'A shortest chain'}</div>
            <Chain graph={graph} people={people} chain={shortest} to={puzzle.to} label="A shortest chain" />
          </section>
        )}
      </div>

      <ShareRound
        game={meta}
        lines={[headline, row]}
        challenge={{ s: puzzleKey(puzzle), o: { level: puzzle.difficulty }, b: result }}
      />
      <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onNext}>
        New puzzle
      </button>
    </div>
  );
}
