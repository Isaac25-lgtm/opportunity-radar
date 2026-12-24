import type { OpportunityCategory } from '../../../../shared/constants';
import { displayName, findPlaces, isKnownCountry } from '../../../../shared/countries';
import { htmlToText, clean } from '../../../lib/sanitize';
import { FetchError, safeFetch } from '../../../lib/url';
import { extractRequirements } from '../extract';
import { localToUtc, parseDate } from '../normalize';
import type { Connector, NormalizedItem } from '../types';

/* ============ World Bank procurement notices ============ */
const WB_TYPES = [
  'Invitation for Bids',
  'Request for Expression of Interest',
  'Invitation for Prequalification',
  'Request for Proposals',
];
const WB_GROUP: Record<string, 'goods' | 'works' | 'consultancy' | 'services'> = {
  GO: 'goods',
  CW: 'works',
  CS: 'consultancy',
  NC: 'services',
};

/** About one notice in ten leaves the country field empty but names it in the title, project or contact. */
function noticeCountry(n: any): string | null {
  const only = (text: unknown) => {
    const places = new Set(
      findPlaces(clean(text, 300))
        .filter((h) => isKnownCountry(h.place))
        .map((h) => displayName(h.place)),
    );
    return places.size === 1 ? [...places][0] : null;
  };
  return (
    clean(n.project_ctry_name, 80) ||
    only(n.bid_description) ||
    only(n.project_name) ||
    clean(n.contact_ctry_name, 80) ||
    null
  );
}

export function mapWorldBankNotice(n: any): NormalizedItem | null {
  const type = String(n.notice_type ?? '');
  if (!WB_TYPES.includes(type)) return null;
  if (n.notice_status && String(n.notice_status).toLowerCase() !== 'published') return null;
  const method = String(n.procurement_method_code ?? '').toUpperCase();
  const methodName = String(n.procurement_method_name ?? '');
  let category: OpportunityCategory = 'tender';
  const individual = method === 'INDV' || /individual/i.test(methodName);
  if (individual) category = 'consultancy';
  else if (type === 'Request for Expression of Interest') category = 'eoi';
  else if (method === 'RFQ') category = 'rfq';
  else if (type === 'Request for Proposals' || method === 'RFP') category = 'rfp';
  const country = noticeCountry(n);
  const description = htmlToText(n.notice_text ?? '');
  const extracted = extractRequirements(description, { category });
  const group = WB_GROUP[String(n.procurement_group ?? '')];
  const deadline = n.submission_deadline_date
    ? localToUtc(String(n.submission_deadline_date).slice(0, 10), n.submission_deadline_time, country)
    : null;
  const url = `https://projects.worldbank.org/en/projects-operations/procurement-detail/${encodeURIComponent(n.id)}`;
  const org =
    clean(n.contact_organization, 200) ||
    (country ? `${country} — ${clean(n.project_name, 150)}` : clean(n.project_name, 200));
  return {
    external_id: String(n.id),
    category,
    title: clean(n.bid_description, 300) || clean(n.project_name, 300),
    organization: org || 'World Bank-financed project',
    description,
    country,
    countries: country ? [country] : [],
    location: country,
    remote: 'onsite',
    source_url: url,
    application_url: url,
    official_url: url,
    reference_no: clean(n.bid_reference_no, 120) || null,
    published_at: parseDate(n.noticedate) ?? parseDate(n.submission_date),
    deadline_at: deadline?.iso ?? null,
    deadline_tz: deadline?.tz ?? null,
    deadline_note: deadline ? (deadline.note ?? 'Local time at the procuring entity, as published.') : null,
    status_hint: /cancel/i.test(type) ? 'cancelled' : 'open',
    verification: 'verified_official',
    meta: {
      notice_type: type,
      procurement_method: methodName,
      procurement_group: group ?? null,
      project_id: n.project_id ?? null,
      project_name: clean(n.project_name, 300),
      buyer: org,
      language: n.notice_lang_name ?? null,
      buyer_website:
        typeof n.contact_web_url === 'string' && /^https?:\/\//.test(n.contact_web_url)
          ? n.contact_web_url
          : null,
      submission_method: 'See official notice',
    },
    requirements: {
      ...extracted,
      applicant_type: individual ? 'individual' : 'business',
      procurement_categories: group ? [group] : [],
      places: country ? [country] : [],
    },
    requirements_source: 'heuristic',
  };
}

export const worldBankConnector: Connector = {
  type: 'worldbank',
  async fetch(_source, config, ctx) {
    // `worldwide: true` asks for every notice still open, from every country, page by page;
    // otherwise one request for the latest notices of each listed country.
    const worldwide = config.worldwide === true;
    const countries: (string | null)[] = worldwide
      ? [null]
      : Array.isArray(config.countries) && config.countries.length
        ? config.countries.slice(0, 10)
        : ['Uganda'];
    const rows = worldwide ? 100 : Math.min(100, Math.max(5, Number(config.rows) || 50));
    // A day back, because a closing day ends later in the west than it does in UTC.
    const openFrom = new Date(ctx.now.getTime() - 86400_000).toISOString().slice(0, 10);
    const items: NormalizedItem[] = [];
    const seen = new Set<string>();
    let skipped = 0;
    let complete = false;
    for (const country of countries) {
      for (let page = 0; page < (worldwide ? 8 : 1); page++) {
        const qs = new URLSearchParams({
          format: 'json',
          rows: String(rows),
          notice_type_exact: WB_TYPES.join('^'),
          srt: 'submission_date',
          order: 'desc',
        });
        if (worldwide) qs.set('deadline_strdate', openFrom);
        if (country) qs.set('project_ctry_name_exact', country);
        if (page) qs.set('os', String(page * rows));
        const res = await safeFetch(`https://search.worldbank.org/api/v2/procnotices?${qs}`, {
          fetcher: ctx.fetcher,
          timeoutMs: 25000,
        });
        let j: any;
        try {
          j = JSON.parse(res.text);
        } catch {
          throw new FetchError('World Bank API returned invalid JSON', res.status, true);
        }
        if (!Array.isArray(j?.procnotices))
          throw new FetchError('World Bank API: unexpected response shape', res.status, false);
        for (const n of j.procnotices) {
          const item = mapWorldBankNotice(n);
          if (item && seen.has(item.external_id)) continue;
          if (item) {
            seen.add(item.external_id);
            items.push(item);
          } else skipped++;
        }
        // Only a list read to its end can show that a notice was withdrawn.
        complete = worldwide && Number(j.total) > 0 && (page + 1) * rows >= Number(j.total);
        if (complete || j.procnotices.length < rows) break;
      }
    }
    return { items, complete, skipped };
  },
};

/* ============ Grants.gov ============ */
const YEAR_MS = 365 * 86400_000;

/** "U.S. Mission to Morocco" funds work in Morocco; the other agencies are treated as United States. */
function grantCountry(agency: string): string {
  const post = /^U\.?S\.? (?:Mission|Embassy) (?:to|in) (.+)$/i.exec(agency)?.[1];
  const place = post && findPlaces(post)[0]?.place;
  return place && isKnownCountry(place) ? displayName(place) : 'United States';
}

export function mapGrantsGov(h: any, now = new Date()): NormalizedItem | null {
  if (!h?.id || !h?.title) return null;
  const opened = parseDate(h.openDate);
  // Grants.gov keeps some notices "posted" for ten years and more. With no closing date and nothing new
  // in over a year, there is no sign that one still takes applications, so it is not offered as open.
  const abandoned = !h.closeDate && !!opened && now.getTime() - Date.parse(opened) > YEAR_MS;
  const url = `https://www.grants.gov/search-results-detail/${encodeURIComponent(h.id)}`;
  const status = String(h.oppStatus ?? '').toLowerCase();
  return {
    external_id: String(h.id),
    category: 'research_grant',
    title: clean(h.title, 300),
    organization: clean(h.agency, 200) || clean(h.agencyCode, 100) || 'U.S. federal agency',
    description: `Federal funding opportunity ${clean(h.number, 60)} published on Grants.gov by ${clean(h.agency, 200)}. Applicant eligibility, award amounts and full requirements are listed on the official opportunity page.`,
    country: grantCountry(clean(h.agency, 200)),
    countries: [],
    location: 'Grants.gov (U.S. federal funding)',
    remote: 'unknown',
    source_url: url,
    application_url: url,
    official_url: url,
    reference_no: clean(h.number, 120) || null,
    published_at: opened,
    deadline_at: parseDate(h.closeDate),
    deadline_tz: h.closeDate ? 'America/New_York' : null,
    deadline_note: h.closeDate
      ? 'Grants.gov closing date; check the notice for the exact time.'
      : abandoned
        ? 'Published over a year ago with no closing date, so we no longer list it as open.'
        : 'No closing date published.',
    status_hint: status === 'closed' || status === 'archived' || abandoned ? 'closed' : 'open',
    verification: 'verified_official',
    meta: {
      agency_code: h.agencyCode ?? null,
      doc_type: h.docType ?? null,
      cfda: h.cfdaList ?? [],
      opp_status: status,
    },
    requirements: {
      applicant_type: 'either',
      notes: [
        'Applicant eligibility is defined in the official notice and is often limited to specific organisation types.',
      ],
    },
    requirements_source: 'none',
  };
}

export const grantsGovConnector: Connector = {
  type: 'grantsgov',
  async fetch(_source, config, ctx) {
    const keywords: string[] =
      Array.isArray(config.keywords) && config.keywords.length ? config.keywords : ['Uganda'];
    const rows = Math.min(50, Math.max(5, Number(config.rows) || 25));
    const items: NormalizedItem[] = [];
    const seen = new Set<string>();
    const stillListed: string[] = [];
    let skipped = 0;
    let complete = true;
    for (const keyword of keywords.slice(0, 5)) {
      const res = await safeFetch('https://api.grants.gov/v1/api/search2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // All matches, to learn what is still listed; only the best `rows` are added.
        body: JSON.stringify({ rows: 500, keyword, oppStatuses: 'forecasted|posted' }),
        fetcher: ctx.fetcher,
      });
      let j: any;
      try {
        j = JSON.parse(res.text);
      } catch {
        throw new FetchError('Grants.gov returned invalid JSON', res.status, true);
      }
      if (j?.errorcode !== 0 || !Array.isArray(j?.data?.oppHits))
        throw new FetchError(
          `Grants.gov error: ${String(j?.msg ?? 'unexpected response').slice(0, 100)}`,
          res.status,
          true,
        );
      if (!(Number(j.data.hitCount) <= j.data.oppHits.length)) complete = false;
      for (const [i, h] of j.data.oppHits.entries()) {
        if (seen.has(String(h.id))) continue;
        const item = mapGrantsGov(h);
        if (i >= rows) {
          if (item && item.status_hint !== 'closed') stillListed.push(item.external_id);
          continue;
        }
        seen.add(String(h.id));
        if (item) items.push(item);
        else skipped++;
      }
    }
    return { items, complete, skipped, still_listed: stillListed };
  },
};
