import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Hearts, Stat } from '@/components/ui';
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
  DUOS,
  giveUp,
  LEVEL_IDS,
  LEVELS,
  newSeed,
  partnerOf,
  placeLabel,
  record as roundRecord,
  scoreText,
  shareLines,
  takeHint,
  tileOf,
  tryPair,
  unpaired,
  type Board,
  type Duo,
  type GameState,
  type Index,
  type Level,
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

/** How long a wrong pair stays red before the tiles settle. */
const FLASH_MS = 700;

export default function DuoMatchGame() {
  const { roster, error: rosterError } = useRoster();
  const { majors, error: majorsError } = useMajors();
  return (
    <LiquipediaGate error={rosterError ?? majorsError} ready={Boolean(roster && majors)}>
      {roster && majors ? <Game roster={roster} majors={majors} /> : null}
    </LiquipediaGate>
  );
}

/** The board a challenge link asks for, or null when the link is not one this data can deal. */
function challengedBoard(challenge: Challenge | null, index: Index): Board | null {
  if (!challenge) return null;
  const seed = challenge.o?.seed;
  if (typeof seed !== 'string' || !seed) return null;
  const level = option(challenge, 'level', LEVEL_IDS, 'easy');
  return dealBoard(index, level, seed, challenge.s);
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
  const [game, setGame] = useState<GameState | null>(() => (opened ? createGame(opened.board) : null));
  const [error, setError] = useState<string | null>(null);
  const recent = useRef<string[]>(opened ? [opened.board.event.name] : []);

  const startSent = useRef(false);
  useEffect(() => {
    // The challenged round started on the first render, with no Start press to send it.
    if (opened && !startSent.current) {
      startSent.current = true;
      sendStart('duo-match', false);
    }
  }, [opened]);

  useRoundRecorder('duo-match', game !== null && game.status !== 'playing', () => ({
    title: `Duo Match — ${game!.board.event.title}`,
    data: majors.generated,
    setup: challenged ? { level: game!.board.level, challenge: true } : { level: game!.board.level },
    ...roundRecord(game!),
  }));

  /** A board of the player's own: Start, Next tournament. */
  const start = useCallback(
    (at: Level) => {
      const board = dealBoard(index, at, newSeed(), null, recent.current);
      if (!board) {
        setError('Could not find a tournament with six duos to deal at this level.');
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
            onStart={() => start(level)}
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
        onNext={() => start(game.board.level)}
      />
    </GameShell>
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
  const [selected, setSelected] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  /** The two tiles of a wrong pair, red for a moment. */
  const [flash, setFlash] = useState<[string, string] | null>(null);
  /** The duo just found, so its row can light up as it lands. */
  const [landed, setLanded] = useState<number | null>(null);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), FLASH_MS);
    return () => window.clearTimeout(timer);
  }, [flash]);

  const finished = game.status !== 'playing';
  const level = LEVELS[board.level];
  const name = (id: string) => tileOf(board, id)?.name ?? id;

  const tap = (id: string) => {
    if (finished) return;
    if (selected === null) {
      setSelected(id);
      setFeedback(null);
      return;
    }
    if (selected === id) {
      setSelected(null);
      return;
    }
    const { state, result } = tryPair(game, selected, id);
    setSelected(null);
    if (result === 'right') {
      const duo = board.duos[state.found[game.found.length]];
      setLanded(state.found[game.found.length]);
      // A win says so in its banner; the line would only repeat it.
      setFeedback(
        state.status === 'won' ? null : `✓ ${duo.players[0].name} and ${duo.players[1].name} finished ${placeLabel(duo)}.`,
      );
    } else if (result === 'wrong') {
      setFlash([selected, id]);
      setFeedback(`✗ ${name(selected)} and ${name(id)} did not play this one together.`);
    } else if (result === 'repeat') {
      setFeedback(`You already tried ${name(selected)} and ${name(id)}. No life lost.`);
    }
    setGame(state);
  };

  const onHint = () => {
    const next = takeHint(game, selected);
    if (next === game || !next.hint) return;
    const partner = partnerOf(board, next.hint.player);
    setGame(next);
    setFeedback(`💡 ${name(next.hint.player)}'s partner is from ${partner.countryName ?? partner.country}.`);
  };

  const open = unpaired(game);
  const foundDuos = [...game.found].sort((a, b) => a - b);
  const hintCost = level.hintCost;

  return (
    <div className="stack dm-play">
      <div className="stats">
        <Stat label="Found" value={`${game.found.length}/${DUOS}`} />
        <Stat
          label={level.lives === 1 ? 'Life' : 'Lives'}
          value={<Hearts left={Math.max(0, game.lives)} total={level.lives} />}
        />
        <Stat label="Mistakes" value={game.mistakes} />
      </div>

      <section className="card dm-head">
        <span className="dm-head__kind">{event.kind === 'lan' ? 'Major LAN' : 'FNCS grand final · online'}</span>
        <h2 className="dm-head__title">{event.title}</h2>
        <p className="small muted dm-head__sub">
          {event.year}
          {event.region ? ` · ${event.region}` : ''} · six duos from the top {level.depth}
        </p>
      </section>

      <ChallengeNote challenge={challenge} done={finished} />

      {finished ? (
        <>
          {/* The pair that cost the last life, so the round does not end on a silent board. */}
          {game.status === 'lost' && !game.gaveUp && feedback ? (
            <p className="small center muted dm-feedback">{feedback}</p>
          ) : null}
          <Answer game={game} />
        </>
      ) : (
        <>
          {foundDuos.length > 0 ? (
            <section className="stack-sm" aria-label="Found duos">
              <div className="field-label">Found duos</div>
              <ol className="dm-duos">
                {foundDuos.map((index) => (
                  <DuoRow key={index} duo={board.duos[index]} tone="found" fresh={landed === index} />
                ))}
              </ol>
            </section>
          ) : null}

          <div className="dm-grid" role="group" aria-label="Players still to pair">
            {open.map((tile) => (
              <TileButton
                key={tile.id}
                tile={tile}
                selected={selected === tile.id}
                wrong={flash?.includes(tile.id) ?? false}
                partner={game.hint?.player === tile.id ? partnerOf(board, tile.id) : null}
                onTap={() => tap(tile.id)}
              />
            ))}
          </div>

          <p className="small center muted dm-feedback" aria-live="polite">
            {feedback ??
              (selected !== null
                ? `Now tap ${name(selected)}'s partner.`
                : 'Tap two players who played this one as a duo.')}
          </p>

          <div className="row dm-actions">
            <button type="button" className="btn" disabled={!canHint(game)} onClick={onHint}>
              💡{' '}
              {game.hints > 0
                ? 'Hint used'
                : `Partner's flag${hintCost > 0 ? ` (costs a life)` : ' (free)'}`}
            </button>
            <GiveUpButton
              onGiveUp={() => {
                setSelected(null);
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
            title={game.status === 'won' ? 'All six duos found!' : game.gaveUp ? 'Gave up' : 'Out of lives'}
          >
            {game.status === 'won'
              ? `${game.mistakes === 0 ? 'No mistakes' : plural(game.mistakes, 'mistake')}${game.hints ? ', one hint' : ''}.`
              : `${game.found.length} of ${DUOS} found. The red ones above are the duos you missed.`}
          </Banner>
          <ShareRound
            game={meta}
            lines={shareLines(game)}
            challenge={{ s: event.name, o: { level: board.level, seed: board.seed }, b: scoreText(game) }}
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
  partner,
  onTap,
}: {
  tile: Tile;
  selected: boolean;
  wrong: boolean;
  /** The partner whose flag the hint shows, on the hinted tile only. */
  partner: Tile | null;
  onTap: () => void;
}) {
  const classes = ['dm-tile'];
  if (selected) classes.push('dm-tile--selected');
  if (wrong) classes.push('dm-tile--wrong');
  if (partner) classes.push('dm-tile--hinted');
  return (
    <button
      type="button"
      className={classes.join(' ')}
      aria-pressed={selected}
      aria-label={`${tile.name}${tile.countryName ? `, ${tile.countryName}` : ''}${partner ? `, partner from ${partner.countryName ?? partner.country}` : ''}`}
      onClick={onTap}
    >
      <span className="dm-tile__flag">
        <CountryBadge code={tile.country} name={tile.countryName} />
      </span>
      <span className="dm-tile__name">{tile.name}</span>
      {partner ? (
        <span className="dm-tile__hint">
          partner: <CountryBadge code={partner.country} name={partner.countryName} />
        </span>
      ) : null}
    </button>
  );
}

/** A duo as a results row: its finish, then both players. */
function DuoRow({ duo, tone, fresh = false }: { duo: Duo; tone: 'found' | 'missed'; fresh?: boolean }) {
  const [a, b] = duo.players;
  return (
    <li className={`dm-duo dm-duo--${tone}${fresh ? ' dm-duo--fresh' : ''}`}>
      <span className="dm-duo__place">{placeLabel(duo)}</span>
      <span className="dm-duo__players">
        <span className="dm-duo__player">
          <CountryBadge code={a.country} name={a.countryName} /> {a.name}
        </span>
        <span className="dm-duo__and" aria-hidden="true">
          &amp;
        </span>
        <span className="dm-duo__player">
          <CountryBadge code={b.country} name={b.countryName} /> {b.name}
        </span>
      </span>
      <span className="dm-sr">{tone === 'found' ? ', found' : ', missed'}</span>
    </li>
  );
}

/** Every duo once the round is over, best finish first: green found, red missed. */
function Answer({ game }: { game: GameState }) {
  return (
    <section className="stack-sm" aria-label="The six duos">
      <div className="field-label">The six duos</div>
      <ol className="dm-duos">
        {game.board.duos.map((duo, index) => (
          <DuoRow key={index} duo={duo} tone={game.found.includes(index) ? 'found' : 'missed'} />
        ))}
      </ol>
    </section>
  );
}
