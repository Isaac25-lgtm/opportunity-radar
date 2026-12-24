/**
 * Heuristic requirement extraction from plain text. Conservative by design: it only records a
 * requirement when explicit wording is present, and results are labelled "heuristic" so matching
 * never says "you qualify" on their strength alone and the UI tells users to confirm on the official page.
 */
import type { EducationLevel } from '../../../shared/constants';
import { educationRank } from '../../../shared/constants';
import { findPlaces, type PlaceHit } from '../../../shared/countries';
import type { Requirements } from '../../../shared/schemas';

const SKILLS = [
  'python', 'sql', 'excel', 'stata', 'spss', 'power bi', 'tableau', 'javascript', 'typescript', 'react', 'node.js',
  'java', 'c#', '.net', 'php', 'laravel', 'django', 'aws', 'azure', 'gcp', 'docker', 'kubernetes', 'linux', 'git',
  'machine learning', 'data analysis', 'data science', 'statistics', 'gis', 'arcgis', 'qgis', 'dhis2', 'odk', 'kobo',
  'monitoring and evaluation', 'm&e', 'project management', 'financial management', 'accounting', 'auditing',
  'procurement', 'supply chain', 'logistics', 'grant management', 'proposal writing', 'report writing', 'research',
  'public health', 'epidemiology', 'nursing', 'clinical', 'pharmacy', 'nutrition', 'wash', 'agriculture', 'agronomy',
  'civil engineering', 'electrical engineering', 'mechanical engineering', 'autocad', 'quantity surveying',
  'construction', 'renewable energy', 'solar', 'teaching', 'curriculum development', 'training', 'facilitation',
  'communications', 'marketing', 'digital marketing', 'social media', 'sales', 'customer service', 'human resources',
  'payroll', 'legal', 'policy analysis', 'advocacy', 'gender', 'child protection', 'livelihoods', 'microfinance',
  'quickbooks', 'sage', 'erp', 'sap', 'salesforce', 'figma', 'ui/ux', 'graphic design', 'photography', 'video editing',
  'cybersecurity', 'networking', 'it support', 'database administration', 'mobile development', 'flutter', 'android',
]; // prettier-ignore

const LANGS = [
  'English', 'French', 'Swahili', 'Kiswahili', 'Luganda', 'Arabic', 'Portuguese', 'Spanish', 'German', 'Amharic',
  'Mandarin', 'Dutch', 'Italian', 'Russian', 'Hindi',
]; // prettier-ignore

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/* ------------------------------------------------------------------ Sentences and negation */

/** Split into sentences without breaking "Ph.D.", "U.S.", "e.g." or decimals. */
function sentences(t: string): string[] {
  return t
    .replace(/\b(ph|m|b)\.\s?(d|sc|a|phil|tech|eng|ed)\.?(?=[\s,;)]|$)/gi, (_, a, b) => `${a}${b}`)
    .replace(/\bU\.\s?S\.(\s?A\.)?/g, 'US')
    .replace(/\bU\.\s?K\./g, 'UK')
    .replace(/\b(e\.g|i\.e|etc|min|no|approx)\./gi, '$1')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“(])|[\n;•●▪]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

const NOT_REQUIRED =
  /\bnot\s+(?:be\s+)?(?:strictly\s+)?(?:required|necessary|needed|mandatory|compulsory|applicable|a requirement)\b|\bno\s+(?:need|requirement)\b|\b(?:do|does|need)\s+not\s+(?:need|require|have to)?|\bexempt(?:ed)?\b|\bwaived\b|\boptional\b/i;
const PREFERRED =
  /\b(?:prefer(?:red|ably|ence)|desirable|an? (?:added |distinct )?(?:advantage|asset|plus)|nice to have|ideally|encouraged)\b/i;

/** Sentences where the pattern is stated as a requirement: not negated, not just preferred. */
const statedIn = (list: string[], re: RegExp) =>
  list.filter((s) => re.test(s) && !NOT_REQUIRED.test(s) && !PREFERRED.test(s));

/* ------------------------------------------------------------------ Nationality, residence, work permission */

const GAP = /^[\s,/&()]*(?:(?:and\/or|and|or|the|both|either)\b[\s,]*)*$/i;
const OPEN_TO_ALL =
  /\b(?:regardless of|irrespective of|any|all)\s+(?:nationalit|citizenship|countr)|\ball nationalities\b|\bopen to (?:all|international|everyone|anyone|candidates worldwide)\b|\bworldwide\b|\bno (?:nationality|citizenship) (?:restriction|requirement)/i;
const RESTRICTS =
  /\bonly\b|\bmust\b|\brestrict|\blimited to\b|\bexclusiv|\beligib|\bopen (?:to|for)\b|\brequire|\breserved\b|\bavailable to\b|\bhave to\b|\bneed to\b|\bare invited\b|\bmay apply\b|\bcan apply\b/i;
const EXCLUDES =
  /\b(?:not|never)\s+(?:open|available|eligible)\b|\bineligible\b|\bexcept\b|\bexcluding\b|\bcannot apply\b|\bmay not apply\b/i;

/** Places directly before position `end`, joined by commas/and/or: "Kenyan, Ugandan or Tanzanian |citizens". */
function chainBefore(hits: PlaceHit[], s: string, end: number, slack = GAP): PlaceHit[] {
  const out: PlaceHit[] = [];
  let edge = end;
  for (const h of [...hits].filter((x) => x.end <= end).reverse()) {
    if (!(out.length ? GAP : slack).test(s.slice(h.end, edge))) break;
    out.unshift(h);
    edge = h.start;
  }
  return out;
}
/** Places directly after position `start`: "citizens of| Kenya, Uganda or Tanzania". */
function chainAfter(hits: PlaceHit[], s: string, start: number): PlaceHit[] {
  const out: PlaceHit[] = [];
  let edge = start;
  const lead =
    /^[\s,:(]*(?:(?:one|any|either)\s+of\s+)?(?:the\s+)?(?:following\s+)?(?:eligible\s+)?(?:countries)?[\s:,(-]*(?:(?:the|an?)\s+)?$/i;
  for (const h of hits.filter((x) => x.start >= start)) {
    if (!(out.length ? GAP : lead).test(s.slice(edge, h.start))) break;
    out.push(h);
    edge = h.end;
  }
  return out;
}

type PlaceRules = {
  nationals: Set<string>;
  excluded: Set<string>;
  work: Set<string>;
  sponsorship: boolean | null;
};

function placeRules(list: string[], jobLike: boolean): PlaceRules {
  const out: PlaceRules = { nationals: new Set(), excluded: new Set(), work: new Set(), sponsorship: null };
  const add = (set: Set<string>, hits: PlaceHit[]) => hits.forEach((h) => set.add(h.place));
  for (const s of list) {
    if (
      /\b(?:visa|relocation) (?:sponsorship|support)[^.]{0,30}\b(?:available|provided|offered)\b|\bwe (?:can |will )?sponsor\b/i.test(
        s,
      ) &&
      !/\b(?:not|no|unable|cannot)\b/i.test(s)
    )
      out.sponsorship = true;
    else if (/\b(?:no|not|unable|cannot|without)\b[^.]{0,40}\b(?:visa )?sponsor/i.test(s))
      out.sponsorship = false;

    const hits = findPlaces(s);
    if (!hits.length) continue;
    const excludes = EXCLUDES.test(s);
    const soft = PREFERRED.test(s) && !/\bonly\b|\bmust\b/i.test(s);

    // Work permission or location: "authorised to work in the US", "must be based in Kenya", "US-based only".
    for (const m of s.matchAll(
      /\b(?:authori[sz]ed|authori[sz]ation|eligible|eligibility|permitted|permission|right|legally able|permit|allowed)\s+(?:to\s+)?(?:legally\s+)?(?:work|live and work)\s+(?:in|within|for)\b|\bwork (?:permit|visa|authori[sz]ation) (?:for|in)\b|\b(?:must|should|need to|required to|have to|only)\b[^.]{0,40}?\b(?:based|located|resid(?:e|ent|ing)|live|living|reside)\s+(?:in|within)\b|\b(?:remote|based|located|candidates?|applicants?)\s*[(,-]?\s*(?:within|in|from)\b(?=[^.]{0,60}\bonly\b)/gi,
    ))
      if (!excludes && !soft) add(out.work, chainAfter(hits, s, m.index + m[0].length));
    for (const h of hits)
      if (
        /^[\s-]*(?:based\s+(?:candidates?|applicants?)?|residents?|candidates?|applicants?)?\s*only\b/i.test(
          s.slice(h.end),
        ) &&
        jobLike &&
        !excludes
      )
        add(out.work, chainBefore(hits, s, h.end));

    if (OPEN_TO_ALL.test(s) && !/\bonly\b/i.test(s)) continue;
    if (!excludes && (soft || NOT_REQUIRED.test(s) || !RESTRICTS.test(s))) continue;

    // Citizenship and residence nouns, with places on either side.
    for (const m of s.matchAll(
      /\b(citizens?|nationals?|citizenship|nationality|passport(?:s| holders?)?|(?:permanent |legal )?residents?|residen(?:ce|cy))\b/gi,
    )) {
      const residence = /resid/i.test(m[1]);
      const target = excludes ? out.excluded : residence && jobLike ? out.work : out.nationals;
      const slack =
        /^[\s,/&()]*(?:(?:and\/or|and|or|the|adult|young|female|women|male)\b[\s,]*)*(?:(?:citizens?|nationals?|(?:permanent |legal )?residents?)\s*(?:and|or|,|\/)\s*)*$/i;
      add(target, chainBefore(hits, s, m.index, slack));
      const after = s
        .slice(m.index + m[0].length)
        .match(
          /^\s*(?:,?\s*(?:and|or|\/)\s*(?:permanent |legal )?(?:residents?|citizens?|nationals?))?\s*(?:(?:of|from|in|is)\b|:)/i,
        );
      if (after) add(target, chainAfter(hits, s, m.index + m[0].length + after[0].length));
    }
    // "Applicants from Kenya and Uganda only", "firms from eligible countries: ...".
    for (const m of s.matchAll(
      /\b(applicants?|candidates?|students?|scholars?|researchers?|graduates?|professionals?|women|men|youths?|people|individuals|firms?|bidders?|companies|suppliers?|organi[sz]ations?|entrepreneurs?)\s+(?:who are |that are |must be |must come )?(?:from|registered in|incorporated in|domiciled in|based in|resident in|residing in|living in)\b/gi,
    ))
      add(
        excludes ? out.excluded : jobLike && /based|resid|living/i.test(m[0]) ? out.work : out.nationals,
        chainAfter(hits, s, m.index + m[0].length),
      );
    // "Open to Kenyan students", "only African researchers".
    for (const m of s.matchAll(
      /\b(applicants?|candidates?|students?|scholars?|researchers?|graduates?|professionals?|women|youths?|firms?|bidders?|companies|countries|organi[sz]ations?)\b/gi,
    ))
      if (
        excludes ||
        /\b(?:only|open (?:only )?(?:to|for)|restricted to|limited to|must be|eligible|reserved for|exclusively)\b/i.test(
          s.slice(Math.max(0, m.index - 140), m.index + m[0].length + 12),
        )
      )
        add(
          excludes ? out.excluded : out.nationals,
          chainBefore(
            hits,
            s,
            m.index,
            /^[\s,]*(?:(?:based|registered|owned|female|young|women|early-career)\b[\s,]*)*$/i,
          ),
        );
  }
  // The same place cannot be both required and ruled out; keep the specific exclusion.
  for (const x of out.excluded) out.nationals.delete(x);
  return out;
}

/* ------------------------------------------------------------------ Degrees: offered vs needed to apply */

const DEGREE =
  /\b(ph\.?\s?d\.?s?|doctorates?|doctoral|post-?docs?|post-?doctoral|master'?s?|masters|msc|m\.sc|mba|mph|mphil|postgraduate|bachelor'?s?|bsc|b\.sc|undergraduate|university degree|first degree|honou?rs degree|diploma)(?![\p{L}])/giu;
type Level = 'diploma' | 'bachelor' | 'master' | 'phd' | 'postdoc';
function levelOf(w: string): Level {
  const x = w.toLowerCase().replace(/[.\s]/g, '');
  if (x.startsWith('post-doc') || x.startsWith('postdoc')) return 'postdoc';
  if (x.startsWith('phd') || x.startsWith('doctor')) return 'phd';
  if (/^(master|msc|mba|mph|mphil|postgraduate)/.test(x)) return 'master';
  if (x === 'diploma') return 'diploma';
  return 'bachelor';
}
const ENTRY_BEFORE =
  /\b(?:hold(?:s|ing|ers? of)?|have|has|having|possess(?:es|ing)?|completed?|completion of|obtained|earned|awarded|with|requires?|required|requirement|minimum|at least|accept(?:s|ed|ing)?|finished|graduated with|qualification)\b(?:\W+\w+){0,6}?\W*$/i;
const OFFER_BEFORE =
  /\b(?:pursu\w*|study\w*|undertak\w*|toward[s]?|for|enrol\w*|admi(?:tted|ssion)\w*|offer\w*|fund\w*|leading to|start\w*|join\w*|complete (?:a|your|their) (?:funded|full))\b(?:\W+\w+){0,4}?\W*$/i;
const ENTRY_AFTER =
  /^(?:\s*(?:degree|qualification|level))?(?:\s+(?:in|of)\s+[^.,;]{2,60}?)?\s*(?:,|\()?\s*(?:holders?\b|graduates?\b|or (?:its |an )?equivalent|(?:is|are|will be)\s+(?:also\s+)?(?:required|accepted|needed|the minimum|eligible)|required\b|may (?:also )?apply|can (?:also )?apply|completed\b|by the (?:start|time))/i;

function degrees(list: string[]) {
  const offered = new Set<Exclude<Level, 'diploma'>>();
  const routes: Level[] = [];
  for (const s of list) {
    if (NOT_REQUIRED.test(s) && !/\baccept/i.test(s)) continue;
    const found: Array<{ level: Level; start: number; end: number; entry: boolean }> = [];
    for (const m of s.matchAll(DEGREE)) {
      const before = s.slice(Math.max(0, m.index - 70), m.index);
      const after = s.slice(m.index + m[0].length, m.index + m[0].length + 90);
      const prev = found.at(-1);
      const joined =
        prev && /^[\s,/]*(?:degree\s*)?(?:and|or|\/|,)?\s*(?:a|an)?\s*$/i.test(s.slice(prev.end, m.index));
      const offer = OFFER_BEFORE.exec(before);
      const entryCue = ENTRY_BEFORE.exec(before);
      // The nearer cue wins: "must hold a master's to pursue a PhD".
      const entry = joined
        ? prev.entry
        : ENTRY_AFTER.test(after) || (!!entryCue && (!offer || entryCue.index > offer.index));
      found.push({ level: levelOf(m[1]), start: m.index, end: m.index + m[0].length, entry });
    }
    const need = found.filter((f) => f.entry && f.level !== 'postdoc');
    for (const f of found) if (!f.entry && f.level !== 'diploma') offered.add(f.level as any);
    if (need.length && !PREFERRED.test(s)) {
      // "a bachelor's AND a master's" needs the higher one; "or" accepts the lower one.
      const both =
        need.length > 1 &&
        /^\s*(?:degree\s*)?(?:and|,)\s*(?:a|an)?\s*$/i.test(s.slice(need[0].end, need[1].start)) &&
        !/\bor\b/i.test(s);
      const sorted = need
        .map((n) => n.level)
        .sort((a, b) => educationRank(a as EducationLevel) - educationRank(b as EducationLevel));
      routes.push(both ? sorted[sorted.length - 1] : sorted[0]);
    }
  }
  // Separate sentences describing alternative routes: the lowest accepted one decides.
  const entry = routes.sort(
    (a, b) => educationRank(a as EducationLevel) - educationRank(b as EducationLevel),
  )[0];
  return { offered: [...offered], entry: (entry as EducationLevel | undefined) ?? null };
}

/* ------------------------------------------------------------------ Main */

/** How notices write currencies. "$" alone is left out: it could be several countries. */
const CURRENCY_SIGNS: Record<string, string> = {
  ugx: 'UGX',
  ush: 'UGX',
  ushs: 'UGX',
  shs: 'UGX',
  usd: 'USD',
  us$: 'USD',
  eur: 'EUR',
  '€': 'EUR',
  gbp: 'GBP',
  '£': 'GBP',
  kes: 'KES',
  ksh: 'KES',
  zar: 'ZAR',
  r: 'ZAR',
  ngn: 'NGN',
  '₦': 'NGN',
  tzs: 'TZS',
  rwf: 'RWF',
  ghs: 'GHS',
  inr: 'INR',
};

export function extractRequirements(
  text: string,
  opts: { category?: string; title?: string } = {},
): Partial<Requirements> {
  const full = opts.title ? `${opts.title}.\n${text}` : text;
  const list = sentences(full.replace(/[ \t\r\f\v]+/g, ' '));
  const t = ` ${full.replace(/\s+/g, ' ')} `;
  const lower = t.toLowerCase();
  const r: Partial<Requirements> = {};
  const study = opts.category === 'scholarship' || opts.category === 'fellowship';
  const jobLike = ['job', 'internship', 'graduate_programme', 'consultancy'].includes(opts.category ?? '');

  // Experience
  const vals: number[] = [];
  for (const s of list) {
    if (NOT_REQUIRED.test(s) || (PREFERRED.test(s) && !/\b(?:minimum|at least|must|require)/i.test(s)))
      continue;
    for (const m of s
      .toLowerCase()
      .matchAll(
        /(\bno more than|\bup to|\bmaximum of|\bless than)?\s*(\d{1,2})\s*(?:-|–|to)?\s*(?:\d{1,2})?\s*\+?\s*(?:\(\w+\)\s*)?(?:years?|yrs)'?\s+(?:of\s+)?(?:relevant\s+|professional\s+|progressive\s+|post[- ]qualification\s+|working\s+|work\s+|proven\s+|hands-on\s+)*(?:experience|work)/g,
      ))
      if (!m[1] && Number(m[2]) > 0 && Number(m[2]) <= 30) vals.push(Number(m[2]));
  }
  if (vals.length) r.min_experience_years = Math.min(...vals);

  // Education
  if (study) {
    const d = degrees(list);
    if (d.offered.length) {
      const order = ['master', 'phd', 'postdoc', 'bachelor'] as const;
      r.degree_levels = order.filter((l) => d.offered.includes(l));
    }
    if (d.entry) r.education_level = d.entry;
    const fund = list
      .filter((s) => !/\bif\b|\bunless\b/i.test(s))
      .join(' ')
      .toLowerCase();
    if (
      /not fully[- ]funded|partial(?:ly)?[- ]funded|partial (?:scholarship|funding|tuition)|tuition[- ]?(?:fee )?waiver|tuition[- ]only|(?:covers?|pays?) (?:only )?(?:part|\d{1,2}%)/.test(
        fund,
      )
    )
      r.funding = 'partial';
    else if (
      /fully[- ]funded|full scholarship|full funding|full tuition[^.]{0,60}(?:living|stipend)|(?:stipend|living)[^.]{0,60}full tuition/.test(
        fund,
      )
    )
      r.funding = 'full';
    const gpa = lower.match(
      /(?:gpa|cgpa|grade point average)\s*(?:of)?\s*(?:at least|minimum|min\.?|of)?\s*(\d(?:\.\d{1,2})?)\s*(?:\/|out of)?\s*(\d(?:\.\d)?)?/,
    );
    if (gpa) {
      const v = Number(gpa[1]);
      const scale = gpa[2] ? Number(gpa[2]) : v <= 4 ? 4 : 5;
      if (v > 0 && v <= scale) {
        r.min_gpa = v;
        r.gpa_scale = scale;
      }
    }
  } else {
    const levels: EducationLevel[] = [];
    for (const s of list) {
      if (NOT_REQUIRED.test(s)) continue;
      if (
        !/degree|qualification|education|required|must have|holder|minimum|bachelor|master|bsc|msc|diploma/i.test(
          s,
        )
      )
        continue;
      // "Bachelor's required; a Master's is an advantage": drop only the preferred part.
      for (const clause of s.split(/[,;]|\bbut\b|\bwhile\b/i))
        if (!PREFERRED.test(clause))
          for (const m of clause.matchAll(DEGREE)) {
            const l = levelOf(m[1]);
            if (l !== 'postdoc') levels.push(l);
          }
    }
    if (levels.length && /degree|qualification|education|required|must have|holder of|minimum/.test(lower))
      r.education_level = levels.sort((a, b) => educationRank(a) - educationRank(b))[0];
  }

  // Skills
  const skills = SKILLS.filter((s) => new RegExp(`[^a-z0-9]${esc(s)}[^a-z0-9]`).test(lower));
  if (skills.length) r.skills = skills.slice(0, 20);

  // Languages
  const langs = LANGS.filter((l) => {
    const n = l.toLowerCase();
    const re = new RegExp(
      `(fluen\\w*|proficien\\w*|command|written and spoken|spoken and written|knowledge)[^.]{0,40}\\b${n}\\b|\\b${n}\\b[^.]{0,25}(fluen\\w*|proficien\\w*|required|essential)`,
      'i',
    );
    return statedIn(list, re).length > 0;
  });
  if (langs.length) r.languages = [...new Set(langs.map((l) => (l === 'Kiswahili' ? 'Swahili' : l)))];

  // Who may apply, and where they must be allowed to work: only from explicit wording.
  const places = placeRules(list, jobLike);
  if (places.nationals.size) r.eligible_countries = [...places.nationals];
  if (places.excluded.size) r.excluded_countries = [...places.excluded];
  if (places.work.size) r.work_countries = [...places.work];
  if (places.sponsorship !== null) r.visa_sponsorship = places.sponsorship;

  // Business / procurement
  if (
    statedIn(
      list,
      /certificate of (?:incorporation|registration)|registered (?:company|firm|business|entity)|duly registered|legally registered/i,
    ).length
  )
    r.registration_required = true;
  if (statedIn(list, /tax clearance|tax compliance certificate/i).length) r.tax_clearance_required = true;
  const certs: string[] = [];
  if (statedIn(list, /\bppda\b[^.]{0,40}(?:register|provider)|register of providers/i).length)
    certs.push('PPDA register of providers');
  for (const s of statedIn(list, /\bISO\s?\d{4,5}/))
    for (const m of s.matchAll(/\bISO\s?(\d{4,5})(?::\d{4})?/g)) certs.push(`ISO ${m[1]}`);
  if (statedIn(list, /\bnema\b[^.]*(?:certif|licen|approv)|(?:certif|licen|approv)[^.]*\bnema\b/i).length)
    certs.push('NEMA certification');
  if (statedIn(list, /\buganda national bureau of standards|\bunbs\b/i).length)
    certs.push('UNBS certification');
  if (certs.length) r.certifications = [...new Set(certs)];
  const lic: string[] = [];
  if (statedIn(list, /trading licen[cs]e/i).length) lic.push('Trading licence');
  if (statedIn(list, /\bnational drug authority|\bnda licen/i).length) lic.push('NDA licence');
  if (statedIn(list, /\buganda registration services bureau|\bursb\b/i).length) lic.push('URSB registration');
  if (lic.length) r.licenses = lic;
  const turnoverText = statedIn(list, /annual turnover/i).join(' ');
  // An amount with its currency first: a year often comes before it ("annual turnover for 2023 of USD 2 million").
  const turnover =
    turnoverText.match(
      /annual turnover.{0,60}?(?<!\w)(?<cur>UGX|USh?s?|Shs\.?|USD|US\$|\$|EUR|€|GBP|£|KES|KSh|ZAR|R|NGN|₦|TZS|RWF|GHS|INR)\s?(?<n>\d[\d,]*(?:\.\d+)?)\s*(?<unit>million|billion|m\b|bn\b)?/i,
    ) ??
    turnoverText.match(
      /annual turnover.{0,60}?(?<!\w)(?<n>\d[\d,]*(?:\.\d+)?)\s*(?<unit>million|billion|m\b|bn\b)?\s*(?<cur>UGX|USD|EUR|GBP|KES|ZAR|NGN|TZS|RWF|GHS|INR)\b/i,
    );
  if (turnover?.groups) {
    let n = Number(turnover.groups.n.replace(/,/g, ''));
    const unit = (turnover.groups.unit ?? '').toLowerCase();
    if (unit.startsWith('m')) n *= 1e6;
    if (unit.startsWith('b')) n *= 1e9;
    const cur = turnover.groups.cur;
    const code = CURRENCY_SIGNS[cur.toLowerCase().replace(/\.$/, '')];
    if (n <= 0) r.min_turnover_text = 'an amount stated in the notice';
    else if (code) {
      r.min_turnover_amount = n;
      r.min_turnover_currency = code;
    } else r.min_turnover_text = `${cur} ${n.toLocaleString('en-US')}`.slice(0, 60);
  }
  // A number without a currency may be a year or a clause number, so it is not repeated.
  else if (turnoverText) r.min_turnover_text = 'an amount stated in the notice';
  const past = statedIn(list, /(?:similar|comparable)\s+(?:\w+\s+){0,2}(?:contracts|assignments|projects)/i)
    .join(' ')
    .toLowerCase()
    .match(
      /(?:at least|minimum of|a minimum of)\s*(\w+)\s*\(?\d?\)?\s*(?:similar|comparable)\s+(?:\w+\s+){0,2}(?:contracts|assignments|projects)/,
    );
  if (past) {
    const words: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
    const n = Number(past[1]) || words[past[1]] || 0;
    if (n > 0) r.min_past_contracts = n;
  }
  const years = lower.match(
    /(?:in (?:operation|business|existence) for|been operating for|existence of) (?:at least |a minimum of )?(\d{1,2}) years/,
  );
  if (years) r.min_years_in_operation = Number(years[1]);

  // Applicant type
  if (/individual consultants?\b|\bindividual consultant selection\b/.test(lower))
    r.applicant_type = 'individual';
  else if (
    /consulting firms|firms? (are|is) invited|eligible (firms|bidders)|bidders|joint venture|consortium/.test(
      lower,
    )
  )
    r.applicant_type = 'business';

  const docs: string[] = [];
  for (const [re, label] of [
    [/\bcurriculum vitae\b|\bcv\b/i, 'CV'],
    [/cover(ing)? letter|motivation letter|letter of motivation/i, 'Cover / motivation letter'],
    [/transcripts?/i, 'Academic transcripts'],
    [/recommendation letters?|letters? of recommendation|referee/i, 'Recommendation letters'],
    [/research proposal/i, 'Research proposal'],
    [/bid security|bid-securing declaration/i, 'Bid security / bid-securing declaration'],
    [/power of attorney/i, 'Power of attorney'],
  ] as Array<[RegExp, string]>)
    if (list.some((s) => re.test(s) && !NOT_REQUIRED.test(s))) docs.push(label);
  if (docs.length) r.required_documents = docs;
  return r;
}
