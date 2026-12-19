import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, OptionCard, OptionGrid, Stat } from '@/components/ui';
import type { Majors } from '@/data/liquipedia/majors';
import { EXPORT_DATE, type Roster } from '@/data/liquipedia/roster';
import { useMajors } from '@/data/liquipedia/useMajors';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame } from '@/games/registry';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { money, moneyShort, plural } from '@/lib/format';
import {
  advance,
  CATEGORIES,
  CATEGORY_LABEL,
  clampGuess,
  createGame,
  currentIndex,
  EXACT_BAND,
  fromSlider,
  generatePuzzle,
  hintsTaken,
  howFar,
  isFinished,
  isOver,
  LEVELS,
  lockIn,
  MAX_GUESS,
  maxTotal,
  MIN_GUESS,
  newSeed,
  nudge,
  parseMoney,
  reaction,
  record as roundRecord,
  scaleOf,
  scoreText,
  shareLines,
  SLIDER_STEPS,
  square,
  START_GUESS,
  takeHint,
  toSlider,
  total,
  type Answer,
  type Category,
  type GameState,
  type Level,
  type Round,
} from './engine';
import './cash-out.css';

const meta = getGame('cash-out')!;

const LEVEL_OPTIONS: LevelOption<Level>[] = [
  { id: 'easy', label: '🟢 Easy', hint: 'The names everyone knows.' },
  { id: 'medium', label: '🟡 Medium', hint: 'The FNCS regulars too.' },
  { id: 'hard', label: '🔴 Hard', hint: 'Anyone with $1,000 or more on record.' },
];

const CATEGORY_OPTIONS: Record<Category, { icon: string; hint: string }> = {
  mix: { icon: '🔀', hint: 'A career or a single year, round by round.' },
  career: { icon: '💰', hint: 'Everything they have won.' },
  year: { icon: '📅', hint: 'What they won in one calendar year.' },
};

const STATUS_LABEL: Record<string, string> = { active: 'Active', retired: 'Retired', inactive: 'Inactive' };

/** The marks under the slider and the reveal bar: every decade from $100 to $10M. */
const TICKS = [100, 1_000, 10_000, 100_000, 1_000_000, 10_000_000];

export default function CashOutGame() {
  const { roster, error } = useRoster();
  const { majors, error: majorsError } = useMajors();
  // The majors only feed the hints. They are waited for, so a challenge link
  // deals the same hints as the sender saw, but a file that fails to load
  // costs the "best major" hint rather than the game.
  return (
    <LiquipediaGate error={error} ready={Boolean(roster && (majors || majorsError))}>
      {roster ? <Game roster={roster} majors={majors} /> : null}
    </LiquipediaGate>
  );
}

/** The game a challenge link describes, or null for a link this game cannot deal. */
function dealChallenge(challenge: Challenge | null, roster: Roster, majors: Majors | null): GameState | null {
  if (!challenge) return null;
  const level = option(challenge, 'level', LEVELS, 'easy');
  const category = option(challenge, 'category', CATEGORIES, 'mix');
  const puzzle = generatePuzzle(roster, majors, level, category, challenge.s);
  return puzzle ? createGame(puzzle) : null;
}

function Game({ roster, majors }: { roster: Roster; majors: Majors | null }) {
  const { challenge, clear } = useChallenge();
  // A challenge skips the setup: the friend's five, at the friend's level, from the first render.
  const [initial] = useState(() => {
    const game = dealChallenge(challenge, roster, majors);
    return game ? { game, challenge } : null;
  });
  const [level, setLevel] = useState<Level>(initial?.game.puzzle.level ?? 'easy');
  const [category, setCategory] = useState<Category>(initial?.game.puzzle.category ?? 'mix');
  const [game, setGame] = useState<GameState | null>(initial?.game ?? null);
  /** The challenge the game on screen came from, for its note and the record. */
  const [versus, setVersus] = useState<Challenge | null>(initial?.challenge ?? null);
  const [error, setError] = useState<string | null>(null);

  const startedFromLink = useRef(false);
  useEffect(() => {
    if (initial && !startedFromLink.current) {
      startedFromLink.current = true;
      sendStart('cash-out', false);
    }
  }, [initial]);

  useRoundRecorder('cash-out', game !== null && isFinished(game), () => ({
    title: `Cash Out — ${CATEGORY_LABEL[game!.puzzle.category]}`,
    data: EXPORT_DATE,
    setup: {
      level: game!.puzzle.level,
      category: game!.puzzle.category,
      ...(versus ? { challenge: true } : {}),
    },
    ...roundRecord(game!),
  }));

  /** A game of the player's own: the challenge, if there was one, is put down. */
  const start = () => {
    clear();
    setVersus(null);
    const puzzle = generatePuzzle(roster, majors, level, category, newSeed());
    if (!puzzle) {
      setError('Not enough players at this level to deal five. Try another level.');
      return;
    }
    setError(null);
    sendStart('cash-out', false);
    setGame(createGame(puzzle));
  };

  const toSetup = () => {
    clear();
    setVersus(null);
    setGame(null);
  };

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
            extra={
              <section className="card stack">
                <div className="card__title">What you price</div>
                <OptionGrid>
                  {CATEGORIES.map((id) => (
                    <OptionCard
                      key={id}
                      label={
                        <>
                          <span aria-hidden="true">{CATEGORY_OPTIONS[id].icon}</span> {CATEGORY_LABEL[id]}
                        </>
                      }
                      hint={CATEGORY_OPTIONS[id].hint}
                      selected={category === id}
                      onClick={() => setCategory(id)}
                    />
                  ))}
                </OptionGrid>
              </section>
            }
            onStart={start}
            startLabel="Start"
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

  const index = currentIndex(game);
  const round = game.puzzle.rounds[Math.min(index, game.puzzle.rounds.length - 1)];
  const answer: Answer | undefined = game.reveal ? game.answers[index] : undefined;
  const over = isOver(game);

  // What a screen reader hears: the hint when it opens, the verdict when a round is revealed.
  const live = answer
    ? `${reaction(answer.raw)}, ${howFar(answer.guess, round.actual)}. The real number: ${money(round.actual)}. ${plural(answer.points, 'point')}.`
    : game.hinted
      ? `Hint: ${round.hint.text}`
      : '';

  return (
    <GameShell
      game={meta}
      dataNote={<RosterNote />}
      toolbar={
        <button type="button" className="icon-btn" onClick={toSetup}>
          ↺ New game
        </button>
      }
    >
      <div className="stack cash-play">
        <ChallengeNote challenge={versus} done={over} />
        <p className="cash-sr" aria-live="polite">
          {live}
        </p>

        {over ? (
          <EndScreen game={game} onNew={start} />
        ) : (
          <>
            <div className="stats">
              <Stat label="Round" value={`${index + 1}/${game.puzzle.rounds.length}`} />
              <Stat label="Score" value={total(game)} />
            </div>

            <PlayerCard round={round} />

            {answer ? (
              <Reveal
                round={round}
                answer={answer}
                last={isFinished(game)}
                onNext={() => setGame(advance(game))}
              />
            ) : (
              <GuessPanel
                key={`${game.puzzle.seed}:${index}`}
                round={round}
                hinted={game.hinted}
                onHint={() => setGame(takeHint(game))}
                onLock={(guess) => setGame(lockIn(game, guess))}
              />
            )}
          </>
        )}
      </div>
    </GameShell>
  );
}

/**
 * Who is being priced, and nothing that gives the number away: no fame band,
 * no results — those are what the hint is for.
 */
function PlayerCard({ round }: { round: Round }) {
  const { player } = round;
  const status = player.status ? STATUS_LABEL[player.status] : null;
  return (
    <section className="card cash-card">
      <span className="cash-card__ask">{round.year === null ? 'Career earnings' : `Earnings in ${round.year}`}</span>
      <PlayerAvatar player={player} size={64} />
      <h2 className="cash-card__name">{player.name}</h2>
      <div className="cash-card__facts">
        <span className="chip">
          {player.country ? (
            <>
              <CountryBadge code={player.country} name={player.countryName} />{' '}
            </>
          ) : null}
          {player.countryName ?? 'Country unknown'}
        </span>
        <span className="chip">{player.team ?? 'No team'}</span>
        {status ? <span className="chip">{status}</span> : null}
      </div>
      <p className="cash-card__question">
        {round.year === null ? (
          <>
            How much prize money has <strong>{player.name}</strong> won?
          </>
        ) : (
          <>
            How much did <strong>{player.name}</strong> win in <strong>{round.year}</strong>?
          </>
        )}
      </p>
    </section>
  );
}

/** Left-aligned at the left end and right-aligned at the right, so an end label stays on the bar. */
function labelAt(percent: number): CSSProperties {
  const shift = percent < 6 ? 0 : percent > 94 ? -100 : -50;
  return { left: `${percent}%`, transform: `translateX(${shift}%)` };
}

/** "$100 … $10M" under the slider and the bar, at their places on the log scale. */
function Scale() {
  return (
    <div className="cash-scale" aria-hidden="true">
      {TICKS.map((tick) => (
        <span key={tick} className="cash-scale__tick" style={labelAt(scaleOf(tick) * 100)}>
          {moneyShort(tick)}
        </span>
      ))}
    </div>
  );
}

/**
 * The guess: a slider on a log scale for the rough size, − and + for the last
 * step, and a box to type an exact amount in. The slider snaps to two
 * significant figures; a typed amount is kept as typed.
 */
function GuessPanel({
  round,
  hinted,
  onHint,
  onLock,
}: {
  round: Round;
  hinted: boolean;
  onHint: () => void;
  onLock: (guess: number) => void;
}) {
  const [guess, setGuess] = useState(START_GUESS);
  /*
   * The thumb's own place, not worked back from the guess: at the bottom of a
   * decade one two-figure step ($100 to $110) is eight slider steps, so a
   * thumb drawn from the snapped guess sprang back on every arrow key and a
   * keyboard could never get past $100, $1,000 or $10,000.
   */
  const [position, setPosition] = useState(() => toSlider(START_GUESS));
  const [text, setText] = useState('');
  const typed = text.trim() ? parseMoney(text) : null;
  const unreadable = text.trim() !== '' && typed === null;
  const outside = typed !== null && clampGuess(typed) !== typed;

  /** A guess from the box or the − and + buttons: the thumb moves to it. */
  const set = (value: number) => {
    setGuess(value);
    setPosition(toSlider(value));
  };
  const onType = (value: string) => {
    setText(value);
    const parsed = parseMoney(value);
    if (parsed !== null) set(clampGuess(parsed));
  };
  const step = (direction: 1 | -1) => {
    set(nudge(guess, direction));
    setText('');
  };

  return (
    <section className="card stack cash-guess">
      <div className="cash-guess__value nums" aria-hidden="true">
        {money(guess)}
      </div>

      <div className="cash-slider">
        <button
          type="button"
          className="cash-slider__step"
          aria-label="Lower"
          disabled={guess <= MIN_GUESS}
          onClick={() => step(-1)}
        >
          −
        </button>
        <div className="cash-slider__track">
          <input
            type="range"
            className="cash-slider__input"
            min={0}
            max={SLIDER_STEPS}
            step={1}
            value={position}
            aria-label="Your guess"
            aria-valuetext={money(guess)}
            onChange={(event) => {
              const next = Number(event.target.value);
              setPosition(next);
              setGuess(fromSlider(next));
              setText('');
            }}
          />
          <Scale />
        </div>
        <button
          type="button"
          className="cash-slider__step"
          aria-label="Higher"
          disabled={guess >= MAX_GUESS}
          onClick={() => step(1)}
        >
          +
        </button>
      </div>

      <div className="stack-sm">
        <input
          type="text"
          className="input"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          aria-label="Type a guess"
          aria-invalid={unreadable}
          placeholder="Or type it: 250k, 1.2m, 40,000"
          value={text}
          onChange={(event) => onType(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !unreadable) onLock(guess);
          }}
        />
        {unreadable ? (
          <p className="tiny cash-guess__warn">Try 250k, 1.2m or 40,000.</p>
        ) : outside ? (
          <p className="tiny muted">Guesses run from $100 to $10M.</p>
        ) : null}
      </div>

      {hinted ? (
        <p className="cash-hint">
          <span aria-hidden="true">💡</span> {round.hint.text}
        </p>
      ) : (
        <button type="button" className="btn btn--block" onClick={onHint}>
          <span aria-hidden="true">💡</span> Hint: one more fact (round worth 80)
        </button>
      )}

      <button type="button" className="btn btn--primary btn--lg btn--block" onClick={() => onLock(guess)}>
        Lock in {money(guess)}
      </button>
    </section>
  );
}

const tone = (raw: number) => (raw >= 75 ? 'good' : raw >= 40 ? 'near' : 'far');

/** The real number against the guess: both, the points, the verdict and the two on one scale. */
function Reveal({
  round,
  answer,
  last,
  onNext,
}: {
  round: Round;
  answer: Answer;
  last: boolean;
  onNext: () => void;
}) {
  return (
    <section className={`card stack cash-reveal cash-reveal--${tone(answer.raw)}`}>
      <div className="cash-reveal__numbers">
        <div>
          <div className="cash-label">Real</div>
          <div className="cash-reveal__real nums">{money(round.actual)}</div>
        </div>
        <div>
          <div className="cash-label">You</div>
          <div className="cash-reveal__guess nums">{money(answer.guess)}</div>
        </div>
        <div className="cash-reveal__points">
          <div className="cash-label">Points</div>
          <div className="nums">
            <span aria-hidden="true">{square(answer.points)}</span> {answer.points}
          </div>
        </div>
      </div>
      <p className="cash-reveal__line">
        <strong>{reaction(answer.raw)}</strong> — {howFar(answer.guess, round.actual)}
        {answer.hinted ? <span className="muted"> · hint taken, 80%</span> : null}
      </p>
      <LogBar actual={round.actual} guess={answer.guess} tone={tone(answer.raw)} />
      <p className="tiny muted cash-reveal__fact">
        <span aria-hidden="true">💡</span> {answer.hinted ? 'Your hint' : 'The hint would have been'}: {round.hint.text}
      </p>
      <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onNext}>
        {last ? 'See your score' : 'Next player'}
      </button>
    </section>
  );
}

/**
 * How far off, drawn: the guess and the real number on the slider's own log
 * scale, the gap between them shaded, and the full-points band (within 10%)
 * round the real one.
 */
function LogBar({ actual, guess, tone }: { actual: number; guess: number; tone: string }) {
  const real = scaleOf(actual) * 100;
  const you = scaleOf(guess) * 100;
  const zoneFrom = scaleOf(actual * (1 - EXACT_BAND)) * 100;
  const zoneTo = scaleOf(actual * (1 + EXACT_BAND)) * 100;
  return (
    <div
      className="cash-bar"
      role="img"
      aria-label={`On a scale from $100 to $10M: the real number ${money(actual)}, your guess ${money(guess)}.`}
    >
      <div className="cash-bar__labels" aria-hidden="true">
        <span className="cash-bar__label cash-bar__label--real" style={labelAt(real)}>
          Real
        </span>
      </div>
      <div className="cash-bar__track">
        <span className="cash-bar__zone" style={{ left: `${zoneFrom}%`, width: `${zoneTo - zoneFrom}%` }} />
        <span
          className={`cash-bar__gap cash-bar__gap--${tone}`}
          style={{ left: `${Math.min(real, you)}%`, width: `${Math.abs(real - you)}%` }}
        />
        <span className="cash-bar__mark cash-bar__mark--real" style={{ left: `${real}%` }} />
        <span className="cash-bar__mark cash-bar__mark--you" style={{ left: `${you}%` }} />
      </div>
      <div className="cash-bar__labels" aria-hidden="true">
        <span className="cash-bar__label cash-bar__label--you" style={labelAt(you)}>
          You
        </span>
      </div>
      <Scale />
    </div>
  );
}

function verdict(score: number, max: number): string {
  const share = score / max;
  if (share >= 0.9) return 'You know your prize money.';
  if (share >= 0.7) return 'Sharp pricing.';
  if (share >= 0.45) return 'Not bad at all.';
  return 'A tough five.';
}

/** The five, the total, Share and New game. */
function EndScreen({ game, onNew }: { game: GameState; onNew: () => void }) {
  const { puzzle } = game;
  const hints = hintsTaken(game);
  const lines = shareLines(game);
  return (
    <div className="stack">
      <section className="card cash-total">
        <div className="cash-label">Your score</div>
        <div className="cash-total__value nums">
          {total(game)}
          <span className="cash-total__max">/{maxTotal(game)}</span>
        </div>
        <div className="cash-total__row" aria-hidden="true">
          {lines[1]}
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          {verdict(total(game), maxTotal(game))} {CATEGORY_LABEL[puzzle.category]},{' '}
          {LEVEL_OPTIONS.find((option) => option.id === puzzle.level)?.label} · {hints ? plural(hints, 'hint') : 'no hints'}
        </p>
      </section>

      <section className="card card--flush">
        <table className="cash-table">
          <caption className="cash-sr">Your five guesses</caption>
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col" className="cash-table__num">
                Real
              </th>
              <th scope="col" className="cash-table__num">
                You
              </th>
              <th scope="col" className="cash-table__num">
                Pts
              </th>
            </tr>
          </thead>
          <tbody>
            {puzzle.rounds.map((round, index) => {
              const answer = game.answers[index];
              return (
                <tr key={round.player.id}>
                  <td>
                    <div className="cash-table__name">
                      <CountryBadge code={round.player.country} name={round.player.countryName} /> {round.player.name}
                    </div>
                    <div className="tiny faint">
                      {round.year === null ? 'Career' : round.year}
                      {answer.hinted ? ' · 💡 hint' : ''}
                    </div>
                  </td>
                  <td className="cash-table__num">{moneyShort(round.actual)}</td>
                  <td className="cash-table__num">{moneyShort(answer.guess)}</td>
                  <td className="cash-table__num cash-table__pts">
                    <span aria-hidden="true">{square(answer.points)}</span> {answer.points}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <ShareRound
        game={meta}
        lines={lines}
        challenge={{ s: puzzle.seed, o: { level: puzzle.level, category: puzzle.category }, b: scoreText(game) }}
      />
      <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onNew}>
        New game
      </button>
    </div>
  );
}
