/**
 * Search and ordering for the category pickers — Tenite's ~1,200 boards and
 * List's ~400 lists.
 *
 * Both pickers used to filter with a plain `includes` on the title, in data
 * order: "world cup" found the World Cup boards, "wc" found nothing, "europe"
 * missed "Top 10 by EU FNCS wins", one typo emptied the list, and an Oceania
 * Div Cup board from C6S1 sat above career earnings (the user, 20 Dec 2026:
 * "Sort the categories better. Better categories on the top, worse lower.
 * Better search engine for this. Same for list").
 *
 * This module is the part the two games share. It knows nothing about boards
 * or lists: a game hands it, per item, the words to find it by
 * ({@link SearchFields}) and a quality score (0–100, best first; each game
 * writes its own — `games/tenaball/board-quality.ts`, `games/list/quality.ts`),
 * and gets back
 *
 *   - {@link groupByQuality}: the unsearched picker, groups ordered by their
 *     best item and items inside a group by score;
 *   - {@link categorySearch}: a forgiving, ranked search.
 *
 * How a query matches:
 *   - case, accents and punctuation are ignored ("Pokémon" = "pokemon");
 *   - every word must match (AND), anywhere in the title, the group or the
 *     item's hidden keywords (a subtitle, a page name) — a word found only
 *     in the hidden ones counts one step weaker;
 *   - a word matches a whole word, the start of one, or (3+ letters) the inside
 *     of one — "fishy" finds benjyfishy — or, at 5+ letters, a word one typo
 *     away (two at 8+): "earnigns", "bugah";
 *   - synonyms count as the same word: wc = world cup, globals = global
 *     championship, eu = europe, na = north america, money = earnings = prize,
 *     org = team, duo = pair… (`PHRASES`, `SYNONYMS` below);
 *   - filler ("the", "of", "top"…) is dropped unless it is all there is.
 *
 * How results are ranked: by the *weakest* word's match — every word whole,
 * then word starts, then inside a word, then a typo — and inside that by the
 * item's quality. For two words or more, the words appearing together in the
 * title, in order, ranks first of all.
 *
 * Fast enough for every keystroke: the words of all items are indexed once,
 * and a query is matched against the distinct words (a few thousand), not
 * against each item's text.
 */

/** What an item is found by. */
export interface SearchFields {
  title: string;
  /** The heading it sits under in the picker. */
  group?: string;
  /**
   * Words it should also be found by that are not shown: a subtitle, the
   * subject's page name, "lan" on a LAN event. Never the answers — searching
   * the answers would tell you who is on the board.
   */
  keywords?: readonly string[];
}

/** How well one query word matched, best last. A result ranks by its weakest word. */
export const MATCH = { typo: 0, inside: 1, prefix: 2, whole: 3, phrase: 4 } as const;

// ------------------------------------------------------------- normalising

const FOLD: Record<string, string> = { ø: 'o', ß: 'ss', æ: 'ae', œ: 'oe', ł: 'l', đ: 'd', ı: 'i', þ: 'th' };

/** "Top 10 — Pokémon’s $100K+ (EU)" -> "top 10 pokemons 100k eu". */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[øßæœłđıþ]/g, (char) => FOLD[char] ?? char)
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Phrases that stand for one word, applied to the normalised text of both the
 * items and the query. An item keeps its own words *and* gains the phrase's
 * word, so "world cu", typed halfway, still finds "World Cup" by its words;
 * a query's phrase becomes the one word, so "world cup" and "wc" are the same
 * search.
 */
const PHRASES: [RegExp, string | ((...groups: string[]) => string)][] = [
  [/\bworld cups?\b/g, 'worldcup'],
  [/\besports world cup\b/g, 'ewc'],
  [/\bdream ?hack\b/g, 'dreamhack'],
  [/\bgamers ?8\b/g, 'gamers8'],
  [/\bglobal championships?\b/g, 'globals'],
  [/\bperformance evaluations?\b/g, 'fpe'],
  [/\bdiv(?:ision)? cups?\b/g, 'divcup'],
  [/\bcash cups?\b/g, 'cashcup'],
  [/\breload elite series\b/g, 'res'],
  [/\bgrand finals?\b/g, 'grandfinal'],
  [/\bna central\b/g, 'nac'],
  [/\bna east\b/g, 'nae'],
  [/\bna west\b/g, 'naw'],
  [/\bnorth americ(?:a|an)\b/g, 'na'],
  [/\bsouth americ(?:a|an)\b/g, 'sa'],
  [/\bmiddle east(?:ern)?\b/g, 'me'],
  [/\bunited states(?: of america)?\b/g, 'usa'],
  [/\b(?:united kingdom|great britain)\b/g, 'uk'],
  [/\bunited arab emirates\b/g, 'uae'],
  [/\bsaudi arabia\b/g, 'ksa'],
  [/\bnew zealand\b/g, 'nz'],
  [/\bsouth korea\b/g, 'korea'],
  [/\b(?:in a row|back to back)\b/g, 'streak'],
  [/\bprize money\b/g, 'money'],
  [/\bteam ?mates?\b/g, 'teammates'],
  [/\ball ?time\b/g, 'alltime'],
  [/\b(\d+) ?million\b/g, (_, n) => `${n}m`],
  [/\bchapter (\d+)(?: season (\d+))?\b/g, (_, c, s) => (s ? `c${c}s${s}` : `c${c}`)],
];

/**
 * Words that mean the same thing. Each set is one word as far as matching is
 * concerned, in both directions: an item saying "earnings" is found by
 * "money", and one saying "prize" by "earnings".
 */
const SYNONYMS: readonly (readonly string[])[] = [
  ['worldcup', 'wc'],
  ['dreamhack', 'dh'],
  ['gamers8', 'g8'],
  ['ewc', 'riyadh'],
  ['globals', 'global', 'gc'],
  ['fpe', 'eval', 'evals', 'evaluation', 'evaluations'],
  ['divcup', 'divcups', 'dc'],
  ['eu', 'europe', 'european', 'euro'],
  ['na', 'america'],
  ['nac', 'central'],
  ['me', 'mena'],
  ['oce', 'oceania', 'oc', 'oceanic'],
  ['brazil', 'brasil', 'brazilian'],
  ['asia', 'asian', 'apac'],
  ['usa', 'us'],
  ['uk', 'gb', 'britain', 'british'],
  ['money', 'earnings', 'earning', 'earners', 'earner', 'earned', 'earn', 'prize', 'prizes', 'cash', 'winnings', 'paid', 'payday', 'paydays', 'richest', 'dollars'],
  ['wins', 'win', 'won', 'winners', 'winner', 'titles', 'title', 'victories', 'victory', 'champion', 'champions', 'champs', 'trophies'],
  ['duo', 'duos', 'pair', 'pairs', 'partner', 'partners'],
  ['trio', 'trios'],
  ['solo', 'solos'],
  ['squad', 'squads'],
  ['teammates', 'mates', 'queued'],
  ['org', 'orgs', 'organisation', 'organisations', 'organization', 'organizations', 'team', 'teams', 'clan', 'clans'],
  ['country', 'countries', 'nation', 'nations', 'nationality', 'national'],
  ['average', 'avg', 'averages', 'mean'],
  ['youngest', 'young', 'teen', 'teens'],
  ['oldest', 'old', 'veteran', 'veterans'],
  ['appearances', 'appearance', 'apps'],
  ['streak', 'consecutive', 'row'],
  ['first', 'earliest'],
  ['last', 'latest', 'recent', 'newest'],
  ['followers', 'follower', 'subs', 'subscribers', 'socials'],
  ['born', 'birth', 'birthday'],
  ['alltime', 'career', 'ever'],
  ['lan', 'lans', 'offline'],
];

/** One way only: a query word that should also find these. "uk" finds England, not the reverse. */
const WIDER: Record<string, readonly string[]> = {
  uk: ['england', 'scotland', 'wales'],
  lan: ['worldcup', 'globals', 'summit', 'dreamhack', 'gamers8', 'ewc'],
};

/** Query words that say nothing about which category you want. */
const FILLER = new Set(['the', 'of', 'by', 'in', 'a', 'an', 'and', 'at', 'to', 'for', 'with', 'who', 'from', 'on', 'top', 'most']);

const SYNONYM_OF = new Map<string, string>();
for (const set of SYNONYMS) for (const word of set) SYNONYM_OF.set(word, `#${set[0]}`);

/** The text with every phrase folded to its word, plus the phrase words found. */
function phrases(text: string): { folded: string; extra: string[] } {
  const extra: string[] = [];
  let folded = text;
  for (const [pattern, to] of PHRASES) {
    folded = folded.replace(pattern, (...args) => {
      const word = typeof to === 'string' ? to : to(...(args.slice(0, -2) as string[]));
      extra.push(word);
      return word;
    });
  }
  return { folded, extra };
}

const synonymOf = (word: string) => SYNONYM_OF.get(word) ?? SYNONYM_OF.get(word.replace(/s$/, ''));

/**
 * The words an item is found by: its own, its phrases' and its synonyms' (as
 * "#key"). Synonyms are read off the phrase-folded text only, so "South
 * America" is "sa" and never picks up "america" = NA.
 */
function wordsOf(text: string): Set<string> {
  const plain = normalise(text);
  const { folded } = phrases(plain);
  const words = new Set([...plain.split(' '), ...folded.split(' ')].filter(Boolean));
  for (const word of folded.split(' ')) {
    const key = word && synonymOf(word);
    if (key) words.add(key);
  }
  return words;
}

// ---------------------------------------------------------------- matching

interface Term {
  word: string;
  /** "#key" of its synonym set and the WIDER words, matched whole only. */
  alts: string[];
}

/** The query's words to match, and its folded text for the in-order check. */
function termsOf(query: string): { terms: Term[]; folded: string } {
  const { folded } = phrases(normalise(query));
  const all = folded.split(' ').filter(Boolean);
  const kept = all.filter((word) => !FILLER.has(word));
  const terms = (kept.length ? kept : all).map((word) => {
    const alts: string[] = [];
    const key = synonymOf(word);
    if (key) alts.push(key);
    for (const wider of WIDER[word] ?? []) alts.push(wider);
    return { word, alts };
  });
  return { terms, folded };
}

/**
 * Edit distance with swaps (optimal string alignment), or more than `max`
 * when the lengths alone rule it out. Only ever run on short words, so the
 * plain table is fine.
 */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) value = Math.min(value, prev2[j - 2] + 1);
      row.push(value);
    }
    prev2 = prev;
    prev = row;
  }
  return prev[b.length];
}

/** How one query word matches one indexed word, or -1. */
function matchWord(term: Term, word: string): number {
  if (word.startsWith('#')) return term.alts.includes(word) ? MATCH.whole : -1;
  const { word: q } = term;
  if (word === q || word === `${q}s` || q === `${word}s` || term.alts.includes(word)) return MATCH.whole;
  if (word.startsWith(q)) return MATCH.prefix;
  if (q.length >= 3 && word.includes(q)) return MATCH.inside;
  // Typos: letters only, so "2024" never fuzzes into "2025".
  if (q.length >= 5 && /^[a-z]+$/.test(q)) {
    const max = q.length >= 8 ? 2 : 1;
    if (distance(q, word, max) <= max) return MATCH.typo;
    // Still typing: a typo in the start of a longer word, "eurpo" for "europe".
    if (word.length > q.length && distance(q, word.slice(0, q.length), max) <= max) return MATCH.typo;
  }
  return -1;
}

export interface CategorySearch<T> {
  /**
   * Every item matching `query`, best match first and, among equals, best
   * quality first. A blank query is every item by quality.
   */
  search(query: string): T[];
}

/**
 * Indexes `items` once for {@link CategorySearch.search}.
 *
 * `quality` is the game's score, read once per item. Hook for later: a play
 * count from analytics could be blended into it by the caller — nothing here
 * would change.
 */
export function categorySearch<T>(
  items: readonly T[],
  fields: (item: T) => SearchFields,
  quality: (item: T) => number,
): CategorySearch<T> {
  const entries = items.map((item, order) => {
    const { title, group = '', keywords = [] } = fields(item);
    const words = wordsOf(`${title} ${group}`);
    // Hidden words find an item but rank it a step lower than its own title would.
    const hidden = [...wordsOf(keywords.join(' '))].filter((word) => !words.has(word));
    return { item, order, words: [...words], hidden, title: ` ${phrases(normalise(title)).folded} `, quality: quality(item) };
  });
  const vocabulary = [...new Set(entries.flatMap((entry) => [...entry.words, ...entry.hidden]))];
  const byQuality = [...entries].sort((a, b) => b.quality - a.quality || a.order - b.order);

  return {
    search(query) {
      const { terms, folded } = termsOf(query);
      if (!terms.length) return byQuality.map((entry) => entry.item);
      // Each query word against every distinct word once, not per item.
      const levels = terms.map((term) => {
        const out = new Map<string, number>();
        for (const word of vocabulary) {
          const level = matchWord(term, word);
          if (level >= 0) out.set(word, level);
        }
        return out;
      });
      // Two words or more, side by side in the title as typed: the best match there is.
      const together = terms.length > 1 ? ` ${folded}` : null;
      const hits: { entry: (typeof entries)[number]; tier: number }[] = [];
      for (const entry of entries) {
        let tier: number = MATCH.phrase;
        for (const level of levels) {
          let best = -1;
          for (const word of entry.words) best = Math.max(best, level.get(word) ?? -1);
          for (const word of entry.hidden) {
            const found = level.get(word);
            if (found !== undefined) best = Math.max(best, Math.max(MATCH.typo, found - 1));
          }
          tier = Math.min(tier, best);
          if (tier < 0) break;
        }
        if (tier < 0) continue;
        if (together && entry.title.includes(together)) tier = MATCH.phrase;
        hits.push({ entry, tier });
      }
      hits.sort((a, b) => b.tier - a.tier || b.entry.quality - a.entry.quality || a.entry.order - b.entry.order);
      return hits.map((hit) => hit.entry.item);
    },
  };
}

/**
 * The unsearched picker: groups ordered by their best item, items inside a
 * group best first. Ties keep the data's order, so a game's own sequence (a
 * season's regions, say) survives where the scores agree.
 */
export function groupByQuality<T>(
  items: readonly T[],
  groupOf: (item: T) => string,
  quality: (item: T) => number,
): [string, T[]][] {
  const groups = new Map<string, { best: number; first: number; items: { item: T; score: number; order: number }[] }>();
  items.forEach((item, order) => {
    const name = groupOf(item);
    const score = quality(item);
    const group = groups.get(name);
    if (group) {
      group.items.push({ item, score, order });
      group.best = Math.max(group.best, score);
    } else groups.set(name, { best: score, first: order, items: [{ item, score, order }] });
  });
  return [...groups]
    .sort(([, a], [, b]) => b.best - a.best || a.first - b.first)
    .map(([name, group]) => [
      name,
      group.items.sort((a, b) => b.score - a.score || a.order - b.order).map((entry) => entry.item),
    ]);
}

// ------------------------------------------------ shared quality signals --
//
// The pieces of a quality score both games use. Each game adds its own table
// of what a category is worth before these adjust it.

/**
 * How much smaller a region's scene is, as points off: the whole world loses
 * nothing, Europe and North America a little, the small regions most. Read
 * from the item's text, the most specific region first (NA Central before NA).
 */
export function regionPenalty(text: string): number {
  const words = wordsOf(text);
  const has = (...names: string[]) => names.some((name) => words.has(name));
  if (has('nac')) return 4;
  if (has('nae')) return 6;
  if (has('naw')) return 7;
  if (has('eu', 'europe')) return 3;
  if (has('na')) return 3;
  if (has('brazil', 'sa')) return 8;
  if (has('me')) return 11;
  if (has('asia', 'oce', 'oceania')) return 12;
  return 0;
}

/** Fortnite's chapters by the year most of their FNCS fell in; Chapter 1's Season X was 2019. */
const CHAPTER_YEAR: Record<string, number> = { '1': 2019, '2': 2020, '3': 2022, '4': 2023, '5': 2024, '6': 2025, '7': 2026 };

/**
 * The year an item is about, and whether it is one season of it ("C7S1"), or
 * null for an all-time one. Not for a birth year — the caller knows which ids
 * carry one.
 */
export function yearOf(text: string): { year: number; season: boolean } | null {
  const plain = phrases(normalise(text)).folded;
  const code = /\bc(\d)s(\d+)\b/.exec(plain);
  if (code && CHAPTER_YEAR[code[1]]) return { year: CHAPTER_YEAR[code[1]], season: true };
  if (/\bseason x\b/.test(plain)) return { year: 2019, season: true };
  const year = /\b(20[12]\d)\b/.exec(plain);
  if (year) return { year: Number(year[1]), season: false };
  // A whole chapter ("Chapter 7", "C7") counts as its year.
  const chapter = /\bc(\d)\b/.exec(plain);
  return chapter && CHAPTER_YEAR[chapter[1]] ? { year: CHAPTER_YEAR[chapter[1]], season: false } : null;
}

/**
 * Points off for being about the past: any single year loses 2 against the
 * all-time version of the same question, then 1.5 a year of age, and a single
 * season 2 more than its year. 2019 ages at half speed — the World Cup year is
 * the one everybody remembers.
 */
export function agePenalty(when: { year: number; season: boolean } | null, now: number): number {
  if (!when) return 0;
  const age = Math.max(0, now - when.year) * (when.year === 2019 ? 0.5 : 1);
  return 2 + 1.5 * age + (when.season ? 2 : 0);
}

/** How well known a player is, by the roster's fame band: easy is a name every viewer knows. */
export const FAME: Record<string, number> = { easy: 1, medium: 0.45, hard: 0.1 };

/**
 * Points for answers people know: 0 for a typical mix, up to about +10 when
 * every answer is a household name, down to about -4 when none is. `tiers` is
 * each answer's fame band (undefined for one off the roster).
 */
export function famePoints(tiers: readonly (string | undefined)[]): number {
  if (!tiers.length) return 0;
  const average = tiers.reduce((sum, tier) => sum + (tier ? (FAME[tier] ?? 0) : 0), 0) / tiers.length;
  return (average - 0.35) * 16;
}

/** LAN events are searchable as "lan" even when the title does not say so. */
export function lanKeywords(text: string): string[] {
  return /world cup|global championship|summit|invitational 2022|elite series .*championship/i.test(text) ? ['lan'] : [];
}
