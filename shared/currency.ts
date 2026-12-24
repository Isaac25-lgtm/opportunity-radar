import { canonicalCountry } from './countries';

/** Units of each currency for one US dollar, e.g. { USD: 1, EUR: 0.86 }. */
export type Rates = Record<string, number>;

/** Currency in daily use, by country (ISO 3166 codes). Countries that use dollars, or are not listed, get USD. */
const USED_IN: Record<string, string> = {
  EUR: 'AT BE BG CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK AD MC ME SM VA XK AX GF GP MQ RE YT PM BL MF',
  GBP: 'GB GG IM JE',
  XOF: 'BF BJ CI GW ML NE SN TG',
  XAF: 'CF CG CM GA GQ TD',
  XCD: 'AG AI DM GD KN LC MS VC',
  XPF: 'NC PF WF',
  AUD: 'AU KI NR TV CX CC NF',
  NZD: 'NZ CK NU TK PN',
  NOK: 'NO SJ',
  DKK: 'DK FO GL',
  CHF: 'CH LI',
  MAD: 'MA EH',
  ILS: 'IL PS',
  AED: 'AE', AFN: 'AF', ALL: 'AL', AMD: 'AM', AOA: 'AO', ARS: 'AR', AWG: 'AW', AZN: 'AZ', BAM: 'BA', BBD: 'BB',
  BDT: 'BD', BHD: 'BH', BIF: 'BI', BMD: 'BM', BND: 'BN', BOB: 'BO', BRL: 'BR', BSD: 'BS', BTN: 'BT', BWP: 'BW',
  BYN: 'BY', BZD: 'BZ', CAD: 'CA', CDF: 'CD', CLP: 'CL', CNY: 'CN', COP: 'CO', CRC: 'CR', CUP: 'CU', CVE: 'CV',
  CZK: 'CZ', DJF: 'DJ', DOP: 'DO', DZD: 'DZ', EGP: 'EG', ERN: 'ER', ETB: 'ET', FJD: 'FJ', FKP: 'FK', GEL: 'GE',
  GHS: 'GH', GIP: 'GI', GMD: 'GM', GNF: 'GN', GTQ: 'GT', GYD: 'GY', HKD: 'HK', HNL: 'HN', HTG: 'HT', HUF: 'HU',
  IDR: 'ID', INR: 'IN', IQD: 'IQ', IRR: 'IR', ISK: 'IS', JMD: 'JM', JOD: 'JO', JPY: 'JP', KES: 'KE', KGS: 'KG',
  KHR: 'KH', KMF: 'KM', KRW: 'KR', KWD: 'KW', KYD: 'KY', KZT: 'KZ', LAK: 'LA', LBP: 'LB', LKR: 'LK', LRD: 'LR',
  LSL: 'LS', LYD: 'LY', MDL: 'MD', MGA: 'MG', MKD: 'MK', MMK: 'MM', MNT: 'MN', MOP: 'MO', MRU: 'MR', MUR: 'MU',
  MVR: 'MV', MWK: 'MW', MXN: 'MX', MYR: 'MY', MZN: 'MZ', NAD: 'NA', NGN: 'NG', NIO: 'NI', NPR: 'NP', OMR: 'OM',
  PEN: 'PE', PGK: 'PG', PHP: 'PH', PKR: 'PK', PLN: 'PL', PYG: 'PY', QAR: 'QA', RON: 'RO', RSD: 'RS', RUB: 'RU',
  RWF: 'RW', SAR: 'SA', SBD: 'SB', SCR: 'SC', SDG: 'SD', SEK: 'SE', SGD: 'SG', SHP: 'SH', SLE: 'SL', SOS: 'SO',
  SRD: 'SR', SSP: 'SS', STN: 'ST', SYP: 'SY', SZL: 'SZ', THB: 'TH', TJS: 'TJ', TMT: 'TM', TND: 'TN', TOP: 'TO',
  TRY: 'TR', TTD: 'TT', TWD: 'TW', TZS: 'TZ', UAH: 'UA', UGX: 'UG', UYU: 'UY', UZS: 'UZ', VES: 'VE', VND: 'VN',
  VUV: 'VU', WST: 'WS', YER: 'YE', ZAR: 'ZA', ZMW: 'ZM',
}; // prettier-ignore

const BY_COUNTRY = new Map<string, string>();
for (const [cur, codes] of Object.entries(USED_IN)) for (const c of codes.split(' ')) BY_COUNTRY.set(c, cur);

/** Every currency we show, dollars first. */
export const CURRENCIES = ['USD', ...Object.keys(USED_IN).sort()];
export const isCurrency = (c: unknown): c is string => typeof c === 'string' && CURRENCIES.includes(c);

export const currencyOfCountry = (iso: string | null | undefined) =>
  BY_COUNTRY.get((iso ?? '').toUpperCase()) ?? 'USD';

/** "Uganda shilling"-style name in English; the code when the browser does not know it. */
export function currencyName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function countryName(iso: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(iso) ?? iso;
  } catch {
    return iso;
  }
}

/** Names that browsers write differently ("Myanmar (Burma)", "Congo - Kinshasa"). */
const NAMED: Array<[string, string]> = [
  ['United States', 'US'],
  ['Antigua and Barbuda', 'AG'],
  ['Bosnia and Herzegovina', 'BA'],
  ['Congo', 'CG'],
  ['Democratic Republic of the Congo', 'CD'],
  ['Myanmar', 'MM'],
  ['Palestine', 'PS'],
  ['Saint Kitts and Nevis', 'KN'],
  ['Saint Lucia', 'LC'],
  ['Saint Vincent and the Grenadines', 'VC'],
  ['São Tomé and Príncipe', 'ST'],
  ['Trinidad and Tobago', 'TT'],
];

let codes: Map<string, string> | null = null;
/** ISO code for a country as people write it in a profile ("Uganda", "UK", "Ivory Coast"). */
export function countryCode(name: string | null | undefined): string | null {
  const c = canonicalCountry(name);
  if (!c) return null;
  if (!codes) {
    codes = new Map(NAMED.map(([name, iso]) => [canonicalCountry(name), iso]));
    for (let a = 65; a < 91; a++)
      for (let b = 65; b < 91; b++) {
        const iso = String.fromCharCode(a, b);
        const n = countryName(iso);
        // Old and reserved codes come back as the code itself or repeat a name: the first one stays.
        if (n !== iso && !codes.has(canonicalCountry(n))) codes.set(canonicalCountry(n), iso);
      }
  }
  return codes.get(c) ?? null;
}

/** The amount in another currency, or null when a rate is missing. */
export function convert(amount: number, from: string, to: string, rates: Rates | null): number | null {
  if (from === to) return amount;
  const a = rates?.[from];
  const b = rates?.[to];
  return a && b ? (amount / a) * b : null;
}

/** Three significant digits: a converted amount is never exact, so it should not look exact. */
export const roughly = (n: number) => (n === 0 ? 0 : Number(n.toPrecision(3)));

/** "$15", "€13.80", "UGX 55,500", "UGX 1.2B". Dollars other than US dollars say which ("CA$20"). */
export function formatAmount(amount: number, currency: string, compact = Math.abs(amount) >= 1e6): string {
  try {
    const f = (min: number, max: number) =>
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency,
        minimumFractionDigits: min,
        maximumFractionDigits: max,
        ...(compact ? { notation: 'compact' as const } : {}),
      }).format(amount);
    if (compact) return f(0, 2);
    // Cents matter for small amounts only.
    return Math.abs(amount) >= 100 || Number.isInteger(amount) ? f(0, 0) : f(2, 2);
  } catch {
    return `${currency} ${Math.round(amount).toLocaleString('en-US')}`;
  }
}

/** "about UGX 55,500" for an amount stated in another currency; null when it is the same or unknown. */
export function aboutIn(amount: number, from: string, to: string, rates: Rates | null): string | null {
  if (from === to) return null;
  const n = convert(amount, from, to, rates);
  return n === null ? null : `about ${formatAmount(roughly(n), to)}`;
}

/** Reads "GBP 250,000". Only amounts with a currency code: "$" alone could be several countries. */
export function parseStated(text: unknown): { amount: number; currency: string } | null {
  const m = typeof text === 'string' && /^([A-Z]{3})\s?([\d,]+(?:\.\d+)?)$/.exec(text.trim());
  if (!m || !isCurrency(m[1])) return null;
  const amount = Number(m[2].replace(/,/g, ''));
  return amount > 0 ? { amount, currency: m[1] } : null;
}

/** Reads pay such as "$85k - $155k" or "$14 - $20/hour". Our job sources that write "$" mean US dollars. */
export function parsePay(text: unknown): { from: number; to: number; per: string } | null {
  const m =
    typeof text === 'string' &&
    /^\$\s?(\d+(?:,\d{3})*(?:\.\d+)?)\s?(k)?(?:\s?[-–]\s?\$?\s?(\d+(?:,\d{3})*(?:\.\d+)?)\s?(k)?)?\s*(?:\/\s?|per\s)?(hour|day|week|month|year)?$/i.exec(
      text.trim(),
    );
  if (!m) return null;
  const n = (v: string, k?: string) => Number(v.replace(/,/g, '')) * (k ? 1000 : 1);
  const to = m[3] ? n(m[3], m[4]) : n(m[1], m[2]);
  // "$85 - 155k": the k belongs to both.
  const from = n(m[1], m[2] ?? (m[3] && m[4]));
  return from > 0 && to >= from
    ? { from, to, per: m[5] ? ` a${/^h/i.test(m[5]) ? 'n' : ''} ${m[5].toLowerCase()}` : '' }
    : null;
}
