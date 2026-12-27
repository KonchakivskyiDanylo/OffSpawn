import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameCard } from '@/components/GameArt';
import { GameShell } from '@/components/GameShell';
import { LiquipediaGate } from '@/components/LiquipediaGate';
import { ShareRound } from '@/components/ShareRound';
import { addDays, shortDate } from '@/daily/day';
import { useCountdown, useToday } from '@/daily/useDay';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame, START_HERE, type GameMeta } from '@/games/registry';
import { plural } from '@/lib/format';
import { useLocalState } from '@/lib/storage';
import { newRun, sendPick, sendStart as sendRoundStart, useCounts } from './counts';
import {
  answersFor,
  board,
  NO_COUNTS,
  pointsOf,
  readName,
  shareOf,
  standing,
  withPick,
  type Answer,
  type Counts,
  type DeepCutData,
  type Row,
} from './engine';
import {
  begin,
  depth,
  FRESH,
  hasStarted,
  isOver,
  MAX_TOTAL,
  miss,
  rescore,
  restate,
  SECONDS,
  settle,
  shareLines,
  tierOf,
  timeLeft,
  totalOf,
  type DayState,
  type RoundResult,
} from './play';
import { deepCutLabel, deepCutNumber, questionsFor, questionText, ROUNDS, stateKey, type Question } from './questions';
import { Leaderboard } from './Leaderboard';
import { Ocean, useCountUp } from './Ocean';
import './deep-cut.css';

const meta = getGame('deep-cut')!;

/** "13%", "<1%", "100%". */
function percent(share: number): string {
  if (share >= 0.995) return '100%';
  if (share > 0 && share < 0.01) return '<1%';
  return `${Math.round(share * 100)}%`;
}

export default function DeepCutGame() {
  const { roster, error: rosterError } = useRoster();
  const { facts, error: factsError } = useFacts();
  const { orgs, error: orgsError } = useOrgs();
  const data = useMemo(() => (roster && facts && orgs ? { roster, facts, orgs } : null), [roster, facts, orgs]);
  return (
    <LiquipediaGate error={rosterError ?? factsError ?? orgsError} ready={Boolean(data)}>
      {data ? <Today data={data} /> : null}
    </LiquipediaGate>
  );
}

/**
 * The day being played. Midnight does not take a dive away: the day only moves
 * on by itself while nothing of the old one has been played.
 */
function Today({ data }: { data: DeepCutData }) {
  const today = useToday();
  const [day, setDay] = useState(today);
  const [state] = useLocalState<DayState>(stateKey(day), FRESH);
  const untouched = !hasStarted(state);
  useEffect(() => {
    if (untouched) setDay(today);
  }, [today, untouched]);
  return <Game key={day} data={data} day={day} onToday={day === today ? null : () => setDay(today)} />;
}

function Game({ data, day, onToday }: { data: DeepCutData; day: string; onToday: (() => void) | null }) {
  const questions = useMemo(() => questionsFor(day), [day]);
  const people = useMemo(() => new Map(data.roster.players.map((p) => [p.id, p])), [data.roster]);
  const label = deepCutLabel(day);
  const [state, setState] = useLocalState<DayState>(stateKey(day), FRESH);
  const over = isOver(state);
  /** Whether the seventh answer has been read and the results asked for; a finished day reopens on them. */
  const [summary, setSummary] = useState(over);
  const [scoring, setScoring] = useState(false);
  // Only a dive finished on this page load is recorded: reopening a played day just shows it.
  const [endedHere, setEndedHere] = useState(false);
  const asking = state.deadline !== null;
  const round = asking ? state.rounds.length : state.rounds.length - 1;
  const question = questions[Math.max(0, round)];
  const answers = useMemo(() => answersFor(question, data, day), [question, data, day]);
  const right = useMemo(() => new Set(answers.map((a) => a.player.id)), [answers]);

  const start = () => {
    // Once a day, at the first question: it also keeps the site-wide play streak.
    if (!hasStarted(state)) sendStart('deep-cut', true);
    const run = state.run ?? newRun();
    setState((prev) => begin(prev, Date.now(), run));
    sendRoundStart(day, run, state.rounds.length);
  };

  const finish = useCallback(
    (answer: Omit<RoundResult, 'misses'> | null) => {
      setState((prev) => settle(prev, answer));
      if (round === ROUNDS - 1) setEndedHere(true);
    },
    [setState, round],
  );
  const onTimeout = useCallback(() => finish(null), [finish]);

  const onPick = async (player: RosterPlayer) => {
    if (!asking || timeLeft(state, Date.now()) <= 0) return;
    if (!right.has(player.id)) {
      setState((prev) => miss(prev, player.id));
      return;
    }
    // Settled at once on how well known the name is, so closing the tab now loses nothing; the live score follows.
    const alone = withPick(NO_COUNTS, player.id);
    setScoring(true);
    finish({ pick: player.id, points: pointsOf(player.id, answers, alone), share: shareOf(player.id, answers, alone), live: false });
    const got = state.run ? await sendPick(day, state.run, round, player.id) : null;
    if (got) setState((prev) => rescore(prev, round, got.points, got.share));
    setScoring(false);
  };

  const onPoints = useCallback((points: readonly (number | null)[]) => setState((prev) => restate(prev, points)), [setState]);

  // After the last score is in, so the record carries the live one.
  useRoundRecorder('deep-cut', endedHere && over && !scoring, () => ({
    title: `Deep Cut ${label}`,
    data: data.facts.generated,
    setup: { daily: day },
    outcome: 'cleared',
    r: {
      day,
      points: totalOf(state),
      rounds: state.rounds.map((r, i) => {
        const pick = r.pick ? people.get(r.pick) : undefined;
        return {
          question: { id: questions[i].id, name: questionText(questions[i]) },
          pick: pick ? { id: pick.id, name: pick.name } : null,
          points: r.points,
          misses: r.misses.map((id) => people.get(id)?.name ?? id),
          ...(r.share !== null ? { share: Number(r.share.toFixed(4)) } : {}),
        };
      }),
    },
  }));

  // The sea waits for the live score, so it sinks once and to the right place.
  const landed = scoring ? state.rounds.slice(0, -1) : state.rounds;
  const sunk = landed.reduce((n, r) => n + r.points, 0);
  const rare = landed.filter((r) => r.points >= 60).length;

  return (
    <GameShell game={meta} backdrop={<Ocean points={sunk} flash={rare} />}>
      <div className="stack dc-play">
        {!hasStarted(state) ? (
          <Intro label={label} day={day} onStart={start} />
        ) : over && summary ? (
          <End day={day} label={label} state={state} questions={questions} people={people} data={data} onToday={onToday} onPoints={onPoints} />
        ) : (
          <>
            <Depth state={state} pending={scoring} />
            <section className="card dc-question" aria-labelledby="dc-question">
              <div className="dc-question__top">
                <span className="dc-kicker">
                  Question {round + 1} of {ROUNDS}
                </span>
                <span className="dc-kicker dc-kicker--muted">{plural(answers.length, 'right answer')}</span>
              </div>
              <h2 id="dc-question" className="dc-question__text">
                {questionText(question)}
              </h2>
              {asking ? <Clock state={state} onTimeout={onTimeout} /> : null}
            </section>
            {asking ? (
              <Asking state={state} question={question} answers={answers} people={people} data={data} day={day} onPick={(p) => void onPick(p)} />
            ) : (
              <Answered
                result={state.rounds[round]}
                last={round === ROUNDS - 1}
                scoring={scoring}
                answers={answers}
                question={question}
                people={people}
                data={data}
                day={day}
                onNext={() => (over ? setSummary(true) : start())}
              />
            )}
          </>
        )}
      </div>
    </GameShell>
  );
}

// ------------------------------------------------------------------- play --

function Intro({ label, day, onStart }: { label: string; day: string; onStart: () => void }) {
  return (
    <section className="card dc-intro">
      <span className="dc-kicker">
        Deep Cut {label} · {shortDate(day)}
      </span>
      <h2 className="dc-intro__title">How deep can you go?</h2>
      <ul className="list-reset dc-intro__points">
        <li>
          <strong>{ROUNDS} questions</strong>, {SECONDS} seconds each.
        </li>
        <li>
          Every right answer scores, from 10 to 100. <strong>The less obvious the pro, the deeper you go.</strong>
        </li>
        <li>A wrong name costs you nothing but time. No answer, no points.</li>
      </ul>
      <button type="button" className="btn btn--primary btn--lg btn--block" onClick={onStart}>
        Start the dive
      </button>
    </section>
  );
}

/** How far down you are: a bar to the 7,000 m floor, and a square per question. */
function Depth({ state, pending = false }: { state: DayState; pending?: boolean }) {
  const waiting = pending ? (state.rounds[state.rounds.length - 1]?.points ?? 0) : 0;
  const total = useCountUp(totalOf(state) - waiting);
  return (
    <div className="dc-depth">
      <div className="dc-depth__line">
        <span className="dc-depth__now">{depth(total)}</span>
        <span className="tiny muted">
          {total}/{MAX_TOTAL} points
        </span>
      </div>
      <div className="dc-depth__rounds" role="img" aria-label={`${state.rounds.length} of ${ROUNDS} questions done`}>
        {Array.from({ length: ROUNDS }, (_, i) => {
          const done = state.rounds[i];
          const now = state.deadline !== null && i === state.rounds.length;
          const waiting = pending && i === state.rounds.length - 1;
          return (
            <span
              key={i}
              className={`dc-pip${done && !waiting ? ` dc-pip--${tierOf(done.points).id}` : ''}${now ? ' dc-pip--now' : ''}`}
            >
              {done && !waiting ? done.points : ''}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** The seconds left. The deadline is in the saved state, so this only reads it. */
function Clock({ state, onTimeout }: { state: DayState; onTimeout: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const left = timeLeft(state, now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (left <= 0) onTimeout();
  }, [left, onTimeout]);
  const seconds = Math.ceil(left / 1000);
  return (
    <div className={`dc-clock${seconds <= 5 ? ' dc-clock--low' : ''}`}>
      <div className="dc-clock__bar" aria-hidden="true">
        <span style={{ width: `${left / (SECONDS * 10)}%` }} />
      </div>
      <span className="dc-clock__seconds" role="timer" aria-label={`${seconds} seconds left`}>
        {seconds}
      </span>
    </div>
  );
}

function Asking({
  state,
  question,
  answers,
  people,
  data,
  day,
  onPick,
}: {
  state: DayState;
  question: Question;
  answers: readonly Answer[];
  people: ReadonlyMap<string, RosterPlayer>;
  data: DeepCutData;
  day: string;
  onPick: (player: RosterPlayer) => void;
}) {
  const [typed, setTyped] = useState('');
  /** What the last name came to, until the next letter: a right answer it nearly was, or nobody at all. */
  const [said, setSaid] = useState<{ similar: RosterPlayer | null; nobody: string | null } | null>(null);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.focus(), []);

  const submit = () => {
    if (!typed.trim()) return;
    // The same name again, with a "did you mean" on screen, is a yes.
    if (said?.similar) {
      onPick(said.similar);
      return;
    }
    const { right, wrong, similar } = readName(typed, answers, data.roster);
    if (right) {
      onPick(right);
      return;
    }
    if (wrong) onPick(wrong);
    setSaid({ similar, nobody: wrong || similar ? null : typed.trim() });
    // Kept while there is a near miss to say yes to.
    if (!similar) setTyped('');
    box.current?.focus();
  };

  // Newest first: the one just tried is the one to read, and the clock is running.
  const misses = [...state.misses].reverse().flatMap((id) => people.get(id) ?? []);
  return (
    <div className="stack-sm">
      <form
        className="input-row"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input
          ref={box}
          className="input"
          value={typed}
          placeholder="Type a player’s name…"
          aria-label="Type a player’s name"
          maxLength={40}
          onChange={(event) => {
            setTyped(event.target.value);
            setSaid(null);
          }}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
        />
        <button type="submit" className="btn btn--primary" disabled={!typed.trim()}>
          Lock in
        </button>
      </form>
      <div aria-live="polite">
        {said?.similar ? (
          <button type="button" className="btn btn--block dc-near" onClick={() => onPick(said.similar!)}>
            <span>
              Did you mean <strong>{said.similar.name}</strong>? Tap or press Enter to lock it in
            </span>
          </button>
        ) : said?.nobody ? (
          <p className="small muted center" style={{ margin: 0 }}>
            No player called “{said.nobody}”. Check the spelling.
          </p>
        ) : null}
      </div>
      <ul className="list-reset dc-tries" aria-live="polite" aria-label="Wrong names">
        {misses.map((player) => (
          <li key={player.id} className="dc-try dc-try--wrong">
            <span aria-hidden="true">✗</span> {standing(question, player, data, day)}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** One question's result, until you ask for the next: the clock waits. */
function Answered({
  result,
  last,
  scoring,
  answers,
  question,
  people,
  data,
  day,
  onNext,
}: {
  result: RoundResult;
  last: boolean;
  scoring: boolean;
  answers: readonly Answer[];
  question: Question;
  people: ReadonlyMap<string, RosterPlayer>;
  data: DeepCutData;
  day: string;
  onNext: () => void;
}) {
  const pick = result.pick ? people.get(result.pick) : undefined;
  const next = useRef<HTMLButtonElement>(null);
  const points = useCountUp(scoring ? 0 : result.points, 0);
  useEffect(() => {
    if (!scoring) next.current?.focus({ preventScroll: true });
  }, [scoring]);
  const famous = answers[0]?.player;
  const deepest = answers[answers.length - 1]?.player;
  return (
    <section className="card dc-result" aria-live="polite">
      <div className="dc-result__points">
        <span className="dc-result__number">{scoring ? '…' : points}</span>
        <span className="dc-result__unit">points</span>
      </div>
      <p key={String(scoring)} className={`dc-tier dc-tier--${scoring ? 'none' : tierOf(result.points).id}`}>
        {scoring ? 'Counting today’s picks…' : pick ? tierOf(result.points).label : 'Out of time'}
      </p>
      {pick ? (
        <>
          <p className="dc-result__pick">
            <CountryBadge code={pick.country} name={pick.countryName} /> <strong>{pick.name}</strong>
          </p>
          <p className="small muted dc-result__why">✓ {standing(question, pick, data, day)}</p>
          {!scoring && tierOf(result.points).id === 'clever' ? (
            <p className="small dc-result__why">It looks like a deep cut, but others had the same idea.</p>
          ) : null}
        </>
      ) : null}
      {!scoring && famous && deepest ? (
        <p className="small muted dc-result__why">
          The obvious one: <strong>{famous.name}</strong>. A deep one: <strong>{deepest.name}</strong>.
        </p>
      ) : null}
      <button ref={next} type="button" className="btn btn--primary btn--lg btn--block" disabled={scoring} onClick={onNext}>
        {last ? 'See your dive' : 'Next question'}
      </button>
    </section>
  );
}

// -------------------------------------------------------------------- end --

function End({
  day,
  label,
  state,
  questions,
  people,
  data,
  onToday,
  onPoints,
}: {
  day: string;
  label: string;
  state: DayState;
  questions: readonly Question[];
  people: ReadonlyMap<string, RosterPlayer>;
  data: DeepCutData;
  onToday: (() => void) | null;
  onPoints: (points: readonly (number | null)[]) => void;
}) {
  const countdown = useCountdown();
  const counts = useCounts(day, true);
  const total = totalOf(state);
  const shown = useCountUp(total, 0);
  return (
    <div className="stack">
      <section className="card dc-result dc-result--end">
        <span className="dc-kicker">
          Deep Cut {label} · {shortDate(day)}
        </span>
        <div className="dc-result__points">
          <span className="dc-result__number">{depth(shown)}</span>
          <span className="dc-result__unit">deep</span>
        </div>
        <Depth state={state} />
        <ShareRound game={meta} lines={shareLines(label, state)} challenge={null} label="Share your dive" />
        {onToday ? (
          <button type="button" className="btn btn--primary btn--block" onClick={onToday}>
            Play today’s Deep Cut
          </button>
        ) : (
          <p className="small muted center dc-next">
            Next dive in <strong className="dc-next__clock">{countdown}</strong>
          </p>
        )}
      </section>

      <Leaderboard day={day} run={state.run} points={total} onPoints={onPoints} />

      <section className="stack-sm" aria-labelledby="dc-recap">
        <div id="dc-recap" className="card__title" style={{ marginBottom: 0 }}>
          Your answers
        </div>
        {counts === null ? (
          <p className="small muted" style={{ margin: 0 }}>
            Live counts unavailable: points here go by how well known each player is.
          </p>
        ) : null}
        {state.rounds.map((result, i) => (
          <Recap
            key={questions[i].id}
            number={i + 1}
            question={questions[i]}
            result={result}
            counts={counts?.[i] ?? null}
            people={people}
            data={data}
            day={day}
          />
        ))}
      </section>

      <Yesterday today={day} data={data} />

      <MoreGames />
    </div>
  );
}

/** One question of the dive, folded: what you named. Open: what everyone did, and what was there to find. */
function Recap({
  number,
  question,
  result,
  counts,
  people,
  data,
  day,
}: {
  number: number;
  question: Question;
  result: RoundResult;
  counts: Counts | null;
  people: ReadonlyMap<string, RosterPlayer>;
  data: DeepCutData;
  day: string;
}) {
  const [open, setOpen] = useState(false);
  const pick = result.pick ? people.get(result.pick) : undefined;
  return (
    <details className="card dc-all" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="dc-recap">
        <span className="dc-recap__text">
          <span className="small muted">
            {number}. {questionText(question)}
          </span>
          <strong>{pick ? pick.name : 'No answer'}</strong>
        </span>
        <span className={`dc-pip dc-pip--${tierOf(result.points).id}`}>{result.points}</span>
      </summary>
      {open ? <Everyone question={question} result={result} counts={counts} people={people} data={data} day={day} /> : null}
    </details>
  );
}

/** Rows of the answer list before "Show all". */
const FIRST_ROWS = 15;

/** Every right answer in one list: what people picked, most picked first, then the rest from the best known down. */
function Everyone({
  question,
  result,
  counts,
  people,
  data,
  day,
}: {
  question: Question;
  result: RoundResult;
  counts: Counts | null;
  people: ReadonlyMap<string, RosterPlayer>;
  data: DeepCutData;
  day: string;
}) {
  const answers = useMemo(() => answersFor(question, data, day), [question, data, day]);
  // The live counts, your pick in them even if it never reached the server or a cached read predates it.
  const rows = useMemo(() => {
    const got = counts ?? NO_COUNTS;
    return board(answers, result.pick && !got.picks[result.pick] ? withPick(got, result.pick) : got);
  }, [answers, counts, result.pick]);
  const total = rows.reduce((n, row) => n + row.picks, 0);
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  return (
    <div className="stack-sm">
      {result.misses.length ? (
        <ul className="list-reset dc-tries">
          {result.misses.map((id) => {
            const player = people.get(id);
            return player ? (
              <li key={id} className="dc-try dc-try--wrong">
                <span aria-hidden="true">✗</span> {standing(question, player, data, day)}
              </li>
            ) : null;
          })}
        </ul>
      ) : null}
      <div className="dc-kicker dc-kicker--muted">
        {plural(rows.length, 'right answer')} · {counts && total > 0 ? 'most picked first, then best known' : 'best known first'}
      </div>
      <ol className="list-reset dc-rows">
        {shown.map((row) => (
          <PickRow key={row.player.id} row={row} total={total} mine={row.player.id === result.pick} />
        ))}
      </ol>
      {shown.length < rows.length ? (
        <button type="button" className="btn btn--block" onClick={() => setAll(true)}>
          Show all {rows.length}
        </button>
      ) : null}
    </div>
  );
}

/** One right answer: the player, how many picked them today, and what they score now. */
function PickRow({ row, total, mine }: { row: Row; total: number; mine: boolean }) {
  return (
    <li className={`dc-row${mine ? ' dc-row--mine' : ''}`}>
      <span className="dc-row__name">
        <CountryBadge code={row.player.country} name={row.player.countryName} /> {row.player.name}
        {mine ? <span className="dc-row__you"> · you</span> : null}
      </span>
      <span className="dc-row__picks tiny muted">
        {row.picks > 0 && total > 0 ? `${percent(row.picks / total)} · ${plural(row.picks, 'pick')}` : ''}
      </span>
      <span className="dc-row__points">{row.points}</span>
    </li>
  );
}

/** Yesterday's questions and the name most people gave to each, folded away. Only once there has been a numbered yesterday. */
function Yesterday({ today, data }: { today: string; data: DeepCutData }) {
  const day = addDays(today, -1);
  const [open, setOpen] = useState(false);
  const counts = useCounts(day, open);
  const rows = useMemo(
    () =>
      counts
        ? questionsFor(day).map((question, i) => {
            const picked = board(answersFor(question, data, day), counts[i]).filter((row) => row.picks > 0);
            return { question, top: picked[0], total: picked.reduce((n, row) => n + row.picks, 0) };
          })
        : [],
    [counts, day, data],
  );
  if (deepCutNumber(day) < 1) return null;
  return (
    <details className="card dc-all" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Yesterday’s Deep Cut {deepCutLabel(day)}</summary>
      {counts === undefined ? (
        <p className="small muted">Loading…</p>
      ) : counts === null ? (
        <p className="small muted">Live counts unavailable.</p>
      ) : rows.every((row) => row.total === 0) ? (
        <p className="small muted">No answers counted.</p>
      ) : (
        <ol className="list-reset dc-rows">
          {rows.map(({ question, top, total }) => (
            <li key={question.id} className="dc-yesterday">
              <span className="small muted">{questionText(question)}</span>
              <span>
                {top ? (
                  <>
                    Most picked: <strong>{top.player.name}</strong>, {percent(top.picks / total)} of {plural(total, 'answer')}
                  </>
                ) : (
                  'Nobody had an answer.'
                )}
              </span>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

/** Somewhere to go after the day's dive. */
function MoreGames() {
  const games = START_HERE.slice(0, 3)
    .map((id) => getGame(id))
    .filter((game): game is GameMeta => Boolean(game) && !game!.hidden);
  return (
    <section className="stack-sm">
      <div className="card__title" style={{ marginBottom: 0 }}>
        While you wait
      </div>
      <div className="game-grid">
        {games.map((game) => (
          <GameCard key={game.id} game={game} />
        ))}
      </div>
    </section>
  );
}
