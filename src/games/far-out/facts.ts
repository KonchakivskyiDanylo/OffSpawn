/**
 * What Far Out knows: general-knowledge lists, each complete, so a right
 * answer is never refused for being missing.
 *
 * One line per entry: `name|alias|alias:obscurity`, 1 (first to mind) to 9
 * (hardly anyone). The obscurity is our own estimate, not a poll; `engine.ts`
 * turns it into points within each question.
 */
export interface Fact {
  id: string;
  name: string;
  aliases: string[];
  obscurity: number;
}

function parse(text: string): Fact[] {
  return text
    .split(/[\n;]/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [names, obscurity] = line.split(':');
      const [name, ...aliases] = names.split('|');
      return { id: name, name, aliases, obscurity: Number(obscurity) };
    });
}

/** Continent letters: F Africa, A Asia, E Europe, N North America, S South America, O Oceania. L: landlocked. */
const COUNTRY_ROWS: Record<string, string> = {
  F: `Algeria:4;Angola:5;Benin:7;Cape Verde|Cabo Verde:7;Cameroon:4;Comoros:9;
    DR Congo|Democratic Republic of the Congo|DRC|Congo Kinshasa:4;Republic of the Congo|Congo|Congo Brazzaville:6;
    Djibouti:8;Egypt:1;Equatorial Guinea:8;Eritrea:7;Gabon:7;Gambia|The Gambia:6;Ghana:3;Guinea:7;
    Guinea-Bissau:9;Ivory Coast|Cote d'Ivoire:4;Kenya:2;Liberia:6;Libya:4;Madagascar:3;Mauritania:7;Mauritius:6;
    Morocco:2;Mozambique:5;Namibia:5;Nigeria:1;Sao Tome and Principe|Sao Tome:9;Senegal:4;Seychelles:7;
    Sierra Leone:6;Somalia:4;South Africa:1;Sudan:4;Tanzania:4;Togo:7;Tunisia:4`,
  FL: `Botswana:5;Burkina Faso:6;Burundi:8;Central African Republic|CAR:7;Chad:5;Eswatini|Swaziland:8;Ethiopia:3;Lesotho:7;
    Malawi:7;Mali:5;Niger:6;Rwanda:5;South Sudan:6;Uganda:4;Zambia:5;Zimbabwe:4`,
  A: `Bahrain:6;Bangladesh:3;Brunei:7;Cambodia:4;China|PRC:1;India:1;Indonesia:3;Iran:3;Iraq:3;Israel:3;Japan:1;
    Jordan:4;Kuwait:5;Lebanon:4;Malaysia:3;Maldives|The Maldives:5;Myanmar|Burma:5;North Korea:2;Oman:6;Pakistan:2;
    Palestine:4;Philippines|The Philippines:2;Qatar:4;Saudi Arabia:2;Singapore:3;South Korea|Korea:1;Sri Lanka:4;
    Syria:4;Taiwan:3;Thailand:2;Timor-Leste|East Timor:9;UAE|United Arab Emirates|Emirates:3;Vietnam:2;Yemen:5`,
  AL: `Afghanistan:3;Bhutan:7;Kyrgyzstan:7;Laos:5;Mongolia:4;Nepal:4;Tajikistan:8;Turkmenistan:7;Uzbekistan:6`,
  AE: `Cyprus:5;Georgia:5;Russia|Russian Federation:1;Turkey|Turkiye:2`,
  AEL: `Armenia:6;Azerbaijan:6;Kazakhstan:4`,
  E: `Albania:5;Belgium:3;Bosnia and Herzegovina|Bosnia:5;Bulgaria:5;Croatia:4;Denmark:3;Estonia:5;Finland:3;
    France:1;Germany:1;Greece:2;Iceland:3;Ireland|Republic of Ireland:2;Italy:1;Latvia:5;Lithuania:5;Malta:6;
    Monaco:6;Montenegro:7;Netherlands|The Netherlands|Holland:2;Norway:2;Poland:2;Portugal:2;Romania:4;Slovenia:6;
    Spain:1;Sweden:2;Ukraine:2;United Kingdom|UK|Great Britain|Britain:1`,
  EL: `Andorra:7;Austria:3;Belarus:5;Czechia|Czech Republic:4;Hungary:4;Kosovo:6;Liechtenstein:7;Luxembourg:5;
    Moldova:7;North Macedonia|Macedonia:7;San Marino:8;Serbia:4;Slovakia:5;Switzerland:2;Vatican City|Vatican|Holy See:6`,
  N: `Antigua and Barbuda|Antigua:8;Bahamas|The Bahamas:4;Barbados:5;Belize:6;Canada:1;Costa Rica:3;Cuba:2;Dominica:8;
    Dominican Republic:4;El Salvador:5;Grenada:7;Guatemala:4;Haiti:4;Honduras:5;Jamaica:2;Mexico:1;Nicaragua:5;
    Panama:4;Saint Kitts and Nevis|St Kitts and Nevis|St Kitts|Saint Kitts:9;Saint Lucia|St Lucia:7;
    Saint Vincent and the Grenadines|St Vincent and the Grenadines|St Vincent|Saint Vincent:9;
    Trinidad and Tobago|Trinidad:6;United States|USA|US|America|United States of America:1`,
  S: `Argentina:1;Brazil:1;Chile:3;Colombia:2;Ecuador:4;Guyana:7;Peru:3;Suriname:8;Uruguay:4;Venezuela:3`,
  SL: `Bolivia:4;Paraguay:5`,
  O: `Australia:1;Fiji:3;Kiribati:8;Marshall Islands:8;Micronesia|Federated States of Micronesia:8;Nauru:8;
    New Zealand:1;Palau:8;Papua New Guinea|PNG:4;Samoa:5;Solomon Islands:7;Tonga:5;Tuvalu:8;Vanuatu:7`,
};

export interface Country extends Fact {
  /** The letters of its row: continents, and L when landlocked. */
  tags: string;
}

export const COUNTRIES: Country[] = Object.entries(COUNTRY_ROWS).flatMap(([tags, rows]) =>
  parse(rows).map((fact) => ({ ...fact, tags })),
);

/** `name|aliases:obscurity`, then `,` and tags: O on an ocean or the Gulf of Mexico. */
const STATE_ROWS: Record<string, string> = {
  O: `Alabama:5;Alaska:3;California:1;Connecticut:6;Delaware:7;Florida:1;Georgia:4;Hawaii:2;Louisiana:4;Maine:5;
    Maryland:5;Massachusetts:4;Mississippi:5;New Hampshire:7;New Jersey:4;New York:1;North Carolina:4;Oregon:4;
    Rhode Island:7;South Carolina:5;Texas:1;Virginia:4;Washington:3`,
  '': `Arizona:3;Arkansas:6;Colorado:3;Idaho:6;Illinois:4;Indiana:5;Iowa:6;Kansas:4;Kentucky:5;Michigan:4;
    Minnesota:5;Missouri:6;Montana:5;Nebraska:7;Nevada:3;New Mexico:5;North Dakota:7;Ohio:3;Oklahoma:5;
    Pennsylvania:4;South Dakota:7;Tennessee:4;Utah:4;Vermont:7;West Virginia:7;Wisconsin:6;Wyoming:7`,
};

export const STATES: Country[] = Object.entries(STATE_ROWS).flatMap(([tags, rows]) =>
  parse(rows).map((fact) => ({ ...fact, tags })),
);

export const STATE_CAPITALS = parse(`Montgomery:6;Juneau:6;Phoenix:2;Little Rock:5;Sacramento:3;Denver:2;Hartford:6;
  Dover:7;Tallahassee:5;Atlanta:2;Honolulu:3;Boise:6;Springfield:5;Indianapolis:4;Des Moines:7;Topeka:7;Frankfort:8;
  Baton Rouge:6;Augusta:8;Annapolis:7;Boston:1;Lansing:7;Saint Paul|St Paul:6;Jackson:7;Jefferson City:9;Helena:8;
  Lincoln:7;Carson City:7;Concord:8;Trenton:7;Santa Fe:5;Albany:4;Raleigh:6;Bismarck:8;Columbus:4;Oklahoma City:3;
  Salem:6;Harrisburg:7;Providence:5;Columbia:7;Pierre:9;Nashville:2;Austin:2;Salt Lake City:3;Montpelier:9;Richmond:6;
  Olympia:7;Charleston:7;Madison:6;Cheyenne:8`);

/** The symbol comes after the name as an alias, so "Fe" is as good as "Iron". */
export const ELEMENTS = parse(`Hydrogen|H:1;Helium|He:1;Lithium|Li:3;Beryllium|Be:6;Boron|B:5;Carbon|C:1;Nitrogen|N:2;
  Oxygen|O:1;Fluorine|F:4;Neon|Ne:3;Sodium|Na:2;Magnesium|Mg:3;Aluminium|Aluminum|Al:3;Silicon|Si:4;Phosphorus|P:4;
  Sulfur|Sulphur|S:4;Chlorine|Cl:3;Argon|Ar:4;Potassium|K:3;Calcium|Ca:3;Scandium|Sc:8;Titanium|Ti:4;Vanadium|V:7;
  Chromium|Cr:5;Manganese|Mn:6;Iron|Fe:1;Cobalt|Co:5;Nickel|Ni:4;Copper|Cu:2;Zinc|Zn:3;Gallium|Ga:7;Germanium|Ge:7;
  Arsenic|As:5;Selenium|Se:7;Bromine|Br:5;Krypton|Kr:4;Rubidium|Rb:7;Strontium|Sr:7;Yttrium|Y:8;Zirconium|Zr:7;
  Niobium|Nb:8;Molybdenum|Mo:7;Technetium|Tc:8;Ruthenium|Ru:8;Rhodium|Rh:7;Palladium|Pd:6;Silver|Ag:2;Cadmium|Cd:7;
  Indium|In:8;Tin|Sn:4;Antimony|Sb:7;Tellurium|Te:8;Iodine|I:4;Xenon|Xe:5;Caesium|Cesium|Cs:6;Barium|Ba:6;
  Lanthanum|La:8;Cerium|Ce:9;Praseodymium|Pr:9;Neodymium|Nd:7;Promethium|Pm:8;Samarium|Sm:9;Europium|Eu:7;
  Gadolinium|Gd:9;Terbium|Tb:9;Dysprosium|Dy:9;Holmium|Ho:9;Erbium|Er:9;Thulium|Tm:9;Ytterbium|Yb:9;Lutetium|Lu:9;
  Hafnium|Hf:9;Tantalum|Ta:8;Tungsten|Wolfram|W:5;Rhenium|Re:9;Osmium|Os:7;Iridium|Ir:7;Platinum|Pt:3;Gold|Au:1;
  Mercury|Hg:2;Thallium|Tl:8;Lead|Pb:3;Bismuth|Bi:6;Polonium|Po:6;Astatine|At:8;Radon|Rn:5;Francium|Fr:7;Radium|Ra:5;
  Actinium|Ac:8;Thorium|Th:6;Protactinium|Pa:9;Uranium|U:3;Neptunium|Np:7;Plutonium|Pu:3;Americium|Am:7;Curium|Cm:8;
  Berkelium|Bk:8;Californium|Cf:7;Einsteinium|Es:7;Fermium|Fm:8;Mendelevium|Md:8;Nobelium|No:8;Lawrencium|Lr:9;
  Rutherfordium|Rf:8;Dubnium|Db:9;Seaborgium|Sg:9;Bohrium|Bh:9;Hassium|Hs:9;Meitnerium|Mt:9;Darmstadtium|Ds:9;
  Roentgenium|Rg:9;Copernicium|Cn:9;Nihonium|Nh:9;Flerovium|Fl:9;Moscovium|Mc:9;Livermorium|Lv:9;Tennessine|Ts:9;
  Oganesson|Og:8`);

export const CONSTELLATIONS = parse(`Andromeda:3;Antlia:9;Apus:9;Aquarius:2;Aquila:5;Ara:8;Aries:2;Auriga:6;Bootes:6;
  Caelum:9;Camelopardalis:8;Cancer:3;Canes Venatici:8;Canis Major:4;Canis Minor:5;Capricornus|Capricorn:3;Carina:7;
  Cassiopeia:3;Centaurus:5;Cepheus:6;Cetus:6;Chamaeleon:8;Circinus:9;Columba:8;Coma Berenices:8;Corona Australis:8;
  Corona Borealis:7;Corvus:7;Crater:8;Crux|Southern Cross:4;Cygnus:5;Delphinus:7;Dorado:8;Draco:4;Equuleus:9;
  Eridanus:7;Fornax:8;Gemini:2;Grus:8;Hercules:4;Horologium:9;Hydra:5;Hydrus:8;Indus:9;Lacerta:8;Leo:2;Leo Minor:7;
  Lepus:7;Libra:3;Lupus:7;Lynx:7;Lyra:5;Mensa:8;Microscopium:9;Monoceros:7;Musca:8;Norma:9;Octans:9;Ophiuchus:5;
  Orion:1;Pavo:8;Pegasus:3;Perseus:4;Phoenix:5;Pictor:9;Pisces:3;Piscis Austrinus:8;Puppis:8;Pyxis:9;Reticulum:9;
  Sagitta:8;Sagittarius:3;Scorpius|Scorpio:3;Sculptor:8;Scutum:8;Serpens:7;Sextans:9;Taurus:2;Telescopium:9;
  Triangulum:7;Triangulum Australe:9;Tucana:8;Ursa Major|Great Bear:1;Ursa Minor|Little Bear:2;Vela:8;Virgo:3;
  Volans:9;Vulpecula:9`);

export const GREEK_LETTERS = parse(`Alpha:1;Beta:1;Gamma:1;Delta:1;Epsilon:4;Zeta:5;Eta:7;Theta:3;Iota:6;Kappa:5;
  Lambda:4;Mu:5;Nu:7;Xi:7;Omicron:3;Pi:1;Rho:6;Sigma:2;Tau:5;Upsilon:8;Phi:5;Chi:6;Psi:5;Omega:1`);

export const NATO = parse(`Alfa|Alpha:1;Bravo:1;Charlie:1;Delta:1;Echo:2;Foxtrot:2;Golf:5;Hotel:4;India:5;
  Juliett|Juliet:4;Kilo:5;Lima:6;Mike:4;November:5;Oscar:4;Papa:6;Quebec:7;Romeo:3;Sierra:5;Tango:3;Uniform:7;
  Victor:5;Whiskey|Whisky:4;X-ray|Xray:6;Yankee:6;Zulu:4`);

export const SHAKESPEARE = parse(`Hamlet:1;Macbeth:1;Romeo and Juliet:1;Othello:2;King Lear|Lear:3;
  A Midsummer Night's Dream|Midsummer Night's Dream:2;Julius Caesar:3;The Tempest|Tempest:3;
  The Merchant of Venice|Merchant of Venice:4;Much Ado About Nothing|Much Ado:4;Twelfth Night:4;
  The Taming of the Shrew|Taming of the Shrew:4;As You Like It:5;Richard III|Richard 3:4;Henry V|Henry 5:5;
  Antony and Cleopatra|Anthony and Cleopatra:5;The Comedy of Errors|Comedy of Errors:6;
  The Merry Wives of Windsor|Merry Wives of Windsor:7;All's Well That Ends Well:7;Measure for Measure:7;
  Love's Labour's Lost|Love's Labor's Lost:7;The Winter's Tale|Winter's Tale:6;Richard II|Richard 2:6;
  Henry IV Part 1|Henry IV|Henry 4|Henry IV Part One:6;Henry IV Part 2|Henry IV Part Two:7;Henry VI Part 1|Henry VI|Henry 6:8;
  Henry VI Part 2:9;Henry VI Part 3:9;Henry VIII|Henry 8:7;King John:8;Coriolanus:7;Titus Andronicus:7;
  Timon of Athens:9;Troilus and Cressida:8;Cymbeline:9;Pericles|Pericles Prince of Tyre:9;
  The Two Gentlemen of Verona|Two Gentlemen of Verona:8;The Two Noble Kinsmen|Two Noble Kinsmen:9;Edward III|Edward 3:9`);

export const PRESIDENTS = parse(`Washington|George Washington:1;Adams|John Adams|John Quincy Adams:3;
  Jefferson|Thomas Jefferson:3;Madison|James Madison:5;Monroe|James Monroe:6;Jackson|Andrew Jackson:5;
  Van Buren|Martin Van Buren:7;Harrison|William Henry Harrison|Benjamin Harrison:7;Tyler|John Tyler:8;
  Polk|James K Polk|James Polk:8;Taylor|Zachary Taylor:8;Fillmore|Millard Fillmore:8;Pierce|Franklin Pierce:9;
  Buchanan|James Buchanan:8;Lincoln|Abraham Lincoln:1;Johnson|Andrew Johnson|Lyndon Johnson|Lyndon B Johnson|LBJ:5;
  Grant|Ulysses S Grant|Ulysses Grant:5;Hayes|Rutherford B Hayes|Rutherford Hayes:9;Garfield|James Garfield:7;
  Arthur|Chester Arthur|Chester A Arthur:9;Cleveland|Grover Cleveland:7;McKinley|William McKinley:7;
  Roosevelt|Theodore Roosevelt|Teddy Roosevelt|Franklin Roosevelt|Franklin D Roosevelt|FDR:2;
  Taft|William Howard Taft|William Taft:7;Wilson|Woodrow Wilson:5;Harding|Warren Harding|Warren G Harding:8;
  Coolidge|Calvin Coolidge:7;Hoover|Herbert Hoover:6;Truman|Harry Truman|Harry S Truman:5;
  Eisenhower|Dwight Eisenhower|Dwight D Eisenhower:5;Kennedy|John F Kennedy|JFK|John Kennedy:2;Nixon|Richard Nixon:3;
  Ford|Gerald Ford:6;Carter|Jimmy Carter:4;Reagan|Ronald Reagan:3;
  Bush|George Bush|George W Bush|George HW Bush:2;Clinton|Bill Clinton:2;Obama|Barack Obama:1;
  Trump|Donald Trump:1;Biden|Joe Biden:1`);

export const ZODIACS = parse(`Aries:2;Taurus:2;Gemini:2;Cancer:3;Leo:2;Virgo:3;Libra:4;Scorpio:3;Sagittarius:5;
  Capricorn:5;Aquarius:4;Pisces:4;Rat:6;Ox:8;Tiger:5;Rabbit:7;Dragon:5;Snake:6;Horse:7;Goat|Sheep:8;Monkey:6;
  Rooster:8;Dog:7;Pig:7`);

export const OLYMPIC_CITIES = parse(`Athens:2;Paris:1;St Louis|Saint Louis:9;London:1;Stockholm:8;Antwerp:9;Amsterdam:7;
  Los Angeles|LA:3;Berlin:4;Helsinki:8;Melbourne:7;Rome:5;Tokyo:1;Mexico City:6;Munich:5;Montreal:6;Moscow:5;Seoul:5;
  Barcelona:4;Atlanta:4;Sydney:3;Beijing:2;Rio de Janeiro|Rio:2`);
