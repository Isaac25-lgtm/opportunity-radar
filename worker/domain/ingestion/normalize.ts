import { sha256Hex } from '../../lib/crypto';
import { normalizeUrl } from '../../lib/url';
import { canonicalCountry, norm } from '../matching/common';
import type { NormalizedItem } from './types';

/** IANA zone for countries that have a single one (or one used for nearly all public notices). */
export const COUNTRY_TZ: Record<string, string> = {
  uganda: 'Africa/Kampala', kenya: 'Africa/Nairobi', tanzania: 'Africa/Dar_es_Salaam', 'south sudan': 'Africa/Juba',
  rwanda: 'Africa/Kigali', burundi: 'Africa/Bujumbura', ethiopia: 'Africa/Addis_Ababa', somalia: 'Africa/Mogadishu',
  eritrea: 'Africa/Asmara', djibouti: 'Africa/Djibouti', sudan: 'Africa/Khartoum', egypt: 'Africa/Cairo',
  libya: 'Africa/Tripoli', tunisia: 'Africa/Tunis', algeria: 'Africa/Algiers', morocco: 'Africa/Casablanca',
  mauritania: 'Africa/Nouakchott', mali: 'Africa/Bamako', niger: 'Africa/Niamey', 'burkina faso': 'Africa/Ouagadougou',
  senegal: 'Africa/Dakar', gambia: 'Africa/Banjul', guinea: 'Africa/Conakry', 'guinea-bissau': 'Africa/Bissau',
  'sierra leone': 'Africa/Freetown', liberia: 'Africa/Monrovia', "cote d'ivoire": 'Africa/Abidjan', ghana: 'Africa/Accra',
  togo: 'Africa/Lome', benin: 'Africa/Porto-Novo', nigeria: 'Africa/Lagos', 'cabo verde': 'Atlantic/Cape_Verde',
  cameroon: 'Africa/Douala', chad: 'Africa/Ndjamena', 'central african republic': 'Africa/Bangui', gabon: 'Africa/Libreville',
  'equatorial guinea': 'Africa/Malabo', congo: 'Africa/Brazzaville', 'sao tome and principe': 'Africa/Sao_Tome',
  angola: 'Africa/Luanda', zambia: 'Africa/Lusaka', malawi: 'Africa/Blantyre', mozambique: 'Africa/Maputo',
  zimbabwe: 'Africa/Harare', botswana: 'Africa/Gaborone', namibia: 'Africa/Windhoek', 'south africa': 'Africa/Johannesburg',
  lesotho: 'Africa/Maseru', eswatini: 'Africa/Mbabane', madagascar: 'Indian/Antananarivo', mauritius: 'Indian/Mauritius',
  comoros: 'Indian/Comoro', seychelles: 'Indian/Mahe', 'united kingdom': 'Europe/London', ireland: 'Europe/Dublin',
  france: 'Europe/Paris', germany: 'Europe/Berlin', netherlands: 'Europe/Amsterdam', belgium: 'Europe/Brussels',
  spain: 'Europe/Madrid', italy: 'Europe/Rome', switzerland: 'Europe/Zurich', austria: 'Europe/Vienna', sweden: 'Europe/Stockholm',
  norway: 'Europe/Oslo', denmark: 'Europe/Copenhagen', finland: 'Europe/Helsinki', poland: 'Europe/Warsaw',
  ukraine: 'Europe/Kyiv', moldova: 'Europe/Chisinau', romania: 'Europe/Bucharest', serbia: 'Europe/Belgrade',
  'bosnia and herzegovina': 'Europe/Sarajevo', 'north macedonia': 'Europe/Skopje', albania: 'Europe/Tirane', kosovo: 'Europe/Belgrade',
  montenegro: 'Europe/Podgorica', croatia: 'Europe/Zagreb', bulgaria: 'Europe/Sofia', greece: 'Europe/Athens', turkey: 'Europe/Istanbul',
  georgia: 'Asia/Tbilisi', armenia: 'Asia/Yerevan', azerbaijan: 'Asia/Baku', uzbekistan: 'Asia/Tashkent', tajikistan: 'Asia/Dushanbe',
  kyrgyzstan: 'Asia/Bishkek', turkmenistan: 'Asia/Ashgabat', afghanistan: 'Asia/Kabul', pakistan: 'Asia/Karachi', india: 'Asia/Kolkata',
  nepal: 'Asia/Kathmandu', bhutan: 'Asia/Thimphu', bangladesh: 'Asia/Dhaka', 'sri lanka': 'Asia/Colombo', maldives: 'Indian/Maldives',
  myanmar: 'Asia/Yangon', thailand: 'Asia/Bangkok', laos: 'Asia/Vientiane', cambodia: 'Asia/Phnom_Penh', vietnam: 'Asia/Ho_Chi_Minh',
  malaysia: 'Asia/Kuala_Lumpur', singapore: 'Asia/Singapore', philippines: 'Asia/Manila', 'timor-leste': 'Asia/Dili', china: 'Asia/Shanghai',
  japan: 'Asia/Tokyo', 'south korea': 'Asia/Seoul', iraq: 'Asia/Baghdad', jordan: 'Asia/Amman', lebanon: 'Asia/Beirut',
  yemen: 'Asia/Aden', 'saudi arabia': 'Asia/Riyadh', 'united arab emirates': 'Asia/Dubai', qatar: 'Asia/Qatar', kuwait: 'Asia/Kuwait',
  oman: 'Asia/Muscat', palestine: 'Asia/Hebron', israel: 'Asia/Jerusalem', fiji: 'Pacific/Fiji', samoa: 'Pacific/Apia', tonga: 'Pacific/Tongatapu',
  vanuatu: 'Pacific/Efate', 'solomon islands': 'Pacific/Guadalcanal', 'papua new guinea': 'Pacific/Port_Moresby', 'new zealand': 'Pacific/Auckland',
  colombia: 'America/Bogota', peru: 'America/Lima', ecuador: 'America/Guayaquil', bolivia: 'America/La_Paz', argentina: 'America/Argentina/Buenos_Aires',
  uruguay: 'America/Montevideo', paraguay: 'America/Asuncion', guyana: 'America/Guyana', suriname: 'America/Paramaribo', panama: 'America/Panama',
  'costa rica': 'America/Costa_Rica', nicaragua: 'America/Managua', honduras: 'America/Tegucigalpa', guatemala: 'America/Guatemala',
  'el salvador': 'America/El_Salvador', belize: 'America/Belize', haiti: 'America/Port-au-Prince', 'dominican republic': 'America/Santo_Domingo',
  jamaica: 'America/Jamaica', 'saint lucia': 'America/St_Lucia', grenada: 'America/Grenada', dominica: 'America/Dominica',
}; // prettier-ignore

/** Minutes a zone is ahead of UTC at a moment (handles daylight saving). */
function zoneOffset(tz: string, at: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
      .formatToParts(at)
      .map((x) => [x.type, Number(x.value)]),
  );
  return (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(at / 60000) * 60000) / 60000;
}

/** Wall-clock time in a zone → UTC milliseconds. */
export function zonedToUtc(y: number, m: number, d: number, hh: number, mm: number, tz: string): number {
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const first = wall - zoneOffset(tz, wall) * 60000;
  return wall - zoneOffset(tz, first) * 60000; // second pass settles daylight-saving changes
}

/**
 * Convert a local wall-clock date/time in a known country to a UTC ISO string. A date without a time is the
 * end of that day. When the country's time zone is not known the time is kept as UTC and the note says so.
 */
export function localToUtc(
  dateYmd: string,
  time: string | null | undefined,
  country: string | null,
): { iso: string; tz: string | null; note: string | null } | null {
  const m = dateYmd.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const t = (time ?? '').match(/^(\d{1,2}):(\d{2})/);
  const hh = t ? Number(t[1]) : 23;
  const mm = t ? Number(t[2]) : 59;
  const tz = country ? (COUNTRY_TZ[canonicalCountry(country)] ?? null) : null;
  const utc = zonedToUtc(Number(m[1]), Number(m[2]), Number(m[3]), hh, mm, tz ?? 'UTC');
  if (!Number.isFinite(utc)) return null;
  const notes = [
    t ? null : 'No closing time published; shown as end of day.',
    country && !tz
      ? 'The time zone is not stated, so check the exact closing time on the official notice.'
      : null,
  ].filter(Boolean);
  return {
    iso: new Date(utc).toISOString(),
    tz: tz ?? (country ? null : 'UTC'),
    note: notes.length ? notes.join(' ') : null,
  };
}

/** Parse common published date formats to ISO (UTC). Returns null when unparseable. */
export function parseDate(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    const ms = v > 1e12 ? v : v * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d.toISOString();
  }
  const s = String(v).trim();
  let m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); // MM/DD/YYYY (grants.gov)
  if (m)
    return new Date(
      zonedToUtc(Number(m[3]), Number(m[1]), Number(m[2]), 23, 59, 'America/New_York'),
    ).toISOString();
  m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/); // 04-Nov-2026 (World Bank)
  if (m) {
    const mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(
      m[2].toLowerCase(),
    );
    if (mon >= 0) return new Date(Date.UTC(Number(m[3]), mon, Number(m[1]))).toISOString();
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getUTCFullYear();
  if (y < 2000 || y > 2100) return null;
  return d.toISOString();
}

const hashShort = async (s: string) => (await sha256Hex(s)).slice(0, 32);

/**
 * Canonical identity. Preference: (organisation + reference number) → official/application URL →
 * signature of organisation, title, location and deadline date. Titles alone never define identity.
 */
export async function canonicalKey(i: NormalizedItem): Promise<string> {
  if (i.reference_no && i.organization)
    return `ref:${await hashShort(`${norm(i.organization)}|${norm(i.reference_no)}`)}`;
  const url = normalizeUrl(i.official_url) ?? normalizeUrl(i.application_url) ?? normalizeUrl(i.source_url);
  if (url) return `url:${await hashShort(url)}`;
  return `sig:${await hashShort([norm(i.organization), norm(i.title), norm(i.location ?? i.country ?? ''), (i.deadline_at ?? '').slice(0, 10)].join('|'))}`;
}

export async function contentHash(i: NormalizedItem): Promise<string> {
  return hashShort(
    JSON.stringify([
      i.title,
      i.organization,
      i.deadline_at,
      i.application_url,
      i.official_url,
      i.status_hint,
      i.description,
      i.reference_no,
      // A role that moves from worldwide to US-only, or a changed entry rule, is a material change.
      i.country,
      i.countries,
      i.location,
      i.remote,
      i.requirements,
      i.meta?.opp_status ?? null,
      // The published amount decides whether a contract suits a company. Added only when there is one.
      ...[i.meta?.value, i.meta?.salary].filter(Boolean),
    ]),
  );
}

/** Basic validation: drop records that cannot be shown honestly. */
export function validItem(i: NormalizedItem): string | null {
  if (!i.external_id) return 'missing external id';
  if (!i.title || i.title.length < 3) return 'missing title';
  if (!i.organization) return 'missing organisation';
  if (!i.source_url || !/^https?:\/\//.test(i.source_url)) return 'missing source url';
  return null;
}

export const VERIFICATION_RANK: Record<string, number> = {
  verified_official: 5,
  admin_verified: 4,
  verified_ats: 3,
  aggregator_only: 2,
  unverified: 1,
};
