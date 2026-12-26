import {
  CONSTELLATIONS, COUNTRIES, ELEMENTS, GREEK_LETTERS, NATO, OLYMPIC_CITIES, PRESIDENTS, SHAKESPEARE,
  STATE_CAPITALS, STATES, ZODIACS, type Country, type Fact,
} from './facts';

export interface Question {
  id: string;
  text: string;
  /** What counts, where a fair player could argue. */
  note?: string;
  answers: readonly Fact[];
  /**
   * Everything of the same kind, right or wrong here: "Zambia" on a G question
   * is then a wrong answer, not a typo for Gambia.
   */
  universe: readonly Fact[];
}

const names = (text: string) => new Set(text.split(';').map((name) => name.trim()));

function list(universe: readonly Fact[], text: string): Fact[] {
  const wanted = names(text);
  const found = universe.filter((fact) => wanted.has(fact.name));
  if (found.length !== wanted.size) {
    throw new Error(`far-out: unknown name in ${[...wanted].filter((n) => !found.some((f) => f.name === n)).join(', ')}`);
  }
  return found;
}

const tagged = (tag: string) => COUNTRIES.filter((country) => country.tags.includes(tag));
const starting = (rows: readonly Country[], letters: string) => rows.filter((row) => letters.includes(row.name[0]));

const countries = (id: string, text: string, answers: readonly Fact[], note?: string): Question => ({
  id, text, note, answers, universe: COUNTRIES,
});
const states = (id: string, text: string, answers: readonly Fact[], note?: string): Question => ({
  id, text, note, answers, universe: STATES,
});
const whole = (id: string, text: string, facts: readonly Fact[], note?: string): Question => ({
  id, text, note, answers: facts, universe: facts,
});
const elements = (id: string, text: string, answers: readonly Fact[], note?: string): Question => ({
  id, text, note, answers, universe: ELEMENTS,
});

const BOTH = 'Countries on two continents count for both.';

export const QUESTIONS: readonly Question[] = [
  countries('africa', 'Name a country in Africa', tagged('F')),
  countries('asia', 'Name a country in Asia', tagged('A'), BOTH),
  countries('europe', 'Name a country in Europe', tagged('E'), BOTH),
  countries('north-america', 'Name a country in North America', tagged('N'), 'Central America and the Caribbean count.'),
  countries('south-america', 'Name a country in South America', tagged('S')),
  countries('oceania', 'Name a country in Oceania', tagged('O')),
  countries('landlocked', 'Name a country with no coastline', tagged('L'), 'Landlocked. The Caspian Sea does not count as a coast.'),
  countries('letter-b', 'Name a country that starts with B', starting(COUNTRIES, 'B')),
  countries('letter-g', 'Name a country that starts with G', starting(COUNTRIES, 'G')),
  countries('letter-m', 'Name a country that starts with M', starting(COUNTRIES, 'M')),
  countries('letter-s', 'Name a country that starts with S', starting(COUNTRIES, 'S')),
  countries('letter-t', 'Name a country that starts with T', starting(COUNTRIES, 'T')),
  countries('letter-a', 'Name a country that starts with A', starting(COUNTRIES, 'A')),
  countries('four-letters', 'Name a country spelled with four letters', COUNTRIES.filter((c) => /^[A-Za-z]{4}$/.test(c.name))),
  countries('eu', 'Name a member of the European Union', list(COUNTRIES,
    'Austria;Belgium;Bulgaria;Croatia;Cyprus;Czechia;Denmark;Estonia;Finland;France;Germany;Greece;Hungary;Ireland;Italy;Latvia;Lithuania;Luxembourg;Malta;Netherlands;Poland;Portugal;Romania;Slovakia;Slovenia;Spain;Sweden'),
    'The 27 members as of 2026.'),
  countries('china-border', 'Name a country that borders China', list(COUNTRIES,
    'Afghanistan;Bhutan;India;Kazakhstan;Kyrgyzstan;Laos;Mongolia;Myanmar;Nepal;North Korea;Pakistan;Russia;Tajikistan;Vietnam')),
  countries('russia-border', 'Name a country that borders Russia', list(COUNTRIES,
    'Azerbaijan;Belarus;China;Estonia;Finland;Georgia;Kazakhstan;Latvia;Lithuania;Mongolia;North Korea;Norway;Poland;Ukraine'),
    'Land borders, Kaliningrad included.'),
  countries('germany-border', 'Name a country that borders Germany', list(COUNTRIES,
    'Austria;Belgium;Czechia;Denmark;France;Luxembourg;Netherlands;Poland;Switzerland')),
  countries('brazil-border', 'Name a country that borders Brazil', list(COUNTRIES,
    'Argentina;Bolivia;Colombia;France;Guyana;Paraguay;Peru;Suriname;Uruguay;Venezuela'),
    'Overseas regions count as part of their country.'),
  countries('mediterranean', 'Name a country on the Mediterranean Sea', list(COUNTRIES,
    'Albania;Algeria;Bosnia and Herzegovina;Croatia;Cyprus;Egypt;France;Greece;Israel;Italy;Lebanon;Libya;Malta;Monaco;Montenegro;Morocco;Palestine;Slovenia;Spain;Syria;Tunisia;Turkey;United Kingdom'),
    'The Adriatic and Aegean count, and so do overseas territories.'),
  countries('equator', 'Name a country the equator passes through', list(COUNTRIES,
    'Brazil;Colombia;DR Congo;Ecuador;Gabon;Indonesia;Kenya;Kiribati;Maldives;Republic of the Congo;Sao Tome and Principe;Somalia;Uganda'),
    'Its waters count.'),
  countries('spanish', 'Name a country where Spanish is an official language', list(COUNTRIES,
    'Argentina;Bolivia;Chile;Colombia;Costa Rica;Cuba;Dominican Republic;Ecuador;El Salvador;Equatorial Guinea;Guatemala;Honduras;Mexico;Nicaragua;Panama;Paraguay;Peru;Spain;Uruguay;Venezuela'),
    'Official, or the language of government, nationwide.'),
  states('states', 'Name a US state', STATES),
  states('states-ocean', 'Name a US state with an ocean coast', STATES.filter((s) => s.tags.includes('O')), 'The Gulf of Mexico counts.'),
  states('states-inland', 'Name a US state with no ocean coast', STATES.filter((s) => !s.tags.includes('O')), 'A Great Lakes shore is not an ocean coast.'),
  states('states-mn', 'Name a US state that starts with M or N', starting(STATES, 'MN')),
  states('states-two-words', 'Name a US state with two words in its name', STATES.filter((s) => s.name.includes(' '))),
  whole('state-capitals', 'Name the capital city of a US state', STATE_CAPITALS),
  elements('elements', 'Name a chemical element', ELEMENTS, 'Symbols are accepted too.'),
  elements('elements-one-letter', 'Name an element whose symbol is a single letter', ELEMENTS.filter((e) => e.aliases.some((a) => a.length === 1))),
  elements('elements-not-ium', 'Name an element that does not end in “-ium”', ELEMENTS.filter((e) => !e.name.endsWith('ium') || e.name === 'Aluminium'),
    'Aluminium gets a pass: it is aluminum in American English.'),
  elements('elements-people', 'Name an element named after a real person', list(ELEMENTS,
    'Curium;Einsteinium;Fermium;Mendelevium;Nobelium;Lawrencium;Rutherfordium;Seaborgium;Bohrium;Meitnerium;Roentgenium;Copernicium;Flerovium;Oganesson;Gadolinium;Samarium;Livermorium'),
    'Indirectly counts: by way of a mineral, a laboratory or a town.'),
  whole('constellations', 'Name a constellation', CONSTELLATIONS, 'The 88 official ones. The Big Dipper is only part of one.'),
  whole('greek-letters', 'Name a letter of the Greek alphabet', GREEK_LETTERS),
  whole('nato', 'Name a code word from the NATO phonetic alphabet', NATO),
  whole('shakespeare', 'Name a play by Shakespeare', SHAKESPEARE, 'Includes the ones he co-wrote.'),
  whole('presidents', 'Name a US president', PRESIDENTS, 'By surname: presidents who share one count as the same answer.'),
  whole('zodiac', 'Name a sign of the Western or Chinese zodiac', ZODIACS),
  whole('olympic-cities', 'Name a city that has hosted the Summer Olympics', OLYMPIC_CITIES, 'Main host cities, up to 2024.'),
];
