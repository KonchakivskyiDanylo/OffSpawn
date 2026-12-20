import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Hearts, OptionCard, OptionGrid, Stat } from '@/components/ui';
import type { Majors } from '@/data/liquipedia/majors';
import type { Roster } from '@/data/liquipedia/roster';
import { useMajors } from '@/data/liquipedia/useMajors';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame } from '@/games/registry';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { plural } from '@/lib/format';
import {
  buildIndex,
  canHint,
  createGame,
  dealBoard,
  eventsFor,
  giveUp,
  LEVEL_IDS,
  LEVELS,
  listNames,
  MIN_EVENTS,
  MODE_CHOICES,
  MODE_IDS,
  MODES,
  modesFor,
  newSeed,
  placeLabel,
  record as roundRecord,
  scoreText,
  shapeOf,
  shareLines,
  takeHint,
  teamsInWords,
  tileOf,
  tryGroup,
  unplaced,
  type Board,
  type GameState,
  type Index,
  type Level,
  type ModeChoice,
  type Team,
  type Tile,
} from './engine';
import './duo-match.css';

const meta = getGame('duo-match')!;

const LEVEL_OPTIONS: LevelOption<Level>[] = [
  {
    id: 'easy',
    label: '🟢 Easy',
    hint: `The World Cup, the Globals and EU / NA finals. Top ${LEVELS.easy.depth}, names you know. ${LEVELS.easy.lives} lives, free hint.`,
  },
  {
    id: 'medium',
    label: '🟡 Medium',
    hint: `EU, NA and Brazil finals, top ${LEVELS.medium.depth}. ${LEVELS.medium.lives} lives.`,
  },
  {
    id: 'hard',
    label: '🔴 Hard',
    hint: `Any region, top ${LEVELS.hard.depth}. ${LEVELS.hard.lives} lives.`,
  },
];

/** Recent events, so "Next tournament" does not deal the one just played. */
const RECENT = 8;

/** How long a wrong group stays red before the tiles settle. */
const FLASH_MS = 700;

/** Numbers as the feedback lines say them: "three of those four". */
const WORDS = ['none', 'one', 'two', 'three', 'four'];

export default function DuoMatchGame() {
  const { roster, error: rosterError } = useRoster();
  const { majors, error: majorsError } = useMajors();
  return (
    <LiquipediaGate error={rosterError ?? majorsError} ready={Boolean(roster && majors)}>
      {roster && majors ? <Game roster={roster} majors={majors} /> : null}
    </LiquipediaGate>
  );
}

/**
 * The board a challenge link asks for, or null when the link is not one this
 * data can deal. Links from before trios and squads carry no mode: they are duos.
 */
function challengedBoard(challenge: Challenge | null, index: Index): Board | null {
  if (!challenge) return null;
  const seed = challenge.o?.seed;
  if (typeof seed !== 'string' || !seed) return null;
  const level = option(challenge, 'level', LEVEL_IDS, 'easy');
  const mode = option(challenge, 'mode', MODE_IDS, 'duos');
  return dealBoard(index, level, mode, seed, challenge.s);
}

function Game({ roster, majors }: { roster: Roster; majors: Majors }) {
  const index = useMemo(() => buildIndex(majors, roster), [majors, roster]);
  const { challenge, clear } = useChallenge();

  /*
   * A friend's link skips the setup and deals their board straight away. Read
   * once, on the first render: the challenge stays in the address until the
   * player moves on, and a re-render must not deal it again.
   */
  const [opened] = useState(() => {
    const board = challengedBoard(challenge, index);
    return board ? { board, challenge: challenge! } : null;
  });
  const [challenged, setChallenged] = useState<Challenge | null>(opened?.challenge ?? null);
  const [level, setLevel] = useState<Level>(opened?.board.level ?? 'easy');
  // After a friend's trio board, "Next tournament" deals trios too.
  const [choice, setChoice] = useState<ModeChoice>(opened?.board.event.mode ?? 'any');
  const [game, setGame] = useState<GameState | null>(() => (opened ? createGame(opened.board) : null));
  const [error, setError] = useState<string | null>(null);
  const recent = useRef<string[]>(opened ? [opened.board.event.name] : []);

  const offered = useMemo(() => modesFor(index, level), [index, level]);
  /** The choice in force: a team size the level no longer offers falls back to Any. */
  const mode: ModeChoice = choice === 'any' || offered.includes(choice) ? choice : 'any';

  const startSent = useRef(false);
  useEffect(() => {
    // The challenged round started on the first render, with no Start press to send it.
    if (opened && !startSent.current) {
      startSent.current = true;
      sendStart('duo-match', false);
    }
  }, [opened]);

  useRoundRecorder('duo-match', game !== null && game.status !== 'playing', () => ({
    title: `Team Match — ${shapeOf(game!.board).label} · ${game!.board.event.title}`,
    data: majors.generated,
    setup: challenged ? { level: game!.board.level, mode, challenge: true } : { level: game!.board.level, mode },
    ...roundRecord(game!),
  }));

  /** A board of the player's own: Start, Next tournament. */
  const start = useCallback(
    (at: Level, as: ModeChoice) => {
      const board = dealBoard(index, at, as, newSeed(), null, recent.current);
      if (!board) {
        setError('Could not find a tournament to deal at this level.');
        return;
      }
      clear();
      setChallenged(null);
      setError(null);
      recent.current = [board.event.name, ...recent.current].slice(0, RECENT);
      sendStart('duo-match', false);
      setGame(createGame(board));
    },
    [index, clear],
  );

  if (!game) {
    return (
      <GameShell game={meta} dataNote={<RosterNote />}>
        <div className="stack">
          <LevelSetup
            pools={null}
            event={null}
            levels={LEVEL_OPTIONS}
            value={level}
            onChange={setLevel}
            extra={<ModePicker index={index} level={level} offered={offered} value={mode} onChange={setChoice} />}
            onStart={() => start(level, mode)}
            startLabel="Deal a tournament"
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
        <button
          type="button"
          className="icon-btn"
          onClick={() => {
            clear();
            setChallenged(null);
            setGame(null);
          }}
        >
          ↺ New game
        </button>
      }
    >
      <Play
        key={`${game.board.event.name}:${game.board.seed}`}
        game={game}
        setGame={setGame}
        challenge={challenged}
        onNext={() => start(game.board.level, mode)}
      />
    </GameShell>
  );
}

/**
 * Team size, beside the level. A size with too few events at this level is
 * shown but cannot be picked, saying why, so the choice does not vanish when
 * the level changes.
 */
function ModePicker({
  index,
  level,
  offered,
  value,
  onChange,
}: {
  index: Index;
  level: Level;
  offered: readonly string[];
  value: ModeChoice;
  onChange: (next: ModeChoice) => void;
}) {
  return (
    <section className="card stack">
      <div className="card__title">Team size</div>
      <OptionGrid>
        {MODE_CHOICES.map((id) => {
          const count = eventsFor(index, level, id).length;
          const open = id === 'any' || offered.includes(id);
          const label =
            id === 'any' ? (
              <>
                <span aria-hidden="true">🎲</span> Any (random)
              </>
            ) : (
              <>
                <span aria-hidden="true">{MODES[id].icon}</span> {MODES[id].label}
              </>
            );
          const hint =
            id === 'any'
              ? `A random tournament: duos, trios or squads. ${plural(count, 'event')}.`
              : open
                ? `${teamsInWords(id)}, ${MODES[id].teams * MODES[id].size} players. ${plural(count, 'event')}.`
                : `Only ${plural(count, 'event')} at this level (needs ${MIN_EVENTS}).`;
          return (
            <OptionCard
              key={id}
              label={label}
              hint={hint}
              selected={value === id}
              disabled={!open}
              onClick={() => onChange(id)}
            />
          );
        })}
      </OptionGrid>
    </section>
  );
}

function Play({
  game,
  setGame,
  challenge,
  onNext,
}: {
  game: GameState;
  setGame: (next: GameState) => void;
  challenge: Challenge | null;
  onNext: () => void;
}) {
  const { board } = game;
  const { event } = board;
  const shape = shapeOf(board);
  const { size, team } = shape;
  const duos = event.mode === 'duos';
  /** The players picked so far, in the order tapped. */
  const [selected, setSelected] = useState<string[]>([]);
  const [feedback, setFeedback] = useState<string | null>(null);
  /** The tiles of a wrong group, red for a moment. */
  const [flash, setFlash] = useState<string[] | null>(null);
  /** The team just found, so its row can light up as it lands. */
  const [landed, setLanded] = useState<number | null>(null);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flash]);

  const finished = game.status !== 'playing';
  const level = LEVELS[board.level];
  const name = (id: string) => tileOf(board, id)?.name ?? id;
  const names = (ids: readonly string[]) => listNames(ids.map(name));

  const tap = (id: string) => {
    if (finished) return;
    if (selected.includes(id)) {
      setSelected(selected.filter((other) => other !== id));
      return;
    }
    const picked = [...selected, id];
    setFeedback(null);
    if (picked.length < size) {
      setSelected(picked);
      return;
    }
    const { state, result, close } = tryGroup(game, picked);
    setSelected([]);
    if (result === 'right') {
      const index = state.found[game.found.length];
      setLanded(index);
      const found = board.teams[index];
      // A win says so in its banner; the line would only repeat it.
      setFeedback(
        state.status === 'won' ? null : `✓ ${names(found.players.map((p) => p.id))} finished ${placeLabel(found)}.`,
      );
    } else if (result === 'wrong') {
      setFlash(picked);
      setFeedback(
        duos
          ? `✗ ${names(picked)} did not play this one together.`
          : close
            ? `✗ One away: ${WORDS[size - 1]} of those ${WORDS[size]} played together.`
            : `✗ Those ${WORDS[size]} were not a ${team}.`,
      );
    } else if (result === 'repeat') {
      setFeedback(
        `You already tried ${duos ? names(picked) : `those ${WORDS[size]}`}${close ? ' (one away)' : ''}. No life lost.`,
      );
    }
    setGame(state);
  };

  const onHint = () => {
    const next = takeHint(game, selected[selected.length - 1] ?? null);
    if (next === game || !next.hint) return;
    const teammate = tileOf(board, next.hint.teammate)!;
    const from = teammate.countryName ?? teammate.country;
    setGame(next);
    setFeedback(
      duos
        ? `💡 ${name(next.hint.player)}'s partner is from ${from}.`
        : `💡 One of ${name(next.hint.player)}'s teammates is from ${from}.`,
    );
  };

  const open = unplaced(game);
  const foundTeams = [...game.found].sort((a, b) => a - b);
  const hintCost = level.hintCost;
  const last = selected[selected.length - 1];

  const prompt =
    selected.length === 0
      ? duos
        ? 'Tap two players who played this one as a duo.'
        : `Tap the ${WORDS[size]} players of one ${team}.`
      : duos
        ? `Now tap ${name(last)}'s partner.`
        : `${selected.length} of ${size} picked. Tap ${WORDS[size - selected.length]} more.`;

  return (
    <div className="stack dm-play">
      <div className="stats">
        <Stat label="Found" value={`${game.found.length}/${shape.teams}`} />
        <Stat
          label={level.lives === 1 ? 'Life' : 'Lives'}
          value={<Hearts left={Math.max(0, game.lives)} total={level.lives} />}
        />
        <Stat label="Mistakes" value={game.mistakes} />
      </div>

      <section className="card dm-head">
        <span className="dm-head__kind">
          {shape.label} · {event.kind === 'lan' ? 'Major LAN' : 'FNCS grand final · online'}
        </span>
        <h2 className="dm-head__title">{event.title}</h2>
        <p className="small muted dm-head__sub">
          {event.year}
          {event.region ? ` · ${event.region}` : ''} · {teamsInWords(event.mode)} from the top {level.depth}
        </p>
      </section>

      <ChallengeNote challenge={challenge} done={finished} />

      {finished ? (
        <>
          {/* The group that cost the last life, so the round does not end on a silent board. */}
          {game.status === 'lost' && !game.gaveUp && feedback ? (
            <p className="small center muted dm-feedback">{feedback}</p>
          ) : null}
          <Answer game={game} />
        </>
      ) : (
        <>
          {foundTeams.length > 0 ? (
            <section className="stack-sm" aria-label={`Found ${team}s`}>
              <div className="field-label">Found {team}s</div>
              <ol className="dm-duos">
                {foundTeams.map((index) => (
                  <TeamRow key={index} team={board.teams[index]} tone="found" fresh={landed === index} />
                ))}
              </ol>
            </section>
          ) : null}

          <div className={`dm-grid dm-grid--${event.mode}`} role="group" aria-label="Players still to place">
            {open.map((tile) => (
              <TileButton
                key={tile.id}
                tile={tile}
                selected={selected.includes(tile.id)}
                wrong={flash?.includes(tile.id) ?? false}
                hint={game.hint?.player === tile.id ? tileOf(board, game.hint.teammate) ?? null : null}
                hintLabel={duos ? 'partner' : 'teammate'}
                onTap={() => tap(tile.id)}
              />
            ))}
          </div>

          <p className="small center muted dm-feedback" aria-live="polite">
            {feedback ?? prompt}
          </p>

          <div className="row dm-actions">
            {selected.length > 0 && !duos ? (
              <button type="button" className="btn" onClick={() => setSelected([])}>
                Clear
              </button>
            ) : null}
            <button type="button" className="btn" disabled={!canHint(game)} onClick={onHint}>
              💡{' '}
              {game.hints > 0
                ? 'Hint used'
                : `${duos ? 'Partner’s flag' : 'A teammate’s flag'}${hintCost > 0 ? ' (costs a life)' : ' (free)'}`}
            </button>
            <GiveUpButton
              onGiveUp={() => {
                setSelected([]);
                setGame(giveUp(game));
              }}
            />
          </div>
          {game.hints === 0 ? (
            <p className="tiny faint center" style={{ margin: 0 }}>
              {hintCost > 0 && game.lives <= hintCost
                ? 'No hint on your last life.'
                : 'One hint a round. Select a player first to ask about them.'}
            </p>
          ) : null}
        </>
      )}

      {finished ? (
        <div className="stack">
          <Banner
            tone={game.status === 'won' ? 'success' : 'danger'}
            title={
              game.status === 'won' ? `All ${teamsInWords(event.mode)} found!` : game.gaveUp ? 'Gave up' : 'Out of lives'
            }
          >
            {game.status === 'won'
              ? `${game.mistakes === 0 ? 'No mistakes' : plural(game.mistakes, 'mistake')}${game.hints ? ', one hint' : ''}.`
              : `${game.found.length} of ${shape.teams} found. The red ones above are the ${team}s you missed.`}
          </Banner>
          <ShareRound
            game={meta}
            lines={shareLines(game)}
            challenge={{
              s: event.name,
              o: { level: board.level, seed: board.seed, mode: event.mode },
              b: scoreText(game),
            }}
          />
          <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onNext}>
            Next tournament
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** One player on the grid: a button, tapped to pick up and tapped again to put down. */
function TileButton({
  tile,
  selected,
  wrong,
  hint,
  hintLabel,
  onTap,
}: {
  tile: Tile;
  selected: boolean;
  wrong: boolean;
  /** The teammate whose flag the hint shows, on the hinted tile only. */
  hint: Tile | null;
  hintLabel: string;
  onTap: () => void;
}) {
  const classes = ['dm-tile'];
  if (selected) classes.push('dm-tile--selected');
  if (wrong) classes.push('dm-tile--wrong');
  if (hint) classes.push('dm-tile--hinted');
  return (
    <button
      type="button"
      className={classes.join(' ')}
      aria-pressed={selected}
      aria-label={`${tile.name}${tile.countryName ? `, ${tile.countryName}` : ''}${hint ? `, ${hintLabel} from ${hint.countryName ?? hint.country}` : ''}`}
      onClick={onTap}
    >
      <span className="dm-tile__flag">
        <CountryBadge code={tile.country} name={tile.countryName} />
      </span>
      <span className="dm-tile__name">{tile.name}</span>
      {hint ? (
        <span className="dm-tile__hint">
          {hintLabel}: <CountryBadge code={hint.country} name={hint.countryName} />
        </span>
      ) : null}
    </button>
  );
}

/** A team as a results row: its finish, then its players. */
function TeamRow({ team, tone, fresh = false }: { team: Team; tone: 'found' | 'missed'; fresh?: boolean }) {
  // "&" between a duo; a trio or squad reads better as a list.
  const joiner = team.players.length === 2 ? '&' : '·';
  return (
    <li className={`dm-duo dm-duo--${tone}${fresh ? ' dm-duo--fresh' : ''}`}>
      <span className="dm-duo__place">{placeLabel(team)}</span>
      <span className="dm-duo__players">
        {team.players.map((player, index) => (
          <span key={player.id} className="dm-duo__player">
            {index > 0 ? (
              <span className="dm-duo__and" aria-hidden="true">
                {joiner}{' '}
              </span>
            ) : null}
            <CountryBadge code={player.country} name={player.countryName} /> {player.name}
          </span>
        ))}
      </span>
      <span className="dm-sr">{tone === 'found' ? ', found' : ', missed'}</span>
    </li>
  );
}

/** Every team once the round is over, best finish first: green found, red missed. */
function Answer({ game }: { game: GameState }) {
  const title = `The ${teamsInWords(game.board.event.mode)}`;
  return (
    <section className="stack-sm" aria-label={title}>
      <div className="field-label">{title}</div>
      <ol className="dm-duos">
        {game.board.teams.map((team, index) => (
          <TeamRow key={index} team={team} tone={game.found.includes(index) ? 'found' : 'missed'} />
        ))}
      </ol>
    </section>
  );
}
