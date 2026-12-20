import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, OptionCard, OptionGrid, Stat } from '@/components/ui';
import { loadBios, type Bios } from '@/data/liquipedia/bios';
import type { Facts } from '@/data/liquipedia/facts';
import { loadJson } from '@/data/liquipedia/files';
import type { Majors } from '@/data/liquipedia/majors';
import type { Orgs } from '@/data/liquipedia/orgs';
import type { LiquipediaRow, Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useMajors } from '@/data/liquipedia/useMajors';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame } from '@/games/registry';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import {
  answer,
  buildBank,
  createGame,
  dealRound,
  isRight,
  KIND_LABEL,
  LEVEL_ICON,
  LEVEL_IDS,
  LEVEL_NAME,
  newSeed,
  next,
  questionCount,
  QUESTIONS,
  record as roundRecord,
  score,
  scoreText,
  shareLines,
  THEME_IDS,
  THEME_NAME,
  themeLabel,
  type Bank,
  type GameState,
  type Level,
  type Question,
  type Round,
  type RoundSetup,
  type Theme,
} from './engine';
import './trivia.css';

const meta = getGame('trivia')!;

const THEME_HINT: Record<Theme, string> = {
  everything: 'A mix of all of it.',
  player: 'Ten questions on one pro of your choice.',
  fncs: 'Winners, placements, titles and teammates.',
  lan: 'The World Cup, the Globals and the other LANs.',
  orgs: 'Teams, who played where, and org money.',
  countries: 'Flags, regions and who plays for whom.',
};

const LEVEL_HINT: Record<Level, string> = {
  easy: 'Names every viewer knows, at the LANs and the EU and NA finals.',
  medium: 'Well-known pros and Brazil’s finals too, with a few easy ones.',
  hard: 'Deeper cuts: every region and lesser-known pros.',
};

/** The extra files: bios (optional, its questions are dropped without it) and every nationality the roster file carries. */
interface Extras {
  bios: Bios | null;
  nationalities: Map<string, string[]>;
}

/**
 * Bios and the raw roster rows, loaded beside the four hooks.
 *
 * Bios are optional: when they fail the real-name and org-by-year questions
 * are left out rather than the game. The raw rows are the same module the
 * roster loader read, so no second download; they carry a player's second
 * nationality only once the build stops trimming it (see the report), and
 * until then the map is empty and a country question is about the flag the
 * site shows.
 */
function useExtras(): Extras | null {
  const [extras, setExtras] = useState<Extras | null>(null);
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      loadBios().catch(() => null),
      (loadJson('roster').catch(() => loadJson('players')) as Promise<LiquipediaRow[]>).catch(() => [] as LiquipediaRow[]),
    ]).then(([bios, rows]) => {
      if (cancelled) return;
      const nationalities = new Map<string, string[]>();
      for (const row of rows) if ((row.nationalities?.length ?? 0) > 1) nationalities.set(row.pagename, row.nationalities!);
      setExtras({ bios, nationalities });
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return extras;
}

export default function TriviaGame() {
  const { roster, error: rosterError } = useRoster();
  const { majors, error: majorsError } = useMajors();
  const { facts, error: factsError } = useFacts();
  const { orgs, error: orgsError } = useOrgs();
  const extras = useExtras();
  return (
    <LiquipediaGate
      error={rosterError ?? majorsError ?? factsError ?? orgsError}
      ready={Boolean(roster && majors && facts && orgs && extras)}
    >
      {roster && majors && facts && orgs && extras ? (
        <Game roster={roster} majors={majors} facts={facts} orgs={orgs} extras={extras} />
      ) : null}
    </LiquipediaGate>
  );
}

/** The round a challenge link asks for, or null when the link is not one this data can deal. */
function challengedRound(challenge: Challenge | null, bank: Bank): Round | null {
  if (!challenge) return null;
  const theme = option(challenge, 'theme', THEME_IDS, 'everything');
  const level = option(challenge, 'level', LEVEL_IDS, 'medium');
  const player = typeof challenge.o?.player === 'string' ? challenge.o.player : null;
  if (theme === 'player' && (!player || !bank.ctx.byId.has(player))) return null;
  return dealRound(bank, { theme, level, player: theme === 'player' ? player : null }, challenge.s);
}

function Game({
  roster,
  majors,
  facts,
  orgs,
  extras,
}: {
  roster: Roster;
  majors: Majors;
  facts: Facts;
  orgs: Orgs;
  extras: Extras;
}) {
  const bank = useMemo(
    () => buildBank({ roster, majors, facts, orgs, bios: extras.bios, nationalities: extras.nationalities }),
    [roster, majors, facts, orgs, extras],
  );
  const { challenge, clear } = useChallenge();

  /*
   * A friend's link skips the setup and deals their ten straight away. Read
   * once, on the first render: the challenge stays in the address until the
   * player moves on, and a re-render must not deal it again.
   */
  const [opened] = useState(() => {
    const round = challengedRound(challenge, bank);
    return round ? { round, challenge: challenge! } : null;
  });
  const [challenged, setChallenged] = useState<Challenge | null>(opened?.challenge ?? null);
  const [setup, setSetup] = useState<RoundSetup>(
    opened ? { level: opened.round.level, theme: opened.round.theme, player: opened.round.player } : { level: 'medium', theme: 'everything', player: null },
  );
  const [game, setGame] = useState<GameState | null>(() => (opened ? createGame(opened.round) : null));
  const [error, setError] = useState<string | null>(null);

  const startSent = useRef(false);
  useEffect(() => {
    // The challenged round started on the first render, with no Start press to send it.
    if (opened && !startSent.current) {
      startSent.current = true;
      sendStart('trivia', false);
    }
  }, [opened]);

  useRoundRecorder('trivia', game !== null && game.status === 'done', () => ({
    title: `Trivia — ${themeLabel(bank, game!.round)} · ${LEVEL_NAME[game!.round.level]}`,
    data: majors.generated,
    setup: {
      level: game!.round.level,
      mode: game!.round.theme,
      ...(challenged ? { challenge: true } : {}),
    },
    ...roundRecord(bank, game!),
  }));

  /** A round of the player's own: Start, Play again. */
  const start = useCallback(
    (at: RoundSetup) => {
      const round = dealRound(bank, at, newSeed());
      if (!round) {
        setError(
          at.theme === 'player'
            ? 'Could not find ten questions for this player. Try another one.'
            : 'Could not put ten questions together for this theme and level.',
        );
        return;
      }
      clear();
      setChallenged(null);
      setError(null);
      sendStart('trivia', false);
      setGame(createGame(round));
    },
    [bank, clear],
  );

  if (!game) {
    return (
      <GameShell game={meta} dataNote={<RosterNote />}>
        <Setup bank={bank} setup={setup} onChange={setSetup} onStart={() => start(setup)} error={error} />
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
        key={game.round.seed}
        bank={bank}
        game={game}
        setGame={setGame}
        challenge={challenged}
        onAgain={() => start({ level: game.round.level, theme: game.round.theme, player: game.round.player })}
        onSetup={() => {
          clear();
          setChallenged(null);
          setGame(null);
        }}
      />
    </GameShell>
  );
}

// ------------------------------------------------------------------ setup --

function Setup({
  bank,
  setup,
  onChange,
  onStart,
  error,
}: {
  bank: Bank;
  setup: RoundSetup;
  onChange: (next: RoundSetup) => void;
  onStart: () => void;
  error: string | null;
}) {
  // Anyone the bank has a question about can be searched for.
  const searchable = useMemo(
    () => bank.ctx.data.roster.players.filter((player) => bank.byPlayer.has(player.id)),
    [bank],
  );
  const chosen = setup.player ? bank.ctx.byId.get(setup.player) ?? null : null;
  const own = useMemo(() => (setup.player ? questionCount(bank, setup.player) : 0), [bank, setup.player]);
  const needsPlayer = setup.theme === 'player' && !chosen;

  return (
    <div className="stack">
      <section className="card stack">
        <div className="card__title">Theme</div>
        <OptionGrid>
          {THEME_IDS.map((theme) => (
            <OptionCard
              key={theme}
              label={THEME_NAME[theme]}
              hint={THEME_HINT[theme]}
              selected={setup.theme === theme}
              onClick={() => onChange({ ...setup, theme })}
            />
          ))}
        </OptionGrid>
        {setup.theme === 'player' ? (
          <div className="stack-sm">
            <div className="field-label">Player</div>
            {chosen ? (
              <div className="tv-chosen">
                <span className="tv-chosen__name">
                  <CountryBadge code={chosen.country} name={chosen.countryName} /> {bank.ctx.name(chosen.id)}
                </span>
                <button type="button" className="btn btn--ghost" onClick={() => onChange({ ...setup, player: null })}>
                  Change
                </button>
              </div>
            ) : (
              <PlayerSearch<RosterPlayer>
                players={searchable}
                onPick={(player) => onChange({ ...setup, player: player.id })}
                placeholder="Search for a player…"
                buttonLabel="Pick"
              />
            )}
            {chosen ? (
              <p className="tiny muted tv-note">
                {own >= QUESTIONS
                  ? `${own} different questions about ${bank.ctx.name(chosen.id)}: ten of them, a new mix every round.`
                  : `Only ${own} question${own === 1 ? '' : 's'} about ${bank.ctx.name(chosen.id)}, so the rest are about their usual teammates and the events they played.`}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="card stack">
        <div className="card__title">Difficulty</div>
        <OptionGrid>
          {LEVEL_IDS.map((level) => (
            <OptionCard
              key={level}
              label={`${LEVEL_ICON[level]} ${LEVEL_NAME[level]}`}
              hint={LEVEL_HINT[level]}
              selected={setup.level === level}
              onClick={() => onChange({ ...setup, level })}
            />
          ))}
        </OptionGrid>
        {setup.theme === 'player' ? (
          <p className="tiny faint" style={{ margin: 0 }}>
            On One player the questions are about them whatever the level; it only picks the extra ones.
          </p>
        ) : null}
      </section>

      <button type="button" className="btn btn--primary btn--lg btn--block" disabled={needsPlayer} onClick={onStart}>
        {needsPlayer ? 'Pick a player first' : 'Start'}
      </button>
      {error ? (
        <Banner tone="danger" title="Cannot start">
          {error}
        </Banner>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------- play --

function Play({
  bank,
  game,
  setGame,
  challenge,
  onAgain,
  onSetup,
}: {
  bank: Bank;
  game: GameState;
  setGame: (next: GameState) => void;
  challenge: Challenge | null;
  onAgain: () => void;
  onSetup: () => void;
}) {
  const { round } = game;
  const question = round.questions[game.index];
  const picked = game.picks[game.index];
  const answered = picked !== null;
  const nextRef = useRef<HTMLButtonElement>(null);
  const topRef = useRef<HTMLDivElement>(null);

  // Once answered, the Next button takes the focus, so a keyboard player can carry on with Enter.
  useEffect(() => {
    if (answered) nextRef.current?.focus({ preventScroll: true });
  }, [answered]);

  if (game.status === 'done') {
    return <End bank={bank} game={game} challenge={challenge} onAgain={onAgain} onSetup={onSetup} />;
  }

  const rightSoFar = game.picks.filter((pick, index) => pick !== null && isRight(game, index)).length;
  const last = game.index === round.questions.length - 1;

  return (
    <div className="stack tv-play" ref={topRef}>
      <div className="stats">
        <Stat label="Question" value={`${game.index + 1}/${round.questions.length}`} />
        <Stat label="Score" value={rightSoFar} />
        <Stat label="Level" value={`${LEVEL_ICON[round.level]} ${LEVEL_NAME[round.level]}`} />
      </div>

      <ChallengeNote challenge={challenge} />

      {round.theme === 'player' && round.filled > 0 && game.index === 0 ? (
        <p className="tiny muted center tv-note">
          {round.filled} of these are about {bank.ctx.name(round.player!)}’s usual teammates and events: there are only{' '}
          {QUESTIONS - round.filled} about them.
        </p>
      ) : null}

      <section className="card stack tv-question">
        <span className="tv-question__kind">
          {themeLabel(bank, round)} · {KIND_LABEL[question.kind]}
        </span>
        <h2 className="tv-question__text">{question.text}</h2>
        <ol className="tv-options" aria-label="Answers">
          {question.options.map((option, index) => {
            const state = !answered ? '' : index === question.answer ? ' tv-option--right' : index === picked ? ' tv-option--wrong' : ' tv-option--dim';
            return (
              <li key={option.id}>
                <button
                  type="button"
                  className={`tv-option${state}`}
                  disabled={answered}
                  aria-pressed={picked === index}
                  onClick={() => setGame(answer(game, index))}
                >
                  <span className="tv-option__mark" aria-hidden="true">
                    {answered && index === question.answer ? '✓' : answered && index === picked ? '✗' : String.fromCharCode(65 + index)}
                  </span>
                  <span className="tv-option__label">
                    {option.flag ? <CountryBadge code={option.flag.code} name={option.flag.name} /> : null}
                    {option.flag ? ' ' : null}
                    {option.label}
                  </span>
                  {answered && index === question.answer ? <span className="tv-sr">, the right answer</span> : null}
                  {answered && index === picked && index !== question.answer ? <span className="tv-sr">, your answer</span> : null}
                </button>
              </li>
            );
          })}
        </ol>
        <div aria-live="polite">
          {answered ? (
            <p className={`tv-explain ${picked === question.answer ? 'tv-explain--right' : 'tv-explain--wrong'}`}>
              <strong>{picked === question.answer ? 'Right. ' : 'Not quite. '}</strong>
              {question.explanation}
            </p>
          ) : null}
        </div>
      </section>

      {answered ? (
        <button
          ref={nextRef}
          type="button"
          className="btn btn--primary btn--lg btn--block"
          onClick={() => {
            setGame(next(game));
            topRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          }}
        >
          {last ? 'See your score' : 'Next question'}
        </button>
      ) : (
        <p className="tiny faint center" style={{ margin: 0 }}>
          Tap an answer. The first tap counts.
        </p>
      )}
    </div>
  );
}

/** A one-line verdict for the end banner. */
function verdict(points: number): string {
  if (points === QUESTIONS) return 'A perfect round!';
  if (points >= 8) return 'Great round.';
  if (points >= 5) return 'Not bad at all.';
  if (points >= 3) return 'A tough one.';
  return 'The record is a long one. Next round.';
}

function End({
  bank,
  game,
  challenge,
  onAgain,
  onSetup,
}: {
  bank: Bank;
  game: GameState;
  challenge: Challenge | null;
  onAgain: () => void;
  onSetup: () => void;
}) {
  const { round } = game;
  const points = score(game);
  return (
    <div className="stack tv-play">
      <Banner tone={points >= 5 ? 'success' : 'danger'} title={`${points}/${round.questions.length} · ${themeLabel(bank, round)} · ${LEVEL_ICON[round.level]} ${LEVEL_NAME[round.level]}`}>
        {verdict(points)}
      </Banner>
      <ChallengeNote challenge={challenge} done />

      <section className="stack-sm" aria-label="Your answers">
        <div className="field-label">Your answers</div>
        <ol className="tv-recap">
          {round.questions.map((question, index) => (
            <RecapRow key={question.key} question={question} picked={game.picks[index]} />
          ))}
        </ol>
      </section>

      <ShareRound
        game={meta}
        lines={shareLines(bank, game)}
        challenge={{
          s: round.seed,
          o: { level: round.level, theme: round.theme, ...(round.player ? { player: round.player } : {}) },
          b: scoreText(game),
        }}
      />
      <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onAgain}>
        Play again
      </button>
      <button type="button" className="btn btn--block" onClick={onSetup}>
        Change theme or level
      </button>
    </div>
  );
}

function RecapRow({ question, picked }: { question: Question; picked: number | null }) {
  const right = picked === question.answer;
  const label = (index: number) => question.options[index]?.label ?? '';
  return (
    <li className={`tv-recap__row ${right ? 'tv-recap__row--right' : 'tv-recap__row--wrong'}`}>
      <span className="tv-recap__mark" aria-hidden="true">
        {right ? '✓' : '✗'}
      </span>
      <div className="tv-recap__body">
        <div className="tv-recap__text">{question.text}</div>
        <div className="small">
          <strong>{label(question.answer)}</strong>
          {!right && picked !== null ? <span className="muted"> · you said {label(picked)}</span> : null}
          <span className="tv-sr">{right ? ', right' : ', wrong'}</span>
        </div>
        <div className="tiny muted">{question.explanation}</div>
      </div>
    </li>
  );
}
