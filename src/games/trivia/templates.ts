import type { Stint } from '@/data/liquipedia/bios';
import type { HeadlineEvent } from '@/data/liquipedia/facts';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import { dayMonthYear, money, monthYear, ordinal, plural } from '@/lib/format';
import { pick, sample, shuffle, type Rng } from '@/lib/rng';
import { normalizeName } from '@/lib/text';
import {
  andNames,
  byNumber,
  companions,
  countryOption,
  distinctBy,
  type Draft,
  isCurrent,
  type Kind,
  nearNumbers,
  type Option,
  orgOption,
  playerOption,
  stintPhrase,
  stintsAt,
  strangerOrgs,
  type Subject,
  teamKey,
  teamOption,
  type Template,
  threeFrom,
  wholeTeam,
} from './kit';
import { type Ctx, eventDated, eventTitle, fameOf, inSentence, RANK, TIERS, type Topic, type TriviaEvent } from './context';

// -------------------------------------------------------------- templates --

/** 1. Which country does X represent? */
const country: Template = {
  kind: 'country',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.countryName && player.region && ctx.plain(player.id))
      .map((player) => ({
        kind: 'country',
        key: `country:${player.id}`,
        group: `country:${player.id}`,
        fame: player.tier,
        topics: ['countries'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const answer = player.countryName!;
    // Wrong answers from the player's own region, its biggest countries first:
    // a French player is set against Germany and Poland, not Fiji.
    const local = (ctx.countriesByRegion.get(player.region!) ?? []).slice(0, 12);
    const candidates = (local.length >= 5 ? local : [...local, ...(ctx.countriesByRegion.get('Europe') ?? []).slice(0, 10)])
      .filter((name) => !ctx.hasNationality(player.id, name))
      .map(countryOption);
    const wrong = threeFrom(rng, countryOption(answer), candidates);
    if (!wrong) return null;
    return {
      text: `Which country does ${ctx.name(player.id)} represent?`,
      right: countryOption(answer),
      wrong,
      explanation: `${ctx.name(player.id)} represents ${inSentence(answer)} and competes in ${inSentence(player.region!)}.`,
    };
  },
};

/** 12. Which region does X compete in? */
const region: Template = {
  kind: 'region',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.region && ctx.plain(player.id))
      .map((player) => ({
        kind: 'region',
        key: `region:${player.id}`,
        group: `region:${player.id}`,
        fame: player.tier,
        topics: ['countries'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const right: Option = { id: player.region!, label: player.region! };
    const wrong = threeFrom(
      rng,
      right,
      ctx.regions.map((name) => ({ id: name, label: name })),
    );
    if (!wrong) return null;
    return {
      text: `Which region does ${ctx.name(player.id)} compete in?`,
      right,
      wrong,
      explanation: `${ctx.name(player.id)}${player.countryName ? `, from ${inSentence(player.countryName)},` : ''} competes in ${inSentence(player.region!)}.`,
    };
  },
};

/** 15. Which of these players does not represent COUNTRY? The odd one out is the subject. */
const notFrom: Template = {
  kind: 'not-from',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.countryName && player.region && ctx.plain(player.id))
      .map((player) => ({
        kind: 'not-from',
        key: `not-from:${player.id}`,
        group: `country:${player.id}`,
        fame: player.tier,
        topics: ['countries'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const odd = ctx.byId.get(subject.ask.player!)!;
    const pool = ctx.pool(odd.tier, odd.region);
    // A country of the same region with three players of the same fame: three
    // Germans and a Pole, not three Germans and a Brazilian.
    const countries = (ctx.countriesByRegion.get(odd.region!) ?? []).filter(
      (name) =>
        !ctx.hasNationality(odd.id, name) &&
        pool.filter((player) => player.countryName === name && player.id !== odd.id).length >= 3,
    );
    if (countries.length === 0) return null;
    const target = pick(rng, countries.slice(0, 6));
    const three = companions(rng, pool, odd.id, 3, (player) => player.countryName === target && ctx.plain(player.id));
    if (three.length !== 3) return null;
    return {
      text: `Which of these players does not represent ${inSentence(target)}?`,
      right: playerOption(ctx, odd.id, false),
      wrong: three.map((player) => playerOption(ctx, player.id, false)),
      explanation: `${ctx.name(odd.id)} represents ${inSentence(odd.countryName!)}; ${andNames(three.map((p) => ctx.name(p.id)))} represent ${inSentence(target)}.`,
      ask: { country: target },
    };
  },
};

/** 4. What is X's real name? */
const realName: Template = {
  kind: 'real-name',
  bios: true,
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => {
        const real = ctx.data.bios?.realName(player.id);
        return real && normalizeName(real) !== normalizeName(player.name);
      })
      .map((player) => ({
        kind: 'real-name',
        key: `real-name:${player.id}`,
        group: `real-name:${player.id}`,
        fame: player.tier,
        topics: [],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const bios = ctx.data.bios!;
    const player = ctx.byId.get(subject.ask.player!)!;
    const answer = bios.realName(player.id)!;
    const words = answer.split(/\s+/).length;
    const nameOf = (other: RosterPlayer) => bios.realName(other.id);
    // Names from the same country, and the same number of words where there
    // are enough: "Peter Kata" among three two-word American names.
    const sameCountry = ctx.data.roster.players.filter(
      (other) => other.id !== player.id && other.countryName === player.countryName && nameOf(other),
    );
    const shaped = sameCountry.filter((other) => nameOf(other)!.split(/\s+/).length === words);
    const pool = shaped.length >= 6 ? shaped : sameCountry.length >= 6 ? sameCountry : ctx.notable.filter((other) => other.region === player.region && other.id !== player.id && nameOf(other));
    const right: Option = { id: answer, label: answer };
    const wrong = threeFrom(
      rng,
      right,
      sample(rng, pool, 40)
        .map((other) => nameOf(other)!)
        .filter((name) => normalizeName(name) !== normalizeName(answer))
        .map((name) => ({ id: name, label: name })),
    );
    if (!wrong) return null;
    return {
      text: `What is ${ctx.name(player.id)}'s real name?`,
      right,
      wrong,
      explanation: `${answer} competes as ${ctx.name(player.id)}${player.countryName ? `, for ${inSentence(player.countryName)}` : ''}.`,
    };
  },
};

/** 2. Which organisation has X played for? One subject per player and org they were at. */
const orgEver: Template = {
  kind: 'org-ever',
  subjects: (ctx) =>
    ctx.notable.flatMap((player) =>
      [...ctx.orgsOf(player.id)]
        .filter((org) => ctx.data.orgs.get(org)?.hasPage)
        .map(
          (org): Subject => ({
            kind: 'org-ever',
            key: `org-ever:${player.id}:${org}`,
            group: `org:${player.id}`,
            fame: fameOf(player.tier, ctx.orgFame(org)),
            topics: ['orgs'],
            about: [player.id],
            ask: { player: player.id, org },
          }),
        ),
    ),
  build(ctx, subject, rng) {
    const { player: id, org } = subject.ask as { player: string; org: string };
    const player = ctx.byId.get(id)!;
    const wrong = threeFrom(rng, orgOption(ctx, org), strangerOrgs(ctx, id, player.region));
    if (!wrong) return null;
    return {
      text: `Which organisation has ${ctx.name(id)} played for?`,
      right: orgOption(ctx, org),
      wrong,
      explanation: `${ctx.name(id)} ${isCurrent(ctx, id, org) ? 'plays' : 'played'} for ${ctx.orgLabel(org)}${stintPhrase(stintsAt(ctx, id, org), isCurrent(ctx, id, org))}.`,
    };
  },
};

const YEAR_START = (year: number) => `${year}-01-01`;
const YEAR_END = (year: number) => `${year}-12-31`;
const DAY = 86_400_000;

/**
 * The org a player was on in `year`, when the record says so beyond doubt:
 * exactly one stint touching the year, with both its ends known (or still
 * running), covering at least two months of it. Any stint with an unknown
 * end, any org the who-ever-played lists name without a dated stint, makes
 * the year unanswerable rather than guessed.
 */
export function orgInYear(ctx: Ctx, player: string, year: number): { org: string; stint: Stint } | null {
  const bios = ctx.data.bios;
  if (!bios?.dated) return null;
  const stints = bios.stintsOf(player);
  if ([...ctx.orgsOf(player)].some((org) => !stints.some((stint) => stint.org === org))) return null;
  const start = YEAR_START(year);
  const end = YEAR_END(year);
  const touching = stints.filter((stint) => {
    const from = stint.from ?? '0000-00-00';
    const to = stint.to ?? (isCurrent(ctx, player, stint.org) ? ctx.on : '9999-12-31');
    return from <= end && to >= start;
  });
  if (touching.length !== 1) return null;
  const [stint] = touching;
  if (!stint.from) return null;
  const to = stint.to ?? (isCurrent(ctx, player, stint.org) ? ctx.on : null);
  if (!to) return null;
  const overlap = (Date.parse(to < end ? to : end) - Date.parse(stint.from > start ? stint.from : start)) / DAY;
  if (overlap < 60) return null;
  if (!ctx.data.orgs.get(stint.org)?.hasPage) return null;
  return { org: stint.org, stint };
}

/** 3. Which organisation was X on in YEAR? */
const orgYear: Template = {
  kind: 'org-year',
  bios: true,
  subjects: (ctx) => {
    if (!ctx.data.bios?.dated) return [];
    const out: Subject[] = [];
    for (const player of ctx.notable) {
      for (let year = 2018; year <= ctx.year; year++) {
        const found = orgInYear(ctx, player.id, year);
        if (!found) continue;
        out.push({
          kind: 'org-year',
          key: `org-year:${player.id}:${year}`,
          group: `org:${player.id}`,
          fame: fameOf(player.tier, ctx.orgFame(found.org)),
          topics: ['orgs'],
          about: [player.id],
          ask: { player: player.id, year, org: found.org },
        });
      }
    }
    return out;
  },
  build(ctx, subject, rng) {
    const { player: id, year, org } = subject.ask as { player: string; year: number; org: string };
    const player = ctx.byId.get(id)!;
    // The player's other orgs make the best wrong answers — they were there,
    // just not that year, which `orgInYear` has already made sure of.
    const own = [...ctx.orgsOf(id)]
      .filter((other) => other !== org && ctx.data.orgs.get(other)?.hasPage)
      .map((other) => orgOption(ctx, other));
    const right = orgOption(ctx, org);
    const mine = shuffle(rng, own).slice(0, 2);
    const rest = threeFrom(rng, right, [...strangerOrgs(ctx, id, player.region)].filter((o) => !mine.some((m) => m.id === o.id)));
    if (!rest) return null;
    const wrong = [...mine, ...rest].slice(0, 3);
    const stint = orgInYear(ctx, id, year)!.stint;
    return {
      text: `Which organisation was ${ctx.name(id)} on in ${year}?`,
      right,
      wrong,
      explanation: `${ctx.name(id)} was on ${ctx.orgLabel(org)}${stintPhrase([stint], isCurrent(ctx, id, org))}.`,
    };
  },
};

/** The one org a player is on today, when orgs.json and the roster agree on it. */
export function currentOrg(ctx: Ctx, player: string): string | null {
  const team = ctx.byId.get(player)?.team;
  if (!team) return null;
  const current = ctx.data.orgs.orgs.filter((org) => org.current.includes(player));
  if (current.length !== 1 || !current[0].hasPage) return null;
  const flat = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  return flat(ctx.orgLabel(current[0].id)) === flat(team) ? current[0].id : null;
}

/** Extra: Which organisation does X play for now? */
const orgNow: Template = {
  kind: 'org-now',
  subjects: (ctx) =>
    ctx.notable.flatMap((player): Subject[] => {
      const org = currentOrg(ctx, player.id);
      return org
        ? [
            {
              kind: 'org-now',
              key: `org-now:${player.id}`,
              group: `org:${player.id}`,
              fame: fameOf(player.tier, ctx.orgFame(org)),
              topics: ['orgs'],
              about: [player.id],
              ask: { player: player.id, org },
            },
          ]
        : [];
    }),
  build(ctx, subject, rng) {
    const { player: id, org } = subject.ask as { player: string; org: string };
    const player = ctx.byId.get(id)!;
    const right = orgOption(ctx, org);
    // Former orgs first: "which of these is their team now" is a real question
    // when two of the others are teams they used to be on.
    const former = [...ctx.orgsOf(id)]
      .filter((other) => other !== org && ctx.data.orgs.get(other)?.hasPage && !isCurrent(ctx, id, other))
      .map((other) => orgOption(ctx, other));
    const mine = shuffle(rng, former).slice(0, 2);
    const rest = threeFrom(rng, right, strangerOrgs(ctx, id, player.region).filter((o) => !mine.some((m) => m.id === o.id)));
    if (!rest) return null;
    return {
      text: `Which organisation does ${ctx.name(id)} play for now?`,
      right,
      wrong: [...mine, ...rest].slice(0, 3),
      explanation: `${ctx.name(id)} plays for ${ctx.orgLabel(org)}${stintPhrase(stintsAt(ctx, id, org).slice(-1), true)}.`,
    };
  },
};

/** Extra: Which of these players has played for ORG? */
const orgMember: Template = {
  kind: 'org-member',
  subjects: (ctx) =>
    ctx.notableOrgs.slice(0, 120).flatMap((org) =>
      org.ever
        .filter((id) => ctx.isNotable(id))
        .map(
          (id): Subject => ({
            kind: 'org-member',
            key: `org-member:${org.id}:${id}`,
            group: `org-member:${org.id}`,
            also: [`org:${id}`],
            fame: fameOf(ctx.byId.get(id)!.tier, ctx.orgFame(org.id)),
            topics: ['orgs'],
            about: [id],
            ask: { player: id, org: org.id },
          }),
        ),
    ),
  build(ctx, subject, rng) {
    const { player: id, org } = subject.ask as { player: string; org: string };
    const player = ctx.byId.get(id)!;
    const members = new Set([...(ctx.data.orgs.get(org)?.ever ?? []), ...(ctx.data.bios?.membersOf(org).keys() ?? [])]);
    const three = companions(rng, ctx.pool(player.tier, player.region), id, 3, (other) => !members.has(other.id) && !ctx.orgsOf(other.id).has(org));
    if (three.length !== 3) return null;
    return {
      text: `Which of these players has played for ${ctx.orgLabel(org)}?`,
      right: playerOption(ctx, id),
      wrong: three.map((other) => playerOption(ctx, other.id)),
      explanation: `${ctx.name(id)} ${isCurrent(ctx, id, org) ? 'plays' : 'played'} for ${ctx.orgLabel(org)}${stintPhrase(stintsAt(ctx, id, org), isCurrent(ctx, id, org))}.`,
    };
  },
};

/** 18. Which of these organisations has won the most prize money? */
const orgEarnings: Template = {
  kind: 'org-earnings',
  subjects: (ctx) =>
    ctx.notableOrgs.slice(0, 150).map((org) => ({
      kind: 'org-earnings',
      key: `org-earnings:${org.id}`,
      group: 'org-earnings',
      fame: ctx.orgFame(org.id),
      topics: ['orgs'],
      about: [],
      ask: { org: org.id },
    })),
  build(ctx, subject, rng) {
    const orgs = ctx.notableOrgs;
    const index = orgs.findIndex((org) => org.id === subject.ask.org);
    // Neighbours in the money table, so four orgs of a size: FaZe against NRG,
    // not FaZe against a team with $100K.
    const window = orgs.slice(Math.max(0, index - 12), index + 13).filter((org) => org.id !== subject.ask.org);
    for (let attempt = 0; attempt < 8; attempt++) {
      const four = [orgs[index], ...sample(rng, window, 3)];
      const sorted = [...four].sort((a, b) => b.earnings - a.earnings);
      if (sorted[0].earnings < sorted[1].earnings * 1.1) continue;
      if (new Set(four.map((org) => ctx.orgLabel(org.id).toLowerCase())).size !== 4) continue;
      return {
        text: 'Which of these organisations has won the most Fortnite prize money?',
        right: orgOption(ctx, sorted[0].id),
        wrong: sorted.slice(1).map((org) => orgOption(ctx, org.id)),
        explanation: `${ctx.orgLabel(sorted[0].id)} has won ${money(sorted[0].earnings)}; ${ctx.orgLabel(sorted[1].id)} is next with ${money(sorted[1].earnings)}.`,
      };
    }
    return null;
  },
};

/** "Which duo won…", "Who won…": the question names the team size it wants. */
function whoWon(event: TriviaEvent): string {
  return event.size === 1 ? 'Who' : event.size === 2 ? 'Which duo' : event.size === 3 ? 'Which trio' : 'Which squad';
}

/** Whole teams at an event from `from` to `to` place, best first. */
function teamsAt(ctx: Ctx, event: TriviaEvent, from: number, to: number): string[][] {
  return event.field
    .filter((entry) => entry.placement >= from && entry.placement <= to && wholeTeam(ctx, event, entry.players))
    .map((entry) => entry.players);
}

function winnerSubject(ctx: Ctx, event: TriviaEvent, kind: Kind, key: string, variant?: string, topic?: Topic): Subject | null {
  const winners = event.field[0];
  if (winners.placement !== 1 || !wholeTeam(ctx, event, winners.players)) return null;
  // The only team on 1st: two teams there would be a tie the question cannot ask about.
  if (event.field.filter((entry) => entry.placement === 1).length !== 1) return null;
  return {
    kind,
    key,
    group: `winner:${event.name}`,
    fame: fameOf(event.fame, ...winners.players.map((id) => ctx.byId.get(id)!.tier)),
    topics: [topic ?? event.topic],
    about: winners.players,
    ask: { event: event.name, ...(variant ? { variant } : {}) },
  };
}

function winnerDraft(ctx: Ctx, event: TriviaEvent, text: string, rng: Rng, rivals: string[][] = []): Draft | null {
  const winners = event.field[0].players;
  const right = teamOption(ctx, winners);
  const near = teamsAt(ctx, event, 2, 10);
  const candidates = [...near, ...(near.length < 3 ? teamsAt(ctx, event, 11, 25) : []), ...rivals]
    // No wrong team may share a player with the winners: "Peterbot & Cold"
    // against "Peterbot & Pollo" would be a trap, not a question.
    .filter((team) => !team.some((id) => winners.includes(id)))
    .map((team) => teamOption(ctx, team));
  const wrong = threeFrom(rng, right, candidates);
  if (!wrong) return null;
  const second = event.field.find((entry) => entry.placement === 2 && wholeTeam(ctx, event, entry.players));
  return {
    text,
    right,
    wrong,
    explanation: `${andNames(winners.map(ctx.name))} won ${event.dated}${second ? `; ${andNames(second.players.map(ctx.name))} finished 2nd` : ''}.`,
  };
}

/** 5. Who won EVENT? */
const eventWinner: Template = {
  kind: 'event-winner',
  subjects: (ctx) =>
    ctx.events.flatMap((event) => {
      const subject = winnerSubject(ctx, event, 'event-winner', `event-winner:${event.name}`);
      return subject ? [subject] : [];
    }),
  build(ctx, subject, rng) {
    const event = ctx.eventByName.get(subject.ask.event!)!;
    return winnerDraft(ctx, event, `${whoWon(event)} won ${event.title}?`, rng);
  },
};

/**
 * 17. The headline champions, asked the way people say them: the most recent
 * Global Championship, the first one, the World Cup, and the latest final in
 * each region. They share a group with "Who won EVENT?" on the same event.
 */
const lanChampion: Template = {
  kind: 'lan-champion',
  subjects: (ctx) => {
    const out: Subject[] = [];
    const globals = ctx.events.filter((event) => event.kind === 'global').sort((a, b) => (a.date < b.date ? -1 : 1));
    const add = (event: TriviaEvent | undefined, variant: string, topic?: Topic) => {
      if (!event) return;
      const subject = winnerSubject(ctx, event, 'lan-champion', `lan-champion:${variant}`, variant, topic);
      if (subject) out.push(subject);
    };
    add(globals[globals.length - 1], 'latest-global');
    if (globals.length > 1) add(globals[0], 'first-global');
    add(ctx.events.find((event) => /World Cup Finals - Solo/.test(event.name)), 'world-cup-solo');
    add(ctx.events.find((event) => /World Cup Finals - Duos/.test(event.name)), 'world-cup-duos');
    for (const name of ctx.regions) {
      const finals = ctx.events.filter((event) => !event.lan && event.region === name);
      const latest = finals.reduce<string>((max, event) => (event.date > max ? event.date : max), '');
      const last = finals.filter((event) => event.date === latest);
      // NA East and West on one weekend: "the most recent NA final" would be two events.
      if (last.length === 1) add(last[0], `latest-final:${name}`, 'fncs');
    }
    return out;
  },
  build(ctx, subject, rng) {
    const event = ctx.eventByName.get(subject.ask.event!)!;
    const variant = subject.ask.variant!;
    const who = whoWon(event);
    let text: string;
    if (variant === 'latest-global') text = `${who} won the most recent FNCS Global Championship?`;
    else if (variant === 'first-global') text = `${who} won the first FNCS Global Championship, in ${event.year}?`;
    else if (variant === 'world-cup-solo') text = 'Who won the 2019 Fortnite World Cup Solo final?';
    else if (variant === 'world-cup-duos') text = 'Which duo won the 2019 Fortnite World Cup Duos final?';
    else text = `${who} won the most recent FNCS grand final in ${inSentence(variant.slice('latest-final:'.length))}?`;
    // Other Globals champions are the best wrong answers to a Globals question.
    const rivals =
      event.kind === 'global'
        ? ctx.events
            .filter((other) => other.kind === 'global' && other.name !== event.name && other.size === event.size)
            .map((other) => other.field[0].players)
            .filter((team) => wholeTeam(ctx, event, team))
        : [];
    return winnerDraft(ctx, event, text, rng, rivals);
  },
};

/** Every whole team at an event down to `depth`, with its placement. */
function playerFinishes(ctx: Ctx, depth: number): { event: TriviaEvent; placement: number; team: string[] }[] {
  const out: { event: TriviaEvent; placement: number; team: string[] }[] = [];
  for (const event of ctx.events) {
    for (const entry of event.field) {
      if (entry.placement > depth) break;
      if (!wholeTeam(ctx, event, entry.players)) continue;
      out.push({ event, placement: entry.placement, team: entry.players });
    }
  }
  return out;
}

/** 6. Where did X finish at EVENT? */
const eventFinish: Template = {
  kind: 'event-finish',
  subjects: (ctx) =>
    // The top 20: "27th, 28th, 29th or 30th?" is a coin toss, not a question.
    playerFinishes(ctx, 20).flatMap(({ event, team }) =>
      team
        .filter((id) => ctx.isNotable(id) && ctx.placementsAt(id, event.name).length === 1)
        .map(
          (id): Subject => ({
            kind: 'event-finish',
            key: `event-finish:${event.name}:${id}`,
            group: `finish:${event.name}:${teamKey(team)}`,
            fame: fameOf(event.fame, ctx.byId.get(id)!.tier),
            topics: [event.topic],
            about: [id],
            ask: { player: id, event: event.name },
          }),
        ),
    ),
  build(ctx, subject, rng) {
    const { player: id, event: name } = subject.ask as { player: string; event: string };
    const event = ctx.eventByName.get(name)!;
    const placement = ctx.placementsAt(id, name)[0];
    const deepest = event.field[event.field.length - 1].placement;
    const ladder = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 18, 20, 25, 30, 35, 40, 45, 50].filter((n) => n <= Math.max(deepest, 10));
    const wrong = nearNumbers(rng, placement, [...ladder, ...event.field.map((entry) => entry.placement)]);
    if (wrong.length !== 3) return null;
    const team = event.field.find((entry) => entry.placement === placement)!.players.filter((other) => other !== id);
    const option = (n: number): Option => ({ id: String(n), label: ordinal(n) });
    return {
      text: `Where did ${ctx.name(id)} finish at ${event.title}?`,
      right: option(placement),
      wrong: wrong.map(option),
      ordered: byNumber,
      explanation: `${ctx.name(id)} finished ${ordinal(placement)} at ${event.dated}${team.length ? ` with ${andNames(team.map(ctx.name))}` : ''}.`,
    };
  },
};

/** 7. Who was X's teammate at EVENT? */
const eventTeammate: Template = {
  kind: 'event-teammate',
  subjects: (ctx) =>
    playerFinishes(ctx, 50)
      .filter(({ event }) => event.size > 1)
      .flatMap(({ event, team }) =>
        team.flatMap((id) =>
          !ctx.isNotable(id) || ctx.placementsAt(id, event.name).length !== 1
            ? []
            : team
                .filter((other) => other !== id)
                .map(
                  (other): Subject => ({
                    kind: 'event-teammate',
                    key: `event-teammate:${event.name}:${id}:${other}`,
                    group: `finish:${event.name}:${teamKey(team)}`,
                    fame: fameOf(event.fame, ctx.byId.get(id)!.tier, ctx.byId.get(other)!.tier),
                    topics: [event.topic],
                    about: [id, other],
                    ask: { player: id, event: event.name, variant: other },
                  }),
                ),
        ),
      ),
  build(ctx, subject, rng) {
    const { player: id, event: name, variant: mate } = subject.ask as { player: string; event: string; variant: string };
    const event = ctx.eventByName.get(name)!;
    const placement = ctx.placementsAt(id, name)[0];
    const team = event.field.find((entry) => entry.placement === placement)!.players;
    // Their partners from other events, who were not on the team this time,
    // are the wrong answers that need knowing; players near them on the board
    // fill the rest.
    const usual = [...ctx.teammates(id)]
      .sort((a, b) => b[1] - a[1])
      .map(([other]) => other)
      .filter((other) => !team.includes(other) && ctx.byId.has(other));
    const nearby = event.field
      .filter((entry) => Math.abs(entry.placement - placement) <= 12 && entry.placement !== placement)
      .flatMap((entry) => entry.players)
      .filter((other) => !team.includes(other) && ctx.byId.has(other));
    const handle = (other: string) => normalizeName(ctx.name(other));
    const taken = new Set(team.map(handle));
    const fromUsual = distinctBy(shuffle(rng, usual.slice(0, 6)), handle, 2, taken);
    const fromNear = distinctBy(shuffle(rng, nearby), handle, 3 - fromUsual.length, taken);
    const wrong = [...fromUsual, ...fromNear];
    if (wrong.length !== 3) return null;
    const others = team.filter((other) => other !== id);
    return {
      text: event.size === 2 ? `Who was ${ctx.name(id)}'s duo partner at ${event.title}?` : `Who was on ${ctx.name(id)}'s team at ${event.title}?`,
      right: playerOption(ctx, mate),
      wrong: wrong.map((other) => playerOption(ctx, other)),
      explanation: `${andNames([id, ...others].map(ctx.name))} finished ${ordinal(placement)} at ${event.dated}.`,
    };
  },
};

/** A player's regional FNCS titles from facts.json, oldest first. */
function regionalTitles(ctx: Ctx, id: string): HeadlineEvent[] {
  const { facts } = ctx.data;
  return facts
    .of(id)
    .won.map((index) => facts.events[index])
    .filter((event) => event && event.kind === 'fncs' && !event.lan && event.date <= ctx.on)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** "2022, 2024 ×2, 2025 ×2". */
function yearsList(years: readonly number[]): string {
  const counts = new Map<number, number>();
  for (const year of years) counts.set(year, (counts.get(year) ?? 0) + 1);
  return [...counts].map(([year, n]) => (n > 1 ? `${year} ×${n}` : String(year))).join(', ');
}

/** 8. How many FNCS titles has X won? */
const fncsTitles: Template = {
  kind: 'fncs-titles',
  subjects: (ctx) =>
    ctx.notable
      // Zero is a fine answer for a famous name with eight finals behind them ("has Clix ever won one?"), and a dull one for the rest.
      .filter((player) => player.fncsWins > 0 || (player.tier === 'easy' && ctx.finalsPlayed(player.id) >= 8))
      .map((player) => ({
        kind: 'fncs-titles',
        key: `fncs-titles:${player.id}`,
        group: `fncs-titles:${player.id}`,
        fame: player.tier,
        topics: ['fncs'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const n = player.fncsWins;
    const wrong = nearNumbers(rng, n, [0, 1, 2, 3, 4, 5, 6, 7, 8, n + 1, n + 2, n + 3, n - 1, n - 2], 5);
    if (wrong.length !== 3) return null;
    const option = (count: number): Option => ({ id: String(count), label: String(count) });
    const titles = regionalTitles(ctx, player.id);
    const when = titles.length === n && n > 0 ? ` (${yearsList(titles.map((event) => event.year))})` : '';
    return {
      text: `How many FNCS titles has ${ctx.name(player.id)} won?`,
      right: option(n),
      wrong: wrong.map(option),
      ordered: byNumber,
      explanation:
        n === 0
          ? `${ctx.name(player.id)} has not won a regional FNCS grand final.`
          : `${ctx.name(player.id)} has won ${plural(n, 'FNCS title')}${when}.`,
    };
  },
};

/** 9. In which year did X win their first FNCS? */
const fncsFirst: Template = {
  kind: 'fncs-first',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.fncsWins > 0 && regionalTitles(ctx, player.id).length > 0)
      .map((player) => ({
        kind: 'fncs-first',
        key: `fncs-first:${player.id}`,
        group: `fncs-first:${player.id}`,
        fame: player.tier,
        topics: ['fncs'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const id = subject.ask.player!;
    const first = regionalTitles(ctx, id)[0];
    const years = Array.from({ length: ctx.year - 2019 + 1 }, (_, i) => 2019 + i);
    const wrong = nearNumbers(rng, first.year, years, 5);
    if (wrong.length !== 3) return null;
    const option = (year: number): Option => ({ id: String(year), label: String(year) });
    const partners = [...ctx.data.facts.wonAt(first.index)].filter((other) => other !== id && ctx.byId.has(other));
    return {
      text: `In which year did ${ctx.name(id)} win their first FNCS?`,
      right: option(first.year),
      wrong: wrong.map(option),
      ordered: byNumber,
      explanation: `${ctx.name(id)}'s first FNCS title was ${eventDated(first.name, first.date)}${partners.length ? `, with ${andNames(partners.map(ctx.name))}` : ''}.`,
    };
  },
};

/** FNCS titles a player shared with each partner, recounted from the winners of each final. */
function titlePartners(ctx: Ctx, id: string): [string, number][] {
  const counts = new Map<string, number>();
  for (const event of regionalTitles(ctx, id)) {
    for (const other of ctx.data.facts.wonAt(event.index)) if (other !== id) counts.set(other, (counts.get(other) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** Extra: Who has X won the most FNCS titles with? */
const titlePartner: Template = {
  kind: 'title-partner',
  subjects: (ctx) =>
    ctx.notable.flatMap((player): Subject[] => {
      const partners = titlePartners(ctx, player.id);
      if (partners.length === 0 || (partners[1] && partners[1][1] === partners[0][1])) return [];
      const [best] = partners[0];
      if (!ctx.byId.has(best)) return [];
      return [
        {
          kind: 'title-partner',
          key: `title-partner:${player.id}`,
          group: `title-partner:${player.id}`,
          fame: fameOf(player.tier, ctx.byId.get(best)!.tier),
          topics: ['fncs'],
          about: [player.id],
          ask: { player: player.id, variant: best },
        },
      ];
    }),
  build(ctx, subject, rng) {
    const { player: id, variant: best } = subject.ask as { player: string; variant: string };
    const player = ctx.byId.get(id)!;
    const partners = titlePartners(ctx, id);
    const top = partners[0][1];
    const shared = new Map(partners);
    // Teammates they played with but won less (or nothing) with, then
    // players of their region and fame: never anyone level with the answer.
    const usual = [...ctx.teammates(id)]
      .sort((a, b) => b[1] - a[1])
      .map(([other]) => other)
      .filter((other) => other !== best && ctx.byId.has(other) && (shared.get(other) ?? 0) < top)
      .slice(0, 6);
    const local = ctx
      .pool(player.tier === 'hard' ? 'medium' : player.tier, player.region)
      .map((other) => other.id)
      .filter((other) => other !== id && other !== best && (shared.get(other) ?? 0) < top);
    const right = playerOption(ctx, best);
    const wrong = threeFrom(rng, right, [...sample(rng, usual, 2), ...sample(rng, local, 6)].map((other) => playerOption(ctx, other)));
    if (!wrong) return null;
    const onlyOne = regionalTitles(ctx, id).length === 1;
    return {
      text: onlyOne ? `Who did ${ctx.name(id)} win their FNCS title with?` : `Who has ${ctx.name(id)} won the most FNCS titles with?`,
      right,
      wrong,
      explanation: `${ctx.name(id)} won ${plural(top, 'FNCS title')} with ${ctx.name(best)}.`,
    };
  },
};

/**
 * One subject per player for a which-of-these-four question: the player is
 * one of the four, so One player can ask it, and the other three come from
 * the same fame band so the four are of a size. One group per question text:
 * "Which of these players is the youngest?" twice in a round is one too many,
 * whoever the four are.
 */
function anchored(ctx: Ctx, kind: Kind, topics: Topic[], keep: (player: RosterPlayer) => boolean, variant?: string): Subject[] {
  return ctx.notable.filter(keep).map((player) => ({
    kind,
    key: `${kind}:${player.id}${variant ? `:${variant}` : ''}`,
    group: `${kind}${variant ? `:${variant}` : ''}`,
    fame: player.tier,
    topics,
    about: [player.id],
    ask: { player: player.id, ...(variant ? { variant } : {}) },
  }));
}

/** 10. Which of these players has won the most prize money? Also "… from COUNTRY", for Countries. */
const richest: Template = {
  kind: 'richest',
  subjects: (ctx) => {
    // Notable players per country and band, so "six of a size from one country" is a lookup.
    const counts = new Map<string, number>();
    for (const player of ctx.notable) {
      if (player.countryName) counts.set(`${player.countryName}|${player.tier}`, (counts.get(`${player.countryName}|${player.tier}`) ?? 0) + 1);
    }
    const near = (player: RosterPlayer) =>
      TIERS.filter((tier) => Math.abs(RANK[tier] - RANK[player.tier]) <= 1).reduce((n, tier) => n + (counts.get(`${player.countryName}|${tier}`) ?? 0), 0);
    return [
      ...anchored(ctx, 'richest', [], (player) => player.earningsKnown),
      ...anchored(ctx, 'richest', ['countries'], (player) => player.earningsKnown && player.countryName !== null && near(player) >= 6, 'country'),
    ];
  },
  build(ctx, subject, rng) {
    const anchor = ctx.byId.get(subject.ask.player!)!;
    const byCountry = subject.ask.variant === 'country';
    const pool = byCountry
      ? ctx.notable.filter((other) => other.countryName === anchor.countryName && Math.abs(RANK[other.tier] - RANK[anchor.tier]) <= 1)
      : ctx.pool(anchor.tier);
    for (let attempt = 0; attempt < 8; attempt++) {
      const four = [anchor, ...companions(rng, pool, anchor.id, 3, (other) => other.earningsKnown)];
      if (four.length !== 4) return null;
      const sorted = [...four].sort((a, b) => b.earnings - a.earnings);
      if (sorted[0].earnings < sorted[1].earnings * 1.15) continue;
      return {
        text: byCountry
          ? `Which of these players from ${inSentence(anchor.countryName!)} has won the most prize money?`
          : 'Which of these players has won the most prize money?',
        right: playerOption(ctx, sorted[0].id),
        wrong: sorted.slice(1).map((other) => playerOption(ctx, other.id)),
        explanation: `${ctx.name(sorted[0].id)} has won ${money(sorted[0].earnings)}; ${ctx.name(sorted[1].id)} is next with ${money(sorted[1].earnings)}.`,
      };
    }
    return null;
  },
};

/** 11. Which of these players is the youngest (or the oldest)? */
const age: Template = {
  kind: 'age',
  subjects: (ctx) => anchored(ctx, 'age', [], (player) => player.birthDate !== null),
  build(ctx, subject, rng) {
    const anchor = ctx.byId.get(subject.ask.player!)!;
    const youngest = rng() < 0.6;
    for (let attempt = 0; attempt < 8; attempt++) {
      const four = [anchor, ...companions(rng, ctx.pool(anchor.tier), anchor.id, 3, (other) => other.birthDate !== null)];
      if (four.length !== 4) return null;
      // Youngest first means the latest birthday first.
      const sorted = [...four].sort((a, b) => (a.birthDate! < b.birthDate! ? 1 : -1));
      if (!youngest) sorted.reverse();
      const gap = Math.abs(Date.parse(sorted[0].birthDate!) - Date.parse(sorted[1].birthDate!)) / DAY;
      if (gap < 180) continue;
      const word = youngest ? 'youngest' : 'oldest';
      return {
        text: `Which of these players is the ${word}?`,
        right: playerOption(ctx, sorted[0].id),
        wrong: sorted.slice(1).map((other) => playerOption(ctx, other.id)),
        explanation: `${ctx.name(sorted[0].id)} was born in ${monthYear(sorted[0].birthDate!)}; the next ${word}, ${ctx.name(sorted[1].id)}, in ${monthYear(sorted[1].birthDate!)}.`,
        ask: { variant: word },
      };
    }
    return null;
  },
};

/** 16. Which of these players has played the most FNCS grand finals? */
const mostFinals: Template = {
  kind: 'most-finals',
  subjects: (ctx) => anchored(ctx, 'most-finals', ['fncs'], (player) => player.region !== null && ctx.finalsPlayed(player.id) > 0),
  build(ctx, subject, rng) {
    const anchor = ctx.byId.get(subject.ask.player!)!;
    for (let attempt = 0; attempt < 8; attempt++) {
      const four = [anchor, ...companions(rng, ctx.pool(anchor.tier, anchor.region), anchor.id, 3, (other) => ctx.finalsPlayed(other.id) > 0)];
      if (four.length !== 4) return null;
      const counted = four.map((player) => ({ player, n: ctx.finalsPlayed(player.id) })).sort((a, b) => b.n - a.n);
      if (counted[0].n < counted[1].n + 2) continue;
      return {
        text: 'Which of these players has played the most FNCS grand finals?',
        right: playerOption(ctx, counted[0].player.id),
        wrong: counted.slice(1).map((entry) => playerOption(ctx, entry.player.id)),
        explanation: `${ctx.name(counted[0].player.id)} has played ${plural(counted[0].n, 'FNCS grand final')}; ${ctx.name(counted[1].player.id)} is next with ${counted[1].n}.`,
      };
    }
    return null;
  },
};

const BANDS = [
  { id: 'under-10k', label: 'Under $10K', min: 0, max: 10_000 },
  { id: '10k-100k', label: '$10K – $100K', min: 10_000, max: 100_000 },
  { id: '100k-1m', label: '$100K – $1M', min: 100_000, max: 1_000_000 },
  { id: 'over-1m', label: 'Over $1M', min: 1_000_000, max: Infinity },
] as const;

/** Whether `earnings` is far enough from every band edge to be a fair question. */
function clearOfEdges(earnings: number): boolean {
  return [10_000, 100_000, 1_000_000].every((edge) => earnings < edge / 1.25 || earnings > edge * 1.25);
}

/** 13. How much prize money has X won? In bands, and only away from a band's edge. */
const earningsBand: Template = {
  kind: 'earnings-band',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.earningsKnown && clearOfEdges(player.earnings))
      .map((player) => ({
        kind: 'earnings-band',
        key: `earnings-band:${player.id}`,
        group: `earnings:${player.id}`,
        fame: player.tier,
        topics: [],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const band = BANDS.find((b) => player.earnings >= b.min && player.earnings < b.max)!;
    const option = (b: (typeof BANDS)[number]): Option => ({ id: b.id, label: b.label });
    const order = (a: Option, b: Option) => BANDS.findIndex((x) => x.id === a.id) - BANDS.findIndex((x) => x.id === b.id);
    return {
      text: `How much prize money has ${ctx.name(player.id)} won?`,
      right: option(band),
      wrong: BANDS.filter((b) => b !== band).map(option),
      ordered: order,
      explanation: `${ctx.name(player.id)} has won ${money(player.earnings)} in prize money.`,
    };
  },
};

/** A player's earning years, best first. */
function bestYears(player: RosterPlayer, upTo: number): [number, number][] {
  return Object.entries(player.earningsByYear)
    .map(([year, amount]) => [Number(year), amount] as [number, number])
    .filter(([year]) => year <= upTo)
    .sort((a, b) => b[1] - a[1]);
}

/** 14. In which year did X earn the most? */
const bestYear: Template = {
  kind: 'best-year',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => {
        const years = bestYears(player, ctx.year);
        return years.length >= 2 && years[0][1] >= 1_000 && years[0][1] >= years[1][1] * 1.25;
      })
      .map((player) => ({
        kind: 'best-year',
        key: `best-year:${player.id}`,
        group: `earnings:${player.id}`,
        fame: player.tier,
        topics: [],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const years = bestYears(player, ctx.year);
    const [best, amount] = years[0];
    const own = years.slice(1).map(([year]) => year);
    const first = Math.min(...years.map(([year]) => year));
    const span = Array.from({ length: ctx.year - Math.max(2018, first - 1) + 1 }, (_, i) => Math.max(2018, first - 1) + i);
    // Their other earning years first: the question is which of their years, not which years they played.
    const pickYears = [...sample(rng, own, 3), ...nearNumbers(rng, best, span, 5)];
    const wrong = [...new Set(pickYears)].filter((year) => year !== best).slice(0, 3);
    if (wrong.length !== 3) return null;
    const option = (year: number): Option => ({ id: String(year), label: String(year) });
    return {
      text: `In which year did ${ctx.name(player.id)} win the most prize money?`,
      right: option(best),
      wrong: wrong.map(option),
      ordered: byNumber,
      explanation: `${ctx.name(player.id)} won ${money(amount)} in ${best}, their best year; next was ${years[1][0]} with ${money(years[1][1])}.`,
    };
  },
};

/** Extra: Which of these players reached $1M in prize money first? */
const firstMillion: Template = {
  kind: 'first-million',
  subjects: (ctx) => {
    const dates = new Map(ctx.data.facts.million.map((entry) => [entry.id, entry.date]));
    return anchored(ctx, 'first-million', [], (player) => dates.has(player.id));
  },
  build(ctx, subject, rng) {
    const dates = new Map(ctx.data.facts.million.filter((entry) => ctx.byId.has(entry.id)).map((entry) => [entry.id, entry.date]));
    const anchor = subject.ask.player!;
    const pool = [...dates.keys()].map((id) => ctx.byId.get(id)!);
    for (let attempt = 0; attempt < 10; attempt++) {
      const four = [ctx.byId.get(anchor)!, ...companions(rng, pool, anchor, 3, () => true)];
      if (four.length !== 4) return null;
      const sorted = [...four].sort((a, b) => (dates.get(a.id)! < dates.get(b.id)! ? -1 : 1));
      const gap = (Date.parse(dates.get(sorted[1].id)!) - Date.parse(dates.get(sorted[0].id)!)) / DAY;
      if (gap < 30) continue;
      return {
        text: 'Which of these players reached $1M in prize money first?',
        right: playerOption(ctx, sorted[0].id),
        wrong: sorted.slice(1).map((other) => playerOption(ctx, other.id)),
        explanation: `${ctx.name(sorted[0].id)} passed $1M on ${dayMonthYear(dates.get(sorted[0].id)!)}; ${ctx.name(sorted[1].id)} on ${dayMonthYear(dates.get(sorted[1].id)!)}.`,
      };
    }
    return null;
  },
};

/** The LANs a player won of one kind: Global Championships, or the 2019 World Cup finals. */
function lanWins(ctx: Ctx, id: string, variant: 'globals' | 'world-cup'): HeadlineEvent[] {
  const { facts } = ctx.data;
  return facts
    .of(id)
    .won.map((index) => facts.events[index])
    .filter((event) => event && event.date <= ctx.on && (variant === 'globals' ? event.kind === 'global' : /^Fortnite World Cup/.test(event.name)));
}

/** Extra: Which of these players has won a Global Championship (or a World Cup final)? */
const lanWinnerAmong: Template = {
  kind: 'lan-winner-among',
  subjects: (ctx) => [
    ...anchored(ctx, 'lan-winner-among', ['lan'], (player) => lanWins(ctx, player.id, 'globals').length > 0, 'globals'),
    ...anchored(ctx, 'lan-winner-among', ['lan'], (player) => lanWins(ctx, player.id, 'world-cup').length > 0, 'world-cup'),
  ],
  build(ctx, subject, rng) {
    const id = subject.ask.player!;
    const variant = subject.ask.variant as 'globals' | 'world-cup';
    const player = ctx.byId.get(id)!;
    // Wrong answers have won no LAN at all, so none of them is also right
    // whichever LAN the question names.
    const pool = [...ctx.pool(player.tier, player.region), ...ctx.pool(player.tier)];
    const never = (other: RosterPlayer) => {
      const { wins } = ctx.data.facts.of(other.id);
      return wins.global === 0 && wins.lan === 0 && lanWins(ctx, other.id, 'globals').length === 0 && lanWins(ctx, other.id, 'world-cup').length === 0;
    };
    const three = companions(rng, pool, id, 3, never);
    if (three.length !== 3) return null;
    const won = lanWins(ctx, id, variant);
    return {
      text:
        variant === 'globals'
          ? 'Which of these players has won an FNCS Global Championship?'
          : 'Which of these players won a 2019 Fortnite World Cup final?',
      right: playerOption(ctx, id),
      wrong: three.map((other) => playerOption(ctx, other.id)),
      explanation: `${ctx.name(id)} won ${andNames(won.map((event) => eventTitle(event.name, event.year)))}.`,
    };
  },
};

/** Every template, in the order the design lists them, then the extras. */
export const TEMPLATES: readonly Template[] = [
  country,
  orgEver,
  orgYear,
  realName,
  eventWinner,
  eventFinish,
  eventTeammate,
  fncsTitles,
  fncsFirst,
  richest,
  age,
  region,
  earningsBand,
  bestYear,
  notFrom,
  mostFinals,
  lanChampion,
  orgEarnings,
  orgNow,
  orgMember,
  titlePartner,
  firstMillion,
  lanWinnerAmong,
];

/** A short name per template, for the recap and the check script. */
export const KIND_LABEL: Record<Kind, string> = {
  country: 'Country',
  'org-ever': 'Organisation',
  'org-year': 'Organisation by year',
  'real-name': 'Real name',
  'event-winner': 'Winner',
  'event-finish': 'Placement',
  'event-teammate': 'Teammate',
  'fncs-titles': 'FNCS titles',
  'fncs-first': 'First FNCS',
  richest: 'Prize money',
  age: 'Age',
  region: 'Region',
  'earnings-band': 'Prize money',
  'best-year': 'Best year',
  'not-from': 'Country',
  'most-finals': 'FNCS finals',
  'lan-champion': 'Champion',
  'org-earnings': 'Organisation money',
  'org-now': 'Current team',
  'org-member': 'Organisation',
  'title-partner': 'Title partner',
  'first-million': 'First to $1M',
  'lan-winner-among': 'Champion',
};
