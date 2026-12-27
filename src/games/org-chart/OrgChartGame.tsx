import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { GuessChips } from '@/components/ClueControls';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Hearts, OptionCard, OptionGrid, Stat } from '@/components/ui';
import { clueGrid } from '@/daily/clue-round';
import type { Bios } from '@/data/liquipedia/bios';
import type { Org, Orgs } from '@/data/liquipedia/orgs';
import type { Roster } from '@/data/liquipedia/roster';
import { useBios } from '@/data/liquipedia/useBios';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame } from '@/games/registry';
import { cluesLeft, giveUp, skip } from '@/games/shared/clue-round';
import { heartsLeft, submitGuess } from '@/games/shared/heart-round';
import { dealFresh, LEVEL_IDS, LEVEL_LABEL, type Level } from '@/games/shared/levels';
import { LIVES } from '@/games/shared/lives';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { avatarColors, initials } from '@/lib/text';
import { moneyShort, plural } from '@/lib/format';
import {
  canHint,
  createGame,
  FACT_IDS,
  factOf,
  LEVELS,
  orgPool,
  record as roundRecord,
  takeHint,
  tenure,
  type ClueStyle,
  type FactId,
  type GameState,
} from './engine';
import './org-chart.css';

const meta = getGame('org-chart')!;

const DIFFICULTIES: LevelOption<Level>[] = [
  { id: 'easy', label: LEVEL_LABEL.easy, hint: `The ${LEVELS.easy.top} richest organisations.` },
  { id: 'medium', label: LEVEL_LABEL.medium, hint: `The top ${LEVELS.medium.top}.` },
  { id: 'hard', label: LEVEL_LABEL.hard, hint: 'Any org with a Liquipedia page.' },
];

const STYLES: { id: ClueStyle; label: string; hint: string }[] = [
  { id: 'dates', label: '📅 Full dates', hint: 'When each player joined and when they left.' },
  { id: 'joined', label: '✍️ Joined', hint: 'Only when they joined.' },
  { id: 'names', label: '🙈 Names only', hint: 'Just the players.' },
];

const STYLE_LABEL: Record<ClueStyle, string> = { dates: 'Dates', joined: 'Joined', names: 'Names' };

export default function OrgChartGame() {
  const { roster, error: rosterError } = useRoster();
  const { orgs, error: orgsError } = useOrgs();
  const { bios } = useBios();
  return (
    <LiquipediaGate error={rosterError ?? orgsError} ready={Boolean(roster && orgs && bios)}>
      {roster && orgs && bios ? <Game roster={roster} orgs={orgs} bios={bios} /> : null}
    </LiquipediaGate>
  );
}

/**
 * The round a friend's challenge link names: their org, clue style and seed,
 * so the same players come up in the same order. The org is looked up by id
 * rather than dealt, so this browser's own rotation does not move. Null when
 * the link names no org that can be a round here.
 */
function fromChallenge(
  challenge: Challenge | null,
  orgs: Orgs,
  roster: Roster,
  bios: Bios,
): { level: Level; style: ClueStyle; game: GameState } | null {
  if (!challenge) return null;
  const org = orgPool(orgs, roster, 'hard').find((candidate) => candidate.id === challenge.s);
  if (!org) return null;
  const style = option(challenge, 'style', STYLES.map((entry) => entry.id), 'dates');
  return {
    level: option(challenge, 'level', LEVEL_IDS, 'easy'),
    style,
    game: createGame(org, roster, bios, style, String(challenge.o?.seed ?? '')),
  };
}

function Game({ roster, orgs, bios }: { roster: Roster; orgs: Orgs; bios: Bios }) {
  const { pools } = usePools();
  const { challenge, clear } = useChallenge();
  // A friend's link opens straight on their org; a link to one we cannot deal opens the setup.
  const [opened] = useState(() => fromChallenge(challenge, orgs, roster, bios));
  /** The challenge this round is, until the player deals one of their own (`clear`). */
  const friend = opened ? challenge : null;
  const [level, setLevel] = useState<Level>(opened?.level ?? 'easy');
  const [style, setStyle] = useState<ClueStyle>(opened?.style ?? 'dates');
  const [game, setGame] = useState<GameState | null>(opened?.game ?? null);
  const [error, setError] = useState<string | null>(null);
  /** Every org with a page is a guess, not just the level's: the box must not narrow it for you. */
  const guessable = useMemo(() => orgs.orgs.filter((org) => org.hasPage), [orgs]);

  const counted = useRef(false);
  useEffect(() => {
    // Once: StrictMode runs a mount effect twice in development.
    if (!opened || counted.current) return;
    counted.current = true;
    sendStart('org-chart', false);
  }, [opened]);

  useRoundRecorder('org-chart', game !== null && game.status !== 'playing', () => ({
    title: `Org Chart — ${game!.secret.name}`,
    data: orgs.generated,
    setup: { level, mode: game!.style, ...(friend ? { challenge: true } : {}) },
    ...roundRecord(game!),
  }));

  const start = useCallback(() => {
    clear();
    const org = dealFresh(meta.id, [level], orgPool(orgs, roster, level));
    if (!org) {
      setError('No organisation at this level has enough players on record.');
      return;
    }
    setError(null);
    sendStart('org-chart', false);
    setGame(createGame(org, roster, bios, style));
  }, [orgs, roster, bios, level, style, clear]);

  if (!game) {
    return (
      <GameShell game={meta}>
        <div className="stack">
          <LevelSetup
            pools={pools}
            event={null}
            levels={DIFFICULTIES}
            value={level}
            onChange={setLevel}
            onStart={start}
            extra={
              <section className="card stack">
                <div className="card__title">Clues</div>
                <OptionGrid>
                  {STYLES.map((option) => (
                    <OptionCard
                      key={option.id}
                      label={option.label}
                      hint={option.hint}
                      selected={(bios.dated ? style : 'names') === option.id}
                      disabled={option.id !== 'names' && !bios.dated}
                      onClick={() => setStyle(option.id)}
                    />
                  ))}
                </OptionGrid>
                {bios.dated ? null : (
                  <p className="tiny faint" style={{ margin: 0 }}>
                    The dates arrive with the next data build (bios.json). Until then, names only.
                  </p>
                )}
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

  const finished = game.status !== 'playing';
  const newest = finished ? -1 : game.revealed - 1;
  const hintable = FACT_IDS.filter((id) => canHint(game, id));

  return (
    <GameShell
      game={meta}
      dataNote={<RosterNote />}
      toolbar={
        <>
          <button type="button" className="icon-btn" onClick={start}>
            ↺ New org
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              clear();
              setGame(null);
            }}
          >
            ⚙ Setup
          </button>
        </>
      }
    >
      <div className="stack">
        <ChallengeNote challenge={finished ? null : friend} />
        <div className="stats">
          <Stat label="Clues used" value={`${finished ? game.earned : game.revealed}/${game.clues.length}`} />
          <Stat label="Hearts" value={<Hearts left={heartsLeft(game)} total={LIVES} />} />
          <Stat label="Clues show" value={STYLE_LABEL[game.style]} />
        </div>

        <section className="card oc-board">
          <Crest org={game.secret} open={finished} facts={game.hints} />
          <ol className="oc-tree list-reset" aria-label="Players">
            {game.clues.map((clue, index) => {
              const hidden = index >= game.revealed;
              const late = finished && index >= game.earned;
              return (
                <li
                  key={clue.player.id}
                  className={`oc-node${hidden ? ' oc-node--hidden' : ''}${index === newest ? ' oc-node--new' : ''}${late ? ' oc-node--late' : ''}`}
                >
                  {hidden ? (
                    <span className="oc-node__name" aria-label="Not revealed yet">
                      ?
                    </span>
                  ) : (
                    <>
                      <span className="oc-node__name">{clue.player.name}</span>
                      {tenure(clue, game.style) ? (
                        <span className={`oc-node__when${clue.current ? ' oc-node__when--now' : ''}`}>
                          {tenure(clue, game.style)}
                        </span>
                      ) : null}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
          {hintable.length ? (
            <div className="board-hints">
              {hintable.map((id) => (
                <button key={id} type="button" className="btn btn--ghost" onClick={() => setGame(takeHint(game, id))}>
                  {FACTS[id].button} (−1 ♥)
                </button>
              ))}
            </div>
          ) : null}
        </section>

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={
                game.status === 'won'
                  ? `Got it in ${plural(game.earned, 'clue')}!`
                  : game.gaveUp
                    ? 'Round over'
                    : 'Out of hearts'
              }
            >
              The organisation was <strong>{game.secret.name}</strong>
              {game.secret.region ? `, ${game.secret.region}` : ''} — {moneyShort(game.secret.earnings)} in prize money,{' '}
              {plural(game.secret.ever.length, 'player')} on record.
            </Banner>
            <ChallengeNote challenge={friend} done />
            <ShareRound
              game={meta}
              lines={shareLines(game, level)}
              challenge={{ s: game.secret.id, o: { level, style: game.style, seed: game.seed }, b: `${score(game)} clues` }}
            />
            <button type="button" className="btn btn--primary btn--lg btn--block" onClick={start}>
              Next org
            </button>
          </div>
        ) : (
          <div className="stack-sm">
            <PlayerSearch
              players={guessable}
              onPick={(org) => setGame(submitGuess(game, org))}
              exclude={new Set(game.guesses.map((g) => g.id))}
              placeholder="Guess an organisation…"
              autoFocus
            />
            <div className="action-pair">
              <button type="button" className="btn" onClick={() => setGame(skip(game))} disabled={cluesLeft(game) === 0}>
                {cluesLeft(game) > 0 ? `Skip to the next player (${cluesLeft(game)} left)` : 'All players revealed'}
              </button>
              <GiveUpButton onGiveUp={() => setGame(giveUp(game))} variant="danger" />
            </div>
          </div>
        )}

        <GuessChips guesses={game.guesses} secretId={game.secret.id} />
      </div>
    </GameShell>
  );
}

/** "4/11" — the clues it took, X for a miss, as the daily clue games score. */
function score(game: GameState): string {
  return `${game.status === 'won' ? game.earned : 'X'}/${game.clues.length}`;
}

/** What Share sends: how many clues it took, never which org it was. */
function shareLines(game: GameState, level: Level): string[] {
  const result = game.status === 'won' ? `got it in ${score(game)} clues` : `missed it: ${score(game)} clues`;
  // `clueGrid` reads only ids off the steps, which an org has as well as a player.
  return [
    `${LEVEL_LABEL[level]} · ${STYLE_LABEL[game.style]} · ${result}`,
    ...(game.hints.length ? [`with ${plural(game.hints.length, 'hint')}`] : []),
    ...clueGrid(game as unknown as Parameters<typeof clueGrid>[0]),
  ];
}

const FACTS: Record<FactId, { button: string; label: string }> = {
  region: { button: '🌍 Its region', label: 'Region' },
  founded: { button: '📅 Year founded', label: 'Founded' },
  earnings: { button: '💰 Prize money', label: 'Prize money' },
};

/** The org at the top of the chart: a crest with a question mark until the round is over, and the facts asked for. */
function Crest({ org, open, facts }: { org: Org; open: boolean; facts: readonly FactId[] }) {
  const [from, to] = open ? avatarColors(org.id) : ['var(--surface-3)', 'var(--surface-2)'];
  return (
    <div className="oc-crest">
      <div className="oc-crest__badge" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }} aria-hidden="true">
        {open ? initials(org.name) : '?'}
      </div>
      <div className="oc-crest__name">{open ? org.name : 'Unknown organisation'}</div>
      {facts.length ? (
        <dl className="oc-facts" aria-live="polite">
          {facts.map((id) => (
            <div key={id} className="oc-fact">
              <dt>{FACTS[id].label}</dt>
              <dd>{factOf(org, id)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </div>
  );
}
