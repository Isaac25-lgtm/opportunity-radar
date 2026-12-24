/**
 * World countries with demonyms and aliases, plus the country groups that opportunity notices use.
 * Matching resolves free-text nationality/eligibility ("Kenyan", "UK", "Côte d'Ivoire", "ECOWAS")
 * to canonical lower-case country names.
 *
 * Region codes (UN M49 sub-regions, simplified):
 *   NAF North Africa · EAF East Africa · WAF West Africa · MAF Central Africa · SAF Southern Africa
 *   EUR Europe · ME Middle East · AS Asia · OC Oceania · NAM North America · LAM Latin America · CAR Caribbean
 */
type Region = 'NAF' | 'EAF' | 'WAF' | 'MAF' | 'SAF' | 'EUR' | 'ME' | 'AS' | 'OC' | 'NAM' | 'LAM' | 'CAR';

// [canonical name, region, aliases and demonyms]
const COUNTRIES: Array<[string, Region, string[]]> = [
  // Africa
  ['algeria', 'NAF', ['algerian']],
  ['egypt', 'NAF', ['egyptian', 'egypt, arab republic of']],
  ['libya', 'NAF', ['libyan']],
  ['morocco', 'NAF', ['moroccan']],
  ['tunisia', 'NAF', ['tunisian']],
  ['sudan', 'NAF', ['sudanese']],
  ['burundi', 'EAF', ['burundian']],
  ['comoros', 'EAF', ['comoran', 'comorian']],
  ['djibouti', 'EAF', ['djiboutian']],
  ['eritrea', 'EAF', ['eritrean']],
  ['ethiopia', 'EAF', ['ethiopian']],
  ['kenya', 'EAF', ['kenyan']],
  ['madagascar', 'EAF', ['malagasy']],
  ['malawi', 'EAF', ['malawian']],
  ['mauritius', 'EAF', ['mauritian']],
  ['mozambique', 'EAF', ['mozambican']],
  ['rwanda', 'EAF', ['rwandan']],
  ['seychelles', 'EAF', ['seychellois']],
  ['somalia', 'EAF', ['somali']],
  ['south sudan', 'EAF', ['south sudanese']],
  ['tanzania', 'EAF', ['tanzanian', 'united republic of tanzania']],
  ['uganda', 'EAF', ['ugandan', 'ug']],
  ['zambia', 'EAF', ['zambian']],
  ['zimbabwe', 'EAF', ['zimbabwean']],
  ['benin', 'WAF', ['beninese']],
  ['burkina faso', 'WAF', ['burkinabe', 'burkinabé']],
  ['cabo verde', 'WAF', ['cape verde', 'cape verdean', 'cabo verdean']],
  ["cote d'ivoire", 'WAF', ['ivory coast', 'ivorian', 'côte d’ivoire', "côte d'ivoire", 'cote d’ivoire']],
  ['gambia', 'WAF', ['the gambia', 'gambian', 'gambia, the']],
  ['ghana', 'WAF', ['ghanaian']],
  ['guinea', 'WAF', ['guinean']],
  ['guinea-bissau', 'WAF', ['guinea bissau', 'bissau-guinean']],
  ['liberia', 'WAF', ['liberian']],
  ['mali', 'WAF', ['malian']],
  ['mauritania', 'WAF', ['mauritanian']],
  ['niger', 'WAF', ['nigerien']],
  ['nigeria', 'WAF', ['nigerian']],
  ['senegal', 'WAF', ['senegalese']],
  ['sierra leone', 'WAF', ['sierra leonean']],
  ['togo', 'WAF', ['togolese']],
  ['angola', 'MAF', ['angolan']],
  ['cameroon', 'MAF', ['cameroonian']],
  ['central african republic', 'MAF', ['car', 'central african']],
  ['chad', 'MAF', ['chadian']],
  ['congo', 'MAF', ['republic of the congo', 'congo-brazzaville', 'congo brazzaville', 'congo, republic of']],
  [
    'democratic republic of the congo',
    'MAF',
    ['drc', 'dr congo', 'congo, democratic republic of', 'congo-kinshasa'],
  ],
  ['equatorial guinea', 'MAF', ['equatoguinean']],
  ['gabon', 'MAF', ['gabonese']],
  ['sao tome and principe', 'MAF', ['são tomé and príncipe', 'santomean']],
  ['botswana', 'SAF', ['motswana', 'batswana', 'botswanan']],
  ['eswatini', 'SAF', ['swaziland', 'swazi', 'liswati']],
  ['lesotho', 'SAF', ['basotho', 'mosotho']],
  ['namibia', 'SAF', ['namibian']],
  ['south africa', 'SAF', ['south african']],
  // Europe
  ['albania', 'EUR', ['albanian']],
  ['andorra', 'EUR', ['andorran']],
  ['austria', 'EUR', ['austrian']],
  ['belarus', 'EUR', ['belarusian']],
  ['belgium', 'EUR', ['belgian']],
  ['bosnia and herzegovina', 'EUR', ['bosnian', 'bosnia']],
  ['bulgaria', 'EUR', ['bulgarian']],
  ['croatia', 'EUR', ['croatian']],
  ['cyprus', 'EUR', ['cypriot']],
  ['czechia', 'EUR', ['czech republic', 'czech']],
  ['denmark', 'EUR', ['danish', 'dane']],
  ['estonia', 'EUR', ['estonian']],
  ['finland', 'EUR', ['finnish', 'finn']],
  ['france', 'EUR', ['french']],
  ['germany', 'EUR', ['german']],
  ['greece', 'EUR', ['greek']],
  ['hungary', 'EUR', ['hungarian']],
  ['iceland', 'EUR', ['icelandic', 'icelander']],
  ['ireland', 'EUR', ['irish']],
  ['italy', 'EUR', ['italian']],
  ['kosovo', 'EUR', ['kosovar']],
  ['latvia', 'EUR', ['latvian']],
  ['liechtenstein', 'EUR', ['liechtensteiner']],
  ['lithuania', 'EUR', ['lithuanian']],
  ['luxembourg', 'EUR', ['luxembourgish', 'luxembourger']],
  ['malta', 'EUR', ['maltese']],
  ['moldova', 'EUR', ['moldovan']],
  ['monaco', 'EUR', ['monegasque']],
  ['montenegro', 'EUR', ['montenegrin']],
  ['netherlands', 'EUR', ['dutch', 'the netherlands', 'holland']],
  ['north macedonia', 'EUR', ['macedonian', 'macedonia']],
  ['norway', 'EUR', ['norwegian']],
  ['poland', 'EUR', ['polish', 'pole']],
  ['portugal', 'EUR', ['portuguese']],
  ['romania', 'EUR', ['romanian']],
  ['russia', 'EUR', ['russian', 'russian federation']],
  ['san marino', 'EUR', ['sammarinese']],
  ['serbia', 'EUR', ['serbian']],
  ['slovakia', 'EUR', ['slovak', 'slovak republic']],
  ['slovenia', 'EUR', ['slovenian', 'slovene']],
  ['spain', 'EUR', ['spanish', 'spaniard']],
  ['sweden', 'EUR', ['swedish', 'swede']],
  ['switzerland', 'EUR', ['swiss']],
  ['ukraine', 'EUR', ['ukrainian']],
  [
    'united kingdom',
    'EUR',
    ['uk', 'british', 'great britain', 'england', 'scotland', 'wales', 'northern ireland'],
  ],
  // Middle East
  ['bahrain', 'ME', ['bahraini']],
  ['iran', 'ME', ['iranian', 'iran, islamic republic of']],
  ['iraq', 'ME', ['iraqi']],
  ['israel', 'ME', ['israeli']],
  ['jordan', 'ME', ['jordanian']],
  ['kuwait', 'ME', ['kuwaiti']],
  ['lebanon', 'ME', ['lebanese']],
  ['oman', 'ME', ['omani']],
  ['palestine', 'ME', ['palestinian', 'state of palestine', 'west bank and gaza']],
  ['qatar', 'ME', ['qatari']],
  ['saudi arabia', 'ME', ['saudi', 'saudi arabian']],
  ['syria', 'ME', ['syrian', 'syrian arab republic']],
  ['turkey', 'ME', ['turkish', 'turkiye', 'türkiye']],
  ['united arab emirates', 'ME', ['uae', 'emirati']],
  ['yemen', 'ME', ['yemeni', 'yemen, republic of']],
  // Asia
  ['afghanistan', 'AS', ['afghan']],
  ['armenia', 'AS', ['armenian']],
  ['azerbaijan', 'AS', ['azerbaijani']],
  ['bangladesh', 'AS', ['bangladeshi']],
  ['bhutan', 'AS', ['bhutanese']],
  ['brunei', 'AS', ['bruneian', 'brunei darussalam']],
  ['cambodia', 'AS', ['cambodian']],
  ['china', 'AS', ['chinese']],
  ['georgia', 'AS', ['georgian']],
  ['india', 'AS', ['indian']],
  ['indonesia', 'AS', ['indonesian']],
  ['japan', 'AS', ['japanese']],
  ['kazakhstan', 'AS', ['kazakh', 'kazakhstani']],
  ['kyrgyzstan', 'AS', ['kyrgyz', 'kyrgyz republic']],
  ['laos', 'AS', ['lao', 'laotian', 'lao pdr', "lao people's democratic republic"]],
  ['malaysia', 'AS', ['malaysian']],
  ['maldives', 'AS', ['maldivian']],
  ['mongolia', 'AS', ['mongolian']],
  ['myanmar', 'AS', ['burmese', 'burma']],
  ['nepal', 'AS', ['nepali', 'nepalese']],
  ['north korea', 'AS', ['north korean', "korea, democratic people's republic of"]],
  ['pakistan', 'AS', ['pakistani']],
  ['philippines', 'AS', ['filipino', 'philippine']],
  ['singapore', 'AS', ['singaporean']],
  ['south korea', 'AS', ['korea', 'korean', 'south korean', 'republic of korea', 'korea, republic of']],
  ['sri lanka', 'AS', ['sri lankan']],
  ['taiwan', 'AS', ['taiwanese']],
  ['tajikistan', 'AS', ['tajik']],
  ['thailand', 'AS', ['thai']],
  ['timor-leste', 'AS', ['east timor', 'timorese']],
  ['turkmenistan', 'AS', ['turkmen']],
  ['uzbekistan', 'AS', ['uzbek']],
  ['vietnam', 'AS', ['vietnamese', 'viet nam', 'vietnam, socialist republic of']],
  // Oceania
  ['australia', 'OC', ['australian']],
  ['fiji', 'OC', ['fijian']],
  ['kiribati', 'OC', ['i-kiribati']],
  ['marshall islands', 'OC', ['marshallese']],
  ['micronesia', 'OC', ['micronesian', 'micronesia, federated states of']],
  ['nauru', 'OC', ['nauruan']],
  ['new zealand', 'OC', ['new zealander', 'kiwi']],
  ['palau', 'OC', ['palauan']],
  ['papua new guinea', 'OC', ['papua new guinean', 'png']],
  ['samoa', 'OC', ['samoan']],
  ['solomon islands', 'OC', ['solomon islander']],
  ['tonga', 'OC', ['tongan']],
  ['tuvalu', 'OC', ['tuvaluan']],
  ['vanuatu', 'OC', ['ni-vanuatu']],
  // Americas
  ['canada', 'NAM', ['canadian']],
  ['united states', 'NAM', ['usa', 'us', 'u.s.', 'american', 'united states of america']],
  ['mexico', 'LAM', ['mexican']],
  ['argentina', 'LAM', ['argentine', 'argentinian']],
  ['belize', 'LAM', ['belizean']],
  ['bolivia', 'LAM', ['bolivian']],
  ['brazil', 'LAM', ['brazilian']],
  ['chile', 'LAM', ['chilean']],
  ['colombia', 'LAM', ['colombian']],
  ['costa rica', 'LAM', ['costa rican']],
  ['ecuador', 'LAM', ['ecuadorian']],
  ['el salvador', 'LAM', ['salvadoran']],
  ['guatemala', 'LAM', ['guatemalan']],
  ['guyana', 'LAM', ['guyanese']],
  ['honduras', 'LAM', ['honduran']],
  ['nicaragua', 'LAM', ['nicaraguan']],
  ['panama', 'LAM', ['panamanian']],
  ['paraguay', 'LAM', ['paraguayan']],
  ['peru', 'LAM', ['peruvian']],
  ['suriname', 'LAM', ['surinamese']],
  ['uruguay', 'LAM', ['uruguayan']],
  ['venezuela', 'LAM', ['venezuelan', 'venezuela, rb']],
  ['antigua and barbuda', 'CAR', ['antiguan']],
  ['bahamas', 'CAR', ['the bahamas', 'bahamian', 'bahamas, the']],
  ['barbados', 'CAR', ['barbadian', 'bajan']],
  ['cuba', 'CAR', ['cuban']],
  ['dominica', 'CAR', ['dominican (dominica)']],
  ['dominican republic', 'CAR', ['dominican']],
  ['grenada', 'CAR', ['grenadian']],
  ['haiti', 'CAR', ['haitian']],
  ['jamaica', 'CAR', ['jamaican']],
  ['saint kitts and nevis', 'CAR', ['st kitts and nevis', 'kittitian']],
  ['saint lucia', 'CAR', ['st lucia', 'saint lucian']],
  ['saint vincent and the grenadines', 'CAR', ['st vincent and the grenadines', 'vincentian']],
  ['trinidad and tobago', 'CAR', ['trinidadian', 'tobagonian']],
];

const AFRICA_REGIONS: Region[] = ['NAF', 'EAF', 'WAF', 'MAF', 'SAF'];

const COMMONWEALTH = [
  'antigua and barbuda', 'australia', 'bahamas', 'bangladesh', 'barbados', 'belize', 'botswana', 'brunei',
  'cameroon', 'canada', 'cyprus', 'dominica', 'eswatini', 'fiji', 'gabon', 'gambia', 'ghana', 'grenada',
  'guyana', 'india', 'jamaica', 'kenya', 'kiribati', 'lesotho', 'malawi', 'malaysia', 'maldives', 'malta',
  'mauritius', 'mozambique', 'namibia', 'nauru', 'new zealand', 'nigeria', 'pakistan', 'papua new guinea',
  'rwanda', 'saint kitts and nevis', 'saint lucia', 'saint vincent and the grenadines', 'samoa', 'seychelles',
  'sierra leone', 'singapore', 'solomon islands', 'south africa', 'sri lanka', 'tanzania', 'togo', 'tonga',
  'trinidad and tobago', 'tuvalu', 'uganda', 'united kingdom', 'vanuatu', 'zambia',
]; // prettier-ignore

const EU = [
  'austria', 'belgium', 'bulgaria', 'croatia', 'cyprus', 'czechia', 'denmark', 'estonia', 'finland', 'france',
  'germany', 'greece', 'hungary', 'ireland', 'italy', 'latvia', 'lithuania', 'luxembourg', 'malta',
  'netherlands', 'poland', 'portugal', 'romania', 'slovakia', 'slovenia', 'spain', 'sweden',
]; // prettier-ignore

/** East African Community members, plus the wider Horn as notices often use "East Africa" loosely. */
const EAST_AFRICA = [
  'burundi', 'democratic republic of the congo', 'kenya', 'rwanda', 'somalia', 'south sudan', 'tanzania',
  'uganda', 'ethiopia', 'eritrea', 'djibouti',
]; // prettier-ignore
const EAC = EAST_AFRICA.slice(0, 8);

const ECOWAS = [
  'benin', 'cabo verde', "cote d'ivoire", 'gambia', 'ghana', 'guinea', 'guinea-bissau',
  'liberia', 'nigeria', 'senegal', 'sierra leone', 'togo',
]; // prettier-ignore

const SADC = [
  'angola', 'botswana', 'comoros', 'democratic republic of the congo', 'eswatini', 'lesotho', 'madagascar',
  'malawi', 'mauritius', 'mozambique', 'namibia', 'seychelles', 'south africa', 'tanzania', 'zambia', 'zimbabwe',
]; // prettier-ignore

const norm = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();

const BY_KEY = new Map<string, string>();
const REGION = new Map<string, Region>();
for (const [name, region, aliases] of COUNTRIES) {
  REGION.set(name, region);
  for (const k of [name, ...aliases]) BY_KEY.set(norm(k), name);
}

/** Canonical country name for a name, demonym or alias; the normalised input if unknown. */
export function canonicalCountry(c: string | null | undefined): string {
  const n = norm(c ?? '');
  if (!n) return '';
  return BY_KEY.get(n) ?? BY_KEY.get(n.replace(/^the /, '')) ?? n;
}

export const isKnownCountry = (c: string) => REGION.has(canonicalCountry(c));

const inRegions = (country: string, regions: Region[]) => {
  const r = REGION.get(country);
  return !!r && regions.includes(r);
};

/** Country groups notices use, mapped to a membership test on a canonical country. */
const GROUPS: Array<[string[], (c: string) => boolean]> = [
  [['any', 'all', 'international', 'worldwide', 'all countries', 'global', 'any country', 'all nationalities'], () => true],
  [['africa', 'african countries', 'african nationals', 'pan-african', 'african union'], (c) => inRegions(c, AFRICA_REGIONS)],
  // World Bank usage: Sudan counts as sub-Saharan.
  [['sub-saharan africa', 'sub saharan africa', 'ssa'], (c) => inRegions(c, AFRICA_REGIONS) && !['algeria', 'egypt', 'libya', 'morocco', 'tunisia'].includes(c)],
  [['north africa', 'northern africa'], (c) => inRegions(c, ['NAF'])],
  // Common usage, not the UN grouping: Zambia, Zimbabwe, Malawi and Mozambique count as Southern Africa.
  [['east africa', 'eastern africa'], (c) => EAST_AFRICA.includes(c)],
  [['horn of africa'], (c) => ['djibouti', 'eritrea', 'ethiopia', 'somalia'].includes(c)],
  [['eac', 'east african community'], (c) => EAC.includes(c)],
  [['west africa', 'western africa'], (c) => inRegions(c, ['WAF'])],
  [['ecowas'], (c) => ECOWAS.includes(c)],
  [['southern africa'], (c) => inRegions(c, ['SAF']) || SADC.includes(c)],
  [['sadc'], (c) => SADC.includes(c)],
  [['central africa', 'middle africa'], (c) => inRegions(c, ['MAF'])],
  [['commonwealth', 'commonwealth countries', 'commonwealth nations'], (c) => COMMONWEALTH.includes(c)],
  [['european union', 'eu', 'eu member states'], (c) => EU.includes(c)],
  [['europe'], (c) => inRegions(c, ['EUR'])],
  [['mena', 'middle east and north africa'], (c) => inRegions(c, ['ME']) || (inRegions(c, ['NAF']) && c !== 'sudan')],
  [['middle east'], (c) => inRegions(c, ['ME']) || c === 'egypt'],
  [['asia'], (c) => inRegions(c, ['AS', 'ME'])],
  [['asia-pacific', 'asia pacific', 'apac'], (c) => inRegions(c, ['AS', 'ME', 'OC'])],
  [['emea'], (c) => inRegions(c, ['EUR', 'ME', ...AFRICA_REGIONS])],
  [['uk and eu', 'eu and uk'], (c) => EU.includes(c) || c === 'united kingdom'],
  [['latin america', 'latin america and the caribbean', 'latam', 'lac'], (c) => inRegions(c, ['LAM', 'CAR'])],
  [['caribbean'], (c) => inRegions(c, ['CAR'])],
  [['north america', 'northern america'], (c) => inRegions(c, ['NAM'])],
  [['americas', 'the americas'], (c) => inRegions(c, ['NAM', 'LAM', 'CAR'])],
  [['oceania', 'pacific', 'pacific islands'], (c) => inRegions(c, ['OC'])],
]; // prettier-ignore

const GROUP_INDEX = new Map<string, (c: string) => boolean>();
for (const [names, test] of GROUPS) for (const n of names) GROUP_INDEX.set(norm(n), test);

export type CountryCheck = 'yes' | 'no' | 'unknown';

/**
 * Is a person/company from `country` covered by an eligibility list?
 * - 'yes'     the country is named, or belongs to a group we can resolve;
 * - 'no'      every entry is a country or a resolvable group, and none covers it;
 * - 'unknown' the country is unrecognised, or an entry is a group we cannot resolve reliably
 *             (e.g. "developing countries", "low and middle income countries"), so the person must confirm.
 */
export function countryEligibility(list: string[], country: string): CountryCheck {
  if (!list.length) return 'yes';
  const c = canonicalCountry(country);
  let unresolved = !REGION.has(c);
  for (const raw of list) {
    const entry = norm(raw);
    if (!entry) continue;
    const group = GROUP_INDEX.get(entry);
    if (group) {
      if (group('') === true) return 'yes'; // open eligibility
      if (REGION.has(c) && group(c)) return 'yes';
      continue;
    }
    const named = canonicalCountry(entry);
    if (named === c) return 'yes';
    if (!REGION.has(named)) unresolved = true;
  }
  return unresolved ? 'unknown' : 'no';
}

export function isEastAfrican(country: string): boolean {
  return EAST_AFRICA.includes(canonicalCountry(country));
}

/** Same UN sub-region (e.g. both West Africa), used for a "nearby" location score. */
export function sameRegion(a: string, b: string): boolean {
  const ra = REGION.get(canonicalCountry(a));
  return !!ra && ra === REGION.get(canonicalCountry(b));
}

const SMALL_WORDS = new Set(['and', 'of', 'the']);
const SPECIAL_NAMES: Record<string, string> = {
  "cote d'ivoire": "Côte d'Ivoire",
  'sao tome and principe': 'São Tomé and Príncipe',
  'guinea-bissau': 'Guinea-Bissau',
  'timor-leste': 'Timor-Leste',
};

/** All countries in their usual written form ("United Kingdom", "Côte d'Ivoire"), sorted. */
export function worldCountryNames(): string[] {
  return COUNTRIES.map(([name]) => {
    if (SPECIAL_NAMES[name]) return SPECIAL_NAMES[name];
    return name
      .split(' ')
      .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w[0].toUpperCase() + w.slice(1)))
      .join(' ');
  }).sort((a, b) => a.localeCompare(b));
}

/** Regions people can choose as "where I want opportunities from", in display form. */
export const REGION_CHOICES = [
  'Worldwide',
  'Africa',
  'East Africa',
  'West Africa',
  'Southern Africa',
  'Central Africa',
  'North Africa',
  'Europe',
  'European Union',
  'Middle East',
  'Asia',
  'Oceania',
  'North America',
  'Latin America and the Caribbean',
  'Commonwealth',
];

const WORLDWIDE = new Set([
  'worldwide',
  'anywhere',
  'global',
  'international',
  'any country',
  'all countries',
]);

export const isWorldwide = (place: string) => WORLDWIDE.has(norm(place));

/**
 * Does a location preference ("Worldwide", a region such as "West Africa", or a country) cover a country?
 * Unknown or empty countries are only covered by Worldwide.
 */
export function placeCovers(preference: string, country: string): boolean {
  if (isWorldwide(preference)) return true;
  const c = canonicalCountry(country);
  if (!REGION.has(c)) return false;
  const group = GROUP_INDEX.get(norm(preference));
  if (group) return group(c);
  return canonicalCountry(preference) === c;
}

/** Funders also publish notices for a whole region ("Eastern and Southern Africa"). */
const NOTICE_REGIONS: Record<string, string[]> = {
  'western and central africa': ['West Africa', 'Central Africa'],
  'eastern and southern africa': ['East Africa', 'Southern Africa'],
  'horn of africa': ['East Africa'],
  'east asia and pacific': ['Asia', 'Oceania'],
  'south asia': ['Asia'],
  'central asia': ['Asia'],
  'western balkans': ['Europe'],
  'latin america': ['Latin America and the Caribbean'],
  caribbean: ['Latin America and the Caribbean'],
};

/**
 * How a place someone works in relates to where a notice is for: 'yes' it is covered, 'near' it is in the
 * same region, 'no' it is somewhere else, or null when we do not recognise the notice's place.
 */
export function placeRelation(mine: string[], place: string): 'yes' | 'near' | 'no' | null {
  if (mine.some((m) => isWorldwide(m))) return 'yes';
  // Only towns or free text: we cannot say where that is.
  if (!mine.some((m) => isKnownCountry(m) || GROUP_INDEX.has(norm(m)))) return null;
  if (isKnownCountry(place)) {
    if (mine.some((m) => placeCovers(m, place))) return 'yes';
    return mine.some((m) => sameRegion(m, place)) ? 'near' : 'no';
  }
  const parts = NOTICE_REGIONS[norm(place)] ?? (GROUP_INDEX.has(norm(place)) ? [place] : null);
  if (!parts) return null;
  const covered = mine.some((m) => parts.some((r) => norm(r) === norm(m) || placeCovers(r, m)));
  return covered ? 'yes' : 'no';
}

/** The region a country belongs to, as one of REGION_CHOICES (for "nearby" suggestions). */
export function regionOf(country: string): string | null {
  const r = REGION.get(canonicalCountry(country));
  if (!r) return null;
  if (r === 'EAF') return isEastAfrican(country) ? 'East Africa' : 'Southern Africa';
  const names: Record<Region, string> = {
    NAF: 'North Africa', EAF: 'East Africa', WAF: 'West Africa', MAF: 'Central Africa', SAF: 'Southern Africa',
    EUR: 'Europe', ME: 'Middle East', AS: 'Asia', OC: 'Oceania', NAM: 'North America',
    LAM: 'Latin America and the Caribbean', CAR: 'Latin America and the Caribbean',
  }; // prettier-ignore
  return names[r];
}

/**
 * Notices for regional projects name a region instead of a country (World Bank style). These labels are
 * included when filtering by the broader region they belong to.
 */
const REGIONAL_LABELS: Record<string, string[]> = {
  africa: ['africa', 'eastern and southern africa', 'western and central africa', 'central africa', 'east africa', 'west africa', 'southern africa', 'sub-saharan africa', 'north africa'],
  'east africa': ['east africa', 'eastern africa', 'eastern and southern africa'],
  'west africa': ['west africa', 'western africa', 'western and central africa'],
  'southern africa': ['southern africa', 'eastern and southern africa'],
  'central africa': ['central africa', 'western and central africa'],
  'north africa': ['north africa', 'middle east and north africa'],
  europe: ['europe', 'europe and central asia', 'western balkans'],
  'middle east': ['middle east', 'middle east and north africa'],
  asia: ['asia', 'east asia and pacific', 'south asia', 'central asia', 'europe and central asia'],
  oceania: ['pacific islands', 'east asia and pacific'],
  'latin america and the caribbean': ['latin america', 'latin america and caribbean', 'caribbean', 'central america'],
}; // prettier-ignore

/**
 * Every lower-case name a source might use for the countries a region covers (names, aliases and regional
 * labels), for database filters. Returns null for Worldwide (no filter) or an unknown place.
 */
export function countryNamesIn(region: string): string[] | null {
  if (isWorldwide(region)) return null;
  const key = norm(region);
  const group = GROUP_INDEX.get(key);
  let covered: (c: string) => boolean;
  if (group) covered = group;
  else {
    const c = canonicalCountry(region);
    if (!REGION.has(c)) return null;
    covered = (x) => x === c;
  }
  const names = new Set<string>(REGIONAL_LABELS[key] ?? []);
  for (const [alias, country] of BY_KEY) if (covered(country)) names.add(alias);
  for (const display of worldCountryNames())
    if (covered(canonicalCountry(display))) names.add(display.toLowerCase());
  return [...names];
}

/* ------------------------------------------------------------------ Reading places out of text */

/** Adjectives and spellings notices use for groups ("African nationals", "EU citizens"). */
const GROUP_WORDS: Record<string, string> = {
  african: 'Africa',
  africa: 'Africa',
  'pan-african': 'Africa',
  'sub-saharan african': 'Sub-Saharan Africa',
  'sub-saharan africa': 'Sub-Saharan Africa',
  'east african': 'East Africa',
  'eastern african': 'East Africa',
  'east africa': 'East Africa',
  'east african community': 'East African Community',
  'eac partner states': 'East African Community',
  eac: 'East African Community',
  'west african': 'West Africa',
  'west africa': 'West Africa',
  ecowas: 'ECOWAS',
  'southern african': 'Southern Africa',
  'southern africa': 'Southern Africa',
  sadc: 'SADC',
  'central african': 'Central Africa',
  'central africa': 'Central Africa',
  'north african': 'North Africa',
  'north africa': 'North Africa',
  'horn of africa': 'Horn of Africa',
  commonwealth: 'Commonwealth',
  'european union': 'European Union',
  eu: 'European Union',
  european: 'Europe',
  europe: 'Europe',
  emea: 'EMEA',
  apac: 'APAC',
  asian: 'Asia',
  asia: 'Asia',
  'asia-pacific': 'Asia-Pacific',
  'middle eastern': 'Middle East',
  'middle east': 'Middle East',
  mena: 'MENA',
  'latin american': 'Latin America',
  'latin america': 'Latin America',
  latam: 'Latin America',
  caribbean: 'Caribbean',
  'north america': 'North America',
  'north american': 'North America',
  americas: 'Americas',
  oceania: 'Oceania',
  pacific: 'Oceania',
  // Recognised as restrictions, but membership cannot be decided from the name alone.
  'developing countries': 'Developing countries',
  'developing country': 'Developing countries',
  'low- and middle-income countries': 'Low- and middle-income countries',
  'low and middle income countries': 'Low- and middle-income countries',
  'least developed countries': 'Least developed countries',
  'global south': 'Global South',
  oda: 'ODA-eligible countries',
  'oda-eligible': 'ODA-eligible countries',
  congolese: 'Congolese',
};

const DISPLAY = new Map(worldCountryNames().map((n) => [canonicalCountry(n), n]));
/** A country's usual written form, or the text unchanged when it is not a known country. */
export const displayName = (c: string) => DISPLAY.get(canonicalCountry(c)) ?? c;

const PLACE_WORDS = new Map<string, string>();
for (const [k, v] of Object.entries(GROUP_WORDS)) PLACE_WORDS.set(norm(k), v);
for (const [k, c] of BY_KEY) PLACE_WORDS.set(k, DISPLAY.get(c) ?? c);
// Short codes are ordinary words in lower case ("open to us"), so they must be written in capitals.
const SHORT_CODE = new Set([
  'us',
  'uk',
  'eu',
  'ug',
  'uae',
  'drc',
  'eac',
  'oda',
  'usa',
  'lac',
  'ssa',
  'emea',
  'apac',
]);
const PLACE_RE = new RegExp(
  `(?<![\\p{L}\\p{N}])(${[...PLACE_WORDS.keys()]
    .sort((a, b) => b.length - a.length)
    .map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+'))
    .join('|')})(?![\\p{L}\\p{N}])`,
  'giu',
);

export type PlaceHit = { place: string; start: number; end: number };

/**
 * Countries, nationalities and groups named in a text, longest name first, so "South African" is South
 * Africa and never Africa.
 */
export function findPlaces(text: string): PlaceHit[] {
  // One output character per input character, so positions stay valid.
  const flat = Array.from(text, (ch) => {
    const n = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[’`]/g, "'");
    return n.length === ch.length ? n : ch;
  }).join('');
  const out: PlaceHit[] = [];
  for (const m of flat.matchAll(PLACE_RE)) {
    const key = norm(m[1]);
    if (SHORT_CODE.has(key) && m[1] !== m[1].toUpperCase()) continue;
    const place = PLACE_WORDS.get(key);
    if (place) out.push({ place, start: m.index, end: m.index + m[1].length });
  }
  return out;
}

/**
 * A source's location field such as "USA Only", "Europe, Israel" or "Worldwide", as places a worker must be
 * in. Worldwide (or nothing stated) is an empty list. Text we do not recognise is kept, so eligibility
 * becomes "check this" instead of a silent yes.
 */
export function placesFromField(value: string | null | undefined): string[] {
  const v = (value ?? '').trim();
  if (!v || /\b(worldwide|anywhere|global|any country|all countries)\b/i.test(v)) return [];
  const out = new Set<string>();
  for (const group of v.split(/[;|]/)) {
    const known: string[] = [];
    const other: string[] = [];
    for (const part of group.split(/[,/]|\s+(?:and|or)\s+|\s&\s/i)) {
      const p = part
        .replace(
          /\b(only|remote|home|based|office|locations?|residents?|candidates?|preferred)\b|[():]/gi,
          ' ',
        )
        .replace(/^[\s–-]+|[\s–-]+$/g, '');
      if (!p) continue;
      const hits = findPlaces(/^(us|uk|eu|usa|uae)$/i.test(p) ? p.toUpperCase() : p);
      if (hits.length) known.push(...hits.map((h) => h.place));
      else other.push(p.slice(0, 80));
    }
    // "Nairobi, Kenya": the country is the rule; the city adds nothing we can check.
    for (const x of known.length ? known : other) out.add(x);
  }
  return [...out];
}
