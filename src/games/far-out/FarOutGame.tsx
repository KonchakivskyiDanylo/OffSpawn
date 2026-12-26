import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { GameShell } from '@/components/GameShell';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { shortDate } from '@/daily/day';
import { useCountdown, useToday } from '@/daily/useDay';
import { getGame } from '@/games/registry';
import { CHALLENGE_PARAM, decodeChallenge } from '@/lib/challenge';
import { useLocalState } from '@/lib/storage';
import {
  answer, begin, farOutLabel, FIRST_SECONDS, FRESH, hasStarted, isOver, judge, keep, MAX_TOTAL, pointsFor,
  practiceQuestions, push, PUSH_BONUS, PUSH_SECONDS, questionsFor, ROUNDS, secondsIn, shareLines, stateKey, stopFor,
  STOPS, timeLeft, timeout, totalOf, type RoundResult, type Run,
} from './engine';
import type { Question } from './questions';
import './far-out.css';

const meta = getGame('far-out')!;
const newSeed = () => Math.random().toString(36).slice(2, 10);

const NOTE = (
  <p className="tiny faint">Questions and answers are OffSpawn’s own lists. Points are our estimate of how obvious each answer is.</p>
);

export default function FarOutGame() {
  const today = useToday();
  const [params] = useSearchParams();
  const challenge = useMemo(() => decodeChallenge(params.get(CHALLENGE_PARAM)), [params]);
  /** Null on the daily; a seed on a practice flight. */
  const [seed, setSeed] = useState<string | null>(challenge?.s ?? null);
  // Midnight does not take a flight away: the day moves on only while it is untouched.
  const [day, setDay] = useState(today);
  const [daily, setDaily] = useLocalState<Run>(stateKey(day), FRESH);
  const [practice, setPractice] = useState<Run>(FRESH);
  const untouched = !hasStarted(daily);
  useEffect(() => {
    if (untouched) setDay(today);
  }, [today, untouched]);

  const fly = () => {
    setPractice(FRESH);
    setSeed(newSeed());
  };
  const questions = useMemo(() => (seed ? practiceQuestions(seed) : questionsFor(day)), [seed, day]);

  return (
    <GameShell game={meta} dataNote={NOTE}>
      <div className="fo stack">
        <div className="fo-modes" role="group" aria-label="Which flight">
          <button type="button" aria-pressed={!seed} onClick={() => setSeed(null)}>
            Daily {farOutLabel(day)}
          </button>
          <button type="button" aria-pressed={Boolean(seed)} onClick={() => (seed ? undefined : fly())}>
            Practice
          </button>
        </div>
        {seed && challenge?.s === seed ? <ChallengeNote challenge={challenge} done={isOver(practice)} /> : null}
        <Flight
          key={seed ?? day}
          questions={questions}
          run={seed ? practice : daily}
          setRun={seed ? setPractice : setDaily}
          day={seed ? null : day}
          seed={seed}
          onPractice={fly}
          onToday={!seed && day !== today ? () => setDay(today) : null}
        />
      </div>
    </GameShell>
  );
}

type SetRun = (next: (prev: Run) => Run) => void;

function Flight({
  questions, run, setRun, day, seed, onPractice, onToday,
}: {
  questions: readonly Question[];
  run: Run;
  setRun: SetRun;
  day: string | null;
  seed: string | null;
  onPractice: () => void;
  onToday: (() => void) | null;
}) {
  const over = isOver(run);
  const [summary, setSummary] = useState(over);
  const [endedHere, setEndedHere] = useState(false);
  const playing = run.phase !== 'ready';
  const round = playing ? run.rounds.length : run.rounds.length - 1;
  const question = questions[Math.max(0, round)];
  const label = day ? farOutLabel(day) : 'Practice';

  const start = () => {
    if (!hasStarted(run)) sendStart('far-out', Boolean(day));
    setRun((prev) => begin(prev, Date.now()));
  };
  // A round that ends on this page load is recorded; reopening a finished day is not.
  useEffect(() => {
    if (playing) setEndedHere(true);
  }, [playing]);

  useRoundRecorder('far-out', endedHere && over, () => ({
    title: `Far Out ${label}`,
    data: 'own lists',
    setup: day ? { daily: day } : {},
    outcome: 'cleared',
    r: {
      points: totalOf(run),
      rounds: run.rounds.map((r, i) => ({ ...r, question: { id: questions[i].id, name: questions[i].text } })),
    },
  }));

  if (!hasStarted(run)) return <Intro label={label} day={day} onStart={start} />;
  if (over && summary) {
    return <End label={label} run={run} questions={questions} day={day} seed={seed} onPractice={onPractice} onToday={onToday} />;
  }
  return (
    <>
      <Route run={run} />
      <section className="card fo-question" aria-labelledby="fo-question">
        <span className="fo-kicker">
          Question {round + 1} of {ROUNDS}
        </span>
        <h2 id="fo-question">{question.text}</h2>
        {question.note ? <p className="small muted">{question.note}</p> : null}
        {run.deadline !== null ? <Clock key={run.phase} run={run} onTimeout={() => setRun(timeout)} /> : null}
      </section>
      {run.phase === 'first' || run.phase === 'push' ? (
        <Asking key={run.phase} question={question} run={run} setRun={setRun} />
      ) : run.phase === 'choice' ? (
        <Choice run={run} setRun={setRun} />
      ) : (
        <Landed
          result={run.rounds[round]}
          question={question}
          last={over}
          onNext={() => (over ? setSummary(true) : start())}
        />
      )}
    </>
  );
}

function Intro({ label, day, onStart }: { label: string; day: string | null; onStart: () => void }) {
  return (
    <section className="card fo-intro">
      <span className="fo-kicker">{day ? `Far Out ${label} · ${shortDate(day)}` : 'Practice flight'}</span>
      <h2>Skip the obvious answer.</h2>
      <ol className="list-reset fo-steps">
        <li>
          <span aria-hidden="true">💡</span>
          <span>
            <strong>Name one.</strong> {ROUNDS} questions, {FIRST_SECONDS} seconds each. Any right answer scores.
          </span>
        </li>
        <li>
          <span aria-hidden="true">🌌</span>
          <span>
            <strong>Rarer is worth more.</strong> 10 points for the obvious one, 100 for the one nobody thinks of.
          </span>
        </li>
        <li>
          <span aria-hidden="true">🔥</span>
          <span>
            <strong>Keep it or push on.</strong> Find a rarer answer for a quarter extra, or lose half.
          </span>
        </li>
      </ol>
      <button type="button" className="btn btn--lg btn--block fo-go" onClick={onStart}>
        Lift off
      </button>
    </section>
  );
}

/** The flight so far: a rocket along the route, and the stops it passes. */
function Route({ run }: { run: Run }) {
  const total = totalOf(run);
  const at = Math.min(100, (100 * total) / MAX_TOTAL);
  return (
    <div className="fo-route">
      <div className="fo-route__line">
        <strong>{total} points</strong>
        <span className="small muted">
          {run.rounds.length}/{ROUNDS} done
        </span>
      </div>
      <div className="fo-track" role="img" aria-label={`${total} of ${MAX_TOTAL} points: at ${stopFor(total).name}`}>
        <span className="fo-track__fill" style={{ width: `${at}%` }} />
        {STOPS.slice(1).map((stop) => (
          <span
            key={stop.short}
            className={`fo-stop${total >= stop.from ? ' fo-stop--on' : ''}`}
            style={{ left: `${(100 * stop.from) / MAX_TOTAL}%` }}
          >
            <span>{stop.icon}</span>
            <small>{stop.short}</small>
          </span>
        ))}
        <span className="fo-track__ship" style={{ left: `${at}%` }} />
      </div>
    </div>
  );
}

function Clock({ run, onTimeout }: { run: Run; onTimeout: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const left = timeLeft(run, now);
  const latest = useRef(onTimeout);
  latest.current = onTimeout;
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 100);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    if (left <= 0) latest.current();
  }, [left]);
  const seconds = Math.ceil(left / 1000);
  return (
    <div className={`fo-clock${seconds <= 5 ? ' fo-clock--low' : ''}`}>
      <div aria-hidden="true">
        <span style={{ width: `${left / (secondsIn(run.phase) * 10)}%` }} />
      </div>
      <strong role="timer" aria-label={`${seconds} seconds left`}>
        {seconds}
      </strong>
    </div>
  );
}

function Asking({ question, run, setRun }: { question: Question; run: Run; setRun: SetRun }) {
  const [text, setText] = useState('');
  const [misses, setMisses] = useState<{ id: number; line: string }[]>([]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus({ preventScroll: true }), []);

  const submit = useCallback(() => {
    const typed = text.trim();
    if (!typed || timeLeft(run, Date.now()) <= 0) return;
    const verdict = judge(question, typed);
    setText('');
    input.current?.focus({ preventScroll: true });
    if (verdict.kind === 'right') {
      const { name } = verdict.answer;
      // The same answer twice in a push is a slip, not a second answer.
      if (run.held?.answer === name) {
        setMisses((prev) => [{ id: prev.length, line: `${name} is the one you are holding` }, ...prev]);
        return;
      }
      setRun((prev) => answer(prev, name, pointsFor(question, verdict.answer)));
      return;
    }
    const line = verdict.kind === 'wrong' ? `${verdict.answer.name} does not fit` : `“${typed}” is not one we know`;
    setMisses((prev) => [{ id: prev.length, line }, ...prev]);
  }, [text, run, question, setRun]);

  return (
    <div className="stack-sm">
      {run.held ? (
        <p className="fo-held">
          Beat <strong>{run.held.answer}</strong> ({run.held.points}). Miss and you keep {Math.floor(run.held.points / 2)}.
        </p>
      ) : null}
      <form
        className="input-row"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <input
          ref={input}
          className="input"
          value={text}
          maxLength={60}
          onChange={(event) => setText(event.target.value)}
          placeholder={run.held ? 'Something rarer…' : 'Your answer…'}
          aria-label="Your answer"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
        />
        <button type="submit" className="btn fo-go" disabled={!text.trim()}>
          Send
        </button>
      </form>
      <ul className="list-reset fo-misses" aria-live="polite" aria-label="Wrong answers">
        {misses.slice(0, 4).map((miss) => (
          <li key={miss.id}>✗ {miss.line}</li>
        ))}
      </ul>
    </div>
  );
}

function Choice({ run, setRun }: { run: Run; setRun: SetRun }) {
  const held = run.held!;
  return (
    <section className="card fo-choice" aria-live="polite">
      <p className="fo-choice__answer">
        <strong>{held.answer}</strong> is right
      </p>
      <p className="fo-big">{held.points}</p>
      <div className="fo-choice__buttons">
        <button type="button" className="btn btn--lg" onClick={() => setRun(keep)}>
          <span>
            Keep {held.points}
            <small>Safe</small>
          </span>
        </button>
        <button type="button" className="btn btn--lg fo-go" onClick={() => setRun((prev) => push(prev, Date.now()))}>
          <span>
            Push on
            <small>
              {PUSH_SECONDS} s · up to {100 * PUSH_BONUS}, or {Math.floor(held.points / 2)}
            </small>
          </span>
        </button>
      </div>
    </section>
  );
}

function story(result: RoundResult): string {
  if (!result.first) return 'Out of time';
  if (!result.pushed) return result.points >= 100 ? 'As rare as it gets' : `You kept ${result.first}`;
  if (!result.second) return `Out of time: half of ${result.first} is left`;
  return result.won ? `${result.second} beat ${result.first}` : `${result.second} was no rarer than ${result.first}`;
}

/** A few answers to learn from. */
function rarest(question: Question, count = 4) {
  return [...question.answers].sort((a, b) => b.obscurity - a.obscurity).slice(0, count);
}

function Landed({ result, question, last, onNext }: { result: RoundResult; question: Question; last: boolean; onNext: () => void }) {
  const next = useRef<HTMLButtonElement>(null);
  useEffect(() => next.current?.focus({ preventScroll: true }), []);
  return (
    <section className="card fo-choice" aria-live="polite">
      <p className="fo-choice__answer">{story(result)}</p>
      <p className="fo-big">+{result.points}</p>
      <p className="small muted">
        Some of the rarest: {rarest(question).map((fact) => fact.name).join(', ')}.
      </p>
      <button ref={next} type="button" className="btn btn--lg btn--block fo-go" onClick={onNext}>
        {last ? 'See how far you got' : 'Next question'}
      </button>
    </section>
  );
}

function End({
  label, run, questions, day, seed, onPractice, onToday,
}: {
  label: string;
  run: Run;
  questions: readonly Question[];
  day: string | null;
  seed: string | null;
  onPractice: () => void;
  onToday: (() => void) | null;
}) {
  const countdown = useCountdown();
  const total = totalOf(run);
  const stop = stopFor(total);
  return (
    <>
      <section className="card fo-choice">
        <span className="fo-kicker">Far Out {label}</span>
        <p className="fo-end__icon" aria-hidden="true">
          {stop.icon}
        </p>
        <h2>You reached {stop.name}</h2>
        <Route run={run} />
        <ShareRound
          game={meta}
          lines={shareLines(label, run)}
          challenge={seed ? { s: seed, b: `${total} points` } : null}
          label={seed ? 'Challenge a friend' : 'Share your flight'}
        />
        {onToday ? (
          <button type="button" className="btn btn--block fo-go" onClick={onToday}>
            Fly today’s
          </button>
        ) : (
          <button type="button" className="btn btn--block fo-go" onClick={onPractice}>
            {seed ? 'Fly again' : 'Practice flight'}
          </button>
        )}
        {day && !onToday ? <p className="small muted">Next daily in {countdown}</p> : null}
      </section>
      <section className="stack-sm" aria-label="Your answers">
        {run.rounds.map((result, i) => (
          <details key={questions[i].id} className="card fo-recap">
            <summary>
              <span>
                <span className="small muted">{questions[i].text}</span>
                <strong>{[result.first, result.second].filter(Boolean).join(' → ') || 'No answer'}</strong>
              </span>
              <span className="fo-recap__points">{result.points}</span>
            </summary>
            <AllAnswers question={questions[i]} result={result} />
          </details>
        ))}
      </section>
    </>
  );
}

function AllAnswers({ question, result }: { question: Question; result: RoundResult }) {
  const rows = useMemo(
    () => question.answers.map((fact) => ({ fact, points: pointsFor(question, fact) })).sort((a, b) => b.points - a.points),
    [question],
  );
  return (
    <ul className="list-reset fo-answers">
      {rows.map(({ fact, points }) => (
        <li key={fact.id} className={fact.name === result.first || fact.name === result.second ? 'fo-answers__mine' : ''}>
          {fact.name} <span>{points}</span>
        </li>
      ))}
    </ul>
  );
}
