import { useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { PlayerSearch } from '@/components/PlayerSearch';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Hearts, OptionCard, OptionGrid, Stat } from '@/components/ui';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import { getGame } from '@/games/registry';
import { option, useChallenge } from '@/lib/challenge';
import { ordinal, plural } from '@/lib/format';
import { useBestScore } from '@/lib/storage';
import {
  bestScope,
  canHint,
  canStart,
  CHAIN_LEVELS,
  chainChallenge,
  chainLinks,
  chainRecord,
  chainStart,
  createChain,
  current,
  nameNext,
  openTeammates,
  PERFECT,
  randomStart,
  startFromChallenge,
  stuck,
  takeChainHint,
  type ChainLevel,
  type ChainState,
} from './chain';
import { LIVES, sharedEvents, type Graph } from './engine';
import { ModeSwitch, type ModeProps } from './ModeSwitch';
import { TeamMajors } from './parts';

const meta = getGame('link-up')!;

const STARTS: { id: ChainLevel; label: string; hint: string }[] = [
  { id: 'easy', label: '🟢 Easy', hint: 'A famous pro with plenty of major teammates.' },
  { id: 'medium', label: '🟡 Medium', hint: 'A known regular. Their teammates take more recall.' },
  { id: 'hard', label: '🔴 Hard', hint: 'A known regular with only a few team majors to go on.' },
  { id: 'pick', label: '🎯 Pick a player', hint: 'Start from anyone who played a team major.' },
];

/** Chains shorter than this are shown whole while playing; longer ones fold their middle away. */
const FOLD_AFTER = 7;

/**
 * Chain mode: a teammate, then a teammate of theirs, and on, never anyone
 * twice. A streak with three lives; the run ends when they run out, when the
 * player says they are stuck, when the chain reaches a player with no
 * teammate left outside it, or at a perfect chain of `PERFECT` links.
 */
export function ChainMode({ graph, people, roster, majors, onMode }: ModeProps) {
  const { challenge, clear } = useChallenge();

  /*
   * A Chain challenge link starts the friend's start player straight away. The
   * run is built in the initial state, never by an effect, so StrictMode's
   * second mount on a dev server cannot reset it.
   */
  const [initial] = useState<ChainState | null>(() => {
    const start = startFromChallenge(graph, challenge);
    return start ? createChain(start, option(challenge, 'level', CHAIN_LEVELS, 'easy')) : null;
  });
  const [level, setLevel] = useState<ChainLevel>(initial?.level ?? 'easy');
  const [picked, setPicked] = useState<string | null>(initial?.level === 'pick' ? chainStart(initial) : null);
  const [game, setGame] = useState<ChainState | null>(initial);
  const [challenged, setChallenged] = useState(initial !== null);
  const [newBest, setNewBest] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const counted = useRef(false);
  useEffect(() => {
    if (!initial || counted.current) return;
    counted.current = true;
    sendStart('link-up', false);
  }, [initial]);

  // The best for the run being played, or for the start chosen on the setup screen.
  const scope = game ? bestScope(game) : bestScope({ level, chain: [picked ?? ''] });
  const { best, submit } = useBestScore(scope);

  const nameOf = (id: string) => people.get(id)?.name ?? id;
  const pickable = useMemo(() => roster.players.filter((player) => graph.players.has(player.id)), [roster, graph]);

  useRoundRecorder('link-up', game !== null && game.status === 'done', () => ({
    title: `Link Up Chain — from ${nameOf(chainStart(game!))}, ${plural(chainLinks(game!), 'link')}`,
    data: majors.generated,
    setup: { level: game!.level, mode: 'chain', ...(challenged ? { challenge: true } : {}) },
    ...chainRecord(game!, (id) => people.get(id)?.name),
  }));

  /** Every change to the run goes through here, so the best is kept the moment it ends. */
  const update = (next: ChainState) => {
    if (game?.status === 'playing' && next.status === 'done') setNewBest(submit(chainLinks(next)));
    setGame(next);
  };

  /** A run of the player's own, from this start type. */
  const begin = (startLevel: ChainLevel, pickedId: string | null) => {
    clear();
    setChallenged(false);
    setNewBest(false);
    const start =
      startLevel === 'pick' ? pickedId : randomStart(graph, startLevel, undefined, game ? chainStart(game) : null);
    if (!start || !canStart(graph, start)) {
      setError(startLevel === 'pick' ? 'Pick a player to start from.' : 'Could not find a player to start from.');
      return;
    }
    setError(null);
    sendStart('link-up', false);
    setLevel(startLevel);
    setGame(createChain(start, startLevel));
  };

  const toSetup = () => {
    clear();
    setChallenged(false);
    setGame(null);
  };

  if (!game) {
    const ready = level !== 'pick' || picked !== null;
    return (
      <GameShell game={meta}>
        <div className="stack">
          <ModeSwitch
            value="chain"
            onChange={(next) => {
              clear();
              onMode(next);
            }}
          />
          <section className="card stack">
            <div className="card__title">Start from</div>
            <OptionGrid>
              {STARTS.map((start) => (
                <OptionCard
                  key={start.id}
                  label={start.label}
                  hint={start.hint}
                  selected={level === start.id}
                  onClick={() => setLevel(start.id)}
                />
              ))}
            </OptionGrid>
            {level === 'pick' ? (
              <PickStart
                graph={graph}
                players={pickable}
                picked={picked ? people.get(picked) : undefined}
                onPick={setPicked}
              />
            ) : null}
            {ready && best > 0 ? (
              <p className="small muted" style={{ margin: 0 }}>
                Your best {level === 'pick' ? `from ${nameOf(picked!)}` : `from a ${level === 'easy' ? 'famous pro' : 'known regular'} (${level})`}:{' '}
                <strong>{plural(best, 'link')}</strong>
              </p>
            ) : null}
          </section>
          <button
            type="button"
            className="btn btn--primary btn--lg btn--block"
            disabled={!ready}
            onClick={() => begin(level, picked)}
          >
            Start chain
          </button>
          {error ? (
            <Banner tone="danger" title="Cannot start">
              {error}
            </Banner>
          ) : null}
        </div>
      </GameShell>
    );
  }

  const finished = game.status === 'done';
  const links = chainLinks(game);

  return (
    <GameShell
      game={meta}
      toolbar={
        <button type="button" className="icon-btn" onClick={toSetup}>
          ↺ New chain
        </button>
      }
    >
      <div className="stack lu-play">
        {challenged ? <ChallengeNote challenge={challenge} done={finished} /> : null}

        <div className="stats">
          <Stat label="Links" value={`${links}/${PERFECT}`} />
          <Stat label="Lives" value={<Hearts left={Math.max(0, game.lives)} total={LIVES} />} />
          <Stat label="Best" value={Math.max(best, finished ? 0 : links)} />
        </div>

        {finished ? (
          <ChainEnd
            graph={graph}
            people={people}
            game={game}
            best={best}
            newBest={newBest}
            onAgain={() => begin(game.level, chainStart(game))}
          />
        ) : (
          <ChainPlay graph={graph} people={people} roster={roster.players} game={game} onChange={update} />
        )}
      </div>
    </GameShell>
  );
}

// ----------------------------------------------------------------- setup --

function PickStart({
  graph,
  players,
  picked,
  onPick,
}: {
  graph: Graph;
  players: readonly RosterPlayer[];
  picked: RosterPlayer | undefined;
  onPick: (id: string | null) => void;
}) {
  if (picked) {
    const mates = graph.links.get(picked.id)?.size ?? 0;
    return (
      <div className="row-between lu-pick">
        <span>
          <CountryBadge code={picked.country} name={picked.countryName} /> <strong>{picked.name}</strong>{' '}
          <span className="small muted">· {plural(mates, 'major teammate')}</span>
        </span>
        <button type="button" className="link-btn small" onClick={() => onPick(null)}>
          Change
        </button>
      </div>
    );
  }
  return (
    <PlayerSearch
      players={players}
      onPick={(player) => onPick(player.id)}
      placeholder="Start from… e.g. Peterbot"
      buttonLabel="Pick"
    />
  );
}

// ------------------------------------------------------------------- play --

function ChainPlay({
  graph,
  people,
  roster,
  game,
  onChange,
}: {
  graph: Graph;
  people: ReadonlyMap<string, RosterPlayer>;
  roster: readonly RosterPlayer[];
  game: ChainState;
  onChange: (next: ChainState) => void;
}) {
  const at = current(game);
  const atName = people.get(at)?.name ?? at;
  const feedback = chainFeedback(graph, people, game);
  const hinted = game.hint?.after === at ? people.get(game.hint.id) : undefined;

  return (
    <>
      <section className="card lu-board">
        <ChainFlow graph={graph} people={people} chain={game.chain} live />
      </section>

      <div className="stack-sm">
        <p
          className={`small center lu-feedback${feedback.tone ? ` lu-feedback--${feedback.tone}` : ''}`}
          aria-live="polite"
        >
          {feedback.text}
        </p>
        {/* Names already in the chain stay in the suggestions: naming one again is a mistake the rules count. */}
        <PlayerSearch
          players={roster}
          onPick={(player) => onChange(nameNext(graph, game, player.id))}
          placeholder={`A teammate of ${atName}…`}
          buttonLabel="Link"
          autoFocus
        />
        <div className="row lu-actions">
          <GiveUpButton label="I’m stuck" onGiveUp={() => onChange(stuck(game))} />
        </div>
      </div>

      <section className="card stack-sm lu-clues">
        <div className="card__title" style={{ marginBottom: 0 }}>
          Clues
        </div>
        <TeamMajors graph={graph} player={people.get(at)} id={at} />
        <div className="stack-sm lu-hints">
          {hinted ? (
            <p className="small lu-hint" aria-live="polite">
              <span className="lu-hint__n" aria-hidden="true">
                💡
              </span>
              <span>
                A teammate of {atName} not in your chain yet{' '}
                {hinted.country ? (
                  <>
                    is from <CountryBadge code={hinted.country} name={hinted.countryName} /> {hinted.countryName}
                  </>
                ) : (
                  'has no nationality on record'
                )}{' '}
                and starts with <strong>“{[...hinted.name][0].toUpperCase()}”</strong>.
              </span>
            </p>
          ) : game.lives > 1 ? (
            <button
              type="button"
              className="btn btn--block lu-hint-btn"
              disabled={!canHint(graph, game)}
              onClick={() => onChange(takeChainHint(graph, game))}
            >
              💡 Hint: a teammate’s country and first letter (costs a life)
            </button>
          ) : (
            <p className="tiny muted" style={{ margin: 0 }}>
              No hints on your last life.
            </p>
          )}
        </div>
      </section>
    </>
  );
}

/** The line under the board: what the last name did, or what to do next. */
function chainFeedback(
  graph: Graph,
  people: ReadonlyMap<string, RosterPlayer>,
  game: ChainState,
): { text: string; tone: 'success' | 'danger' | null } {
  const nameOf = (id: string) => people.get(id)?.name ?? id;
  const at = nameOf(current(game));
  const move = game.last;
  switch (move?.kind) {
    case 'linked': {
      const shared = sharedEvents(graph, move.after, move.id)[0];
      return {
        text: `✓ ${nameOf(move.id)} played ${shared.label} with ${nameOf(move.after)} (${ordinal(shared.placement)}). Now a teammate of ${at}.`,
        tone: 'success',
      };
    }
    case 'wrong':
      return {
        text: `✗ ${nameOf(move.id)} never played a major on a team with ${nameOf(move.after)}. You lose a life.`,
        tone: 'danger',
      };
    case 'used':
      return {
        text: `✗ ${nameOf(move.id)} is already in your chain: nobody twice. You lose a life.`,
        tone: 'danger',
      };
    case 'again':
      return {
        text: `You already tried ${nameOf(move.id)} after ${nameOf(move.after)}. No life lost.`,
        tone: null,
      };
    default:
      return { text: `Name someone who played on a team with ${at} at a major.`, tone: null };
  }
}

// ------------------------------------------------------------------ board --

/**
 * The chain as a numbered list down the page, each player with the event
 * that links them to the one before. While playing, a long chain folds its
 * middle away so the current player and the input stay near each other on a
 * phone; the end screen shows it whole.
 */
function ChainFlow({
  graph,
  people,
  chain,
  live = false,
}: {
  graph: Graph;
  people: ReadonlyMap<string, RosterPlayer>;
  chain: readonly string[];
  live?: boolean;
}) {
  const [unfolded, setUnfolded] = useState(false);
  const folded = live && !unfolded && chain.length > FOLD_AFTER ? chain.length - 5 : 0;
  const shown = chain.map((id, index) => ({ id, index })).filter(({ index }) => index === 0 || index > folded);

  return (
    <ol className="list-reset lu-flow" aria-label="Your chain">
      {shown.flatMap(({ id, index }) => {
        const player = people.get(id);
        const [best, ...more] = index > 0 ? sharedEvents(graph, chain[index - 1], id) : [];
        const now = live && index === chain.length - 1;
        return [
          index === 1 + folded && folded > 0 ? (
            <li key="fold" className="lu-flow__fold">
              <button type="button" className="link-btn tiny" onClick={() => setUnfolded(true)}>
                ⋮ {plural(folded, 'more player')} — show all
              </button>
            </li>
          ) : null,
          <li key={id} className={`lu-flow__item${now ? ' lu-flow__item--current' : ''}`}>
            <span className="lu-flow__n" aria-hidden="true">
              {index === 0 ? '▶' : index}
            </span>
            <span className="lu-flow__body">
              <span className="lu-flow__name">
                <CountryBadge code={player?.country ?? null} name={player?.countryName} /> {player?.name ?? id}
                {now ? <span className="lu-flow__tag">now</span> : null}
              </span>
              <span className="lu-flow__via">
                {index === 0
                  ? 'Start'
                  : best
                    ? `— ${best.label}, ${ordinal(best.placement)}${more.length ? ` · +${more.length} more` : ''}`
                    : '— teammates'}
              </span>
            </span>
          </li>,
        ];
      })}
    </ol>
  );
}

// -------------------------------------------------------------------- end --

/** Up to this many of the last player's open teammates are shown when a run ends with some left. */
const OPEN_SHOWN = 5;

function ChainEnd({
  graph,
  people,
  game,
  best,
  newBest,
  onAgain,
}: {
  graph: Graph;
  people: ReadonlyMap<string, RosterPlayer>;
  game: ChainState;
  best: number;
  newBest: boolean;
  onAgain: () => void;
}) {
  const nameOf = (id: string) => people.get(id)?.name ?? id;
  const links = chainLinks(game);
  const start = nameOf(chainStart(game));
  const last = current(game);
  const fame = { easy: 0, medium: 1, hard: 2 } as const;
  // Who could have come next: the famous first, so the list teaches the names a fan should know.
  const open =
    game.end === 'stuck' || game.end === 'lives'
      ? openTeammates(graph, game.chain, last)
          .sort((a, b) => fame[people.get(a)?.tier ?? 'hard'] - fame[people.get(b)?.tier ?? 'hard'])
          .slice(0, OPEN_SHOWN)
      : [];

  const title =
    game.end === 'perfect'
      ? 'Perfect chain! 🏆'
      : game.end === 'dead-end'
        ? 'Nobody left'
        : game.end === 'lives'
          ? 'Out of lives'
          : 'Chain over';
  const why =
    game.end === 'perfect'
      ? `${PERFECT} links without a break.`
      : game.end === 'dead-end'
        ? `Every teammate of ${nameOf(last)} is already in your chain, so this is as far as it goes — no life lost.`
        : '';

  // "⛓️ Chain from Peterbot — 14 links" and a link emoji per link.
  const headline = `⛓️ Chain from ${start} — ${plural(links, 'link')}${game.end === 'perfect' ? ' (perfect)' : ''}`;
  const row = `${'🔗'.repeat(links)}${game.end === 'perfect' ? '🏆' : game.end === 'dead-end' ? '🧱' : '✂️'}`;

  return (
    <div className="stack">
      <Banner tone={game.end === 'perfect' || newBest ? 'success' : game.end === 'lives' ? 'danger' : 'info'} title={title}>
        {plural(links, 'link')} from {start}. {why}
        {newBest ? ' A new best!' : best > 0 ? ` Your best: ${plural(best, 'link')}.` : ''}
        {game.hints ? ` ${plural(game.hints, 'hint')} taken.` : ''}
      </Banner>

      <section className="card lu-board">
        <div className="card__title">Your chain</div>
        <ChainFlow graph={graph} people={people} chain={game.chain} />
      </section>

      {open.length ? (
        <section className="card stack-sm">
          <div className="card__title" style={{ marginBottom: 0 }}>
            You could have named
          </div>
          <ul className="list-reset stack-sm small">
            {open.map((id) => {
              const player = people.get(id);
              const shared = sharedEvents(graph, last, id)[0];
              return (
                <li key={id}>
                  <CountryBadge code={player?.country ?? null} name={player?.countryName} />{' '}
                  <strong>{player?.name ?? id}</strong>{' '}
                  <span className="muted">
                    — {shared.label}, {ordinal(shared.placement)}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      <ShareRound game={meta} lines={[headline, row]} challenge={{ ...chainChallenge(game), b: plural(links, 'link') }} />
      <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onAgain}>
        Play again
      </button>
    </div>
  );
}
