import type { OpportunityCategory } from '../../../../shared/constants';
import { htmlToText, clean } from '../../../lib/sanitize';
import { FetchError, isPublicHttpUrl, safeFetch } from '../../../lib/url';
import { extractRequirements } from '../extract';
import { COUNTRY_TZ, localToUtc, parseDate } from '../normalize';
import { canonicalCountry } from '../../matching/common';
import type { Connector, ConnectorContext, NormalizedItem, SourceRow } from '../types';

/**
 * Government tenders published in the Open Contracting Data Standard (OCDS), used by many national portals.
 * Config:
 *   url            releases endpoint; {from} and {to} are replaced with dates (YYYY-MM-DD), {page} and {size}
 *                  with page numbers. Without {page}, the publisher's own "next" links are followed.
 *   country        where the buyer is
 *   days, pages    how far back to look, and how many pages to follow
 *   title_from     "description" when the title field only holds a reference number
 *   local_time     true when times are local although written as UTC ("Z")
 *   notice_url     public page of a notice; {id} is the release id
 *   portal_url     public portal page, when notices have no page of their own
 */
const CATEGORY: Record<string, 'goods' | 'works' | 'services' | 'consultancy'> = {
  goods: 'goods',
  works: 'works',
  services: 'services',
  consultingservices: 'consultancy',
};

/** "REQUEST FOR PROPOSAL FOR ..." → readable sentence case; mixed-case titles are left alone. */
function readable(t: string): string {
  if (t.length < 12 || t !== t.toUpperCase()) return t;
  return t
    .toLowerCase()
    .replace(/(^|[.:]\s+)([a-z])/g, (_, a, b) => a + b.toUpperCase())
    .replace(/\b(sa|ict|it|cctv|hvac|gis|ups|rfp|rfq|erp|hiv|tb|kzn)\b/g, (x) => x.toUpperCase());
}

export function mapOcds(r: any, config: Record<string, any>, source: SourceRow): NormalizedItem | null {
  // A later release may hold only what is new, such as the award, and not repeat the tender.
  const tags = (Array.isArray(r?.tag) ? r.tag : [r?.tag]).map((x: unknown) => String(x ?? '').toLowerCase());
  const awarded =
    !r?.tender &&
    (tags.some((x: string) => /^(award|contract|implementation)/.test(x)) ||
      [r?.awards, r?.contracts].some((x) => Array.isArray(x) && x.length > 0));
  const cancelled = tags.includes('tendercancellation');
  const t = r?.tender ?? (awarded || cancelled ? {} : null);
  if (!r?.ocid || !t) return null;
  const state = String(t.status ?? '').toLowerCase();
  if (['planned', 'planning'].includes(state)) return null;
  // An ended tender is passed on as such, so that a listing we already show is taken down.
  const ended =
    cancelled || ['cancelled', 'withdrawn'].includes(state)
      ? 'cancelled'
      : awarded || ['complete', 'unsuccessful'].includes(state)
        ? 'closed'
        : null;
  const country = String(config.country ?? '') || null;
  const reference = clean(t.title, 120);
  const text = htmlToText(String(t.description ?? ''));
  const byDescription = config.title_from === 'description' && text.length > 5;
  const title = readable(clean(byDescription ? text : t.title, 300));
  if (!title && !ended) return null;
  const buyer = clean(r.buyer?.name ?? t.procuringEntity?.name, 200) || source.owner;
  const method = `${t.procurementMethodDetails ?? ''} ${title}`;
  const category: OpportunityCategory = /quotation|\brfq\b/i.test(method)
    ? 'rfq'
    : /request for proposal|\brfp\b/i.test(method)
      ? 'rfp'
      : /expression of interest|\beoi\b/i.test(method)
        ? 'eoi'
        : 'tender';
  const kind =
    CATEGORY[String(t.additionalProcurementCategories?.[0] ?? '').toLowerCase()] ??
    CATEGORY[String(t.mainProcurementCategory ?? '').toLowerCase()];

  const end = String(t.tenderPeriod?.endDate ?? '');
  const local = config.local_time ? localToUtc(end.slice(0, 10), end.slice(11, 16), country) : null;
  const deadline = local?.iso ?? parseDate(end || null);
  const doc = (Array.isArray(t.documents) ? t.documents : []).find((d: any) =>
    isPublicHttpUrl(String(d?.url ?? '')),
  );
  const page = config.notice_url
    ? String(config.notice_url).replace('{id}', encodeURIComponent(String(r.id)))
    : null;
  const portal = String(config.portal_url ?? source.website);
  const amount = Number(t.value?.amount) || 0;
  const lots = (Array.isArray(t.lots) ? t.lots : [])
    .map((l: any) => htmlToText(String(l?.description ?? '')))
    .filter(Boolean)
    .slice(0, 5);
  const description = [
    byDescription ? readable(text) : text,
    ...lots,
    htmlToText(String(r.description ?? '')),
  ]
    .filter((x, i, all) => x && x !== 'N/A' && all.indexOf(x) === i)
    .join('\n\n')
    .slice(0, 12000);
  return {
    external_id: String(r.ocid),
    category,
    // A withdrawal may carry no text at all.
    title: title || `Tender ${r.ocid}`,
    organization: buyer,
    description,
    country,
    countries: country ? [country] : [],
    location: country,
    remote: 'onsite',
    source_url: page ?? doc?.url ?? portal,
    application_url: page ?? doc?.url ?? portal,
    official_url: page ?? portal,
    reference_no: reference || String(r.ocid),
    version: parseDate(r.date),
    published_at: parseDate(r.date),
    deadline_at: deadline,
    deadline_tz: local?.tz ?? (country ? (COUNTRY_TZ[canonicalCountry(country)] ?? null) : null),
    deadline_note: deadline ? (local?.note ?? 'Local time of the buyer, as published.') : null,
    status_hint: ended ?? 'open',
    verification: 'verified_official',
    meta: {
      buyer,
      notice_type: clean(t.procurementMethodDetails, 120) || null,
      procurement_group: kind ?? null,
      value: amount ? `${clean(t.value?.currency, 5)} ${amount.toLocaleString('en-US')}` : null,
      document_url: doc?.url ?? null,
      attribution: typeof config.attribution === 'string' ? config.attribution : undefined,
    },
    requirements: {
      ...extractRequirements(description, { category, title }),
      applicant_type: 'business',
      procurement_categories: kind ? [kind] : [],
      places: country ? [country] : [],
    },
    requirements_source: 'heuristic',
  };
}

type Page = { releases: any[]; next: string };

async function getPage(url: string, ctx: ConnectorContext): Promise<Page> {
  const res = await safeFetch(url, { fetcher: ctx.fetcher, timeoutMs: 40000, maxBytes: 12_000_000 });
  let j: any;
  try {
    j = JSON.parse(res.text);
  } catch {
    throw new FetchError('OCDS source returned invalid JSON', res.status, true);
  }
  if (!Array.isArray(j?.releases))
    throw new FetchError('OCDS source: unexpected response shape', res.status, false);
  return { releases: j.releases, next: String(j.links?.next ?? '') };
}

/**
 * Some portals fail a whole page because of one bad record. Ask again in smaller pieces and leave out only the
 * piece that still fails.
 */
async function getNumberedPage(
  template: string,
  page: number,
  size: number,
  ctx: ConnectorContext,
  lost: { n: number },
): Promise<any[]> {
  try {
    return (await getPage(template.replace('{page}', String(page)).replace('{size}', String(size)), ctx))
      .releases;
  } catch (e) {
    if (!(e instanceof FetchError) || (e.status ?? 0) < 500) throw e;
    if (size <= 2) {
      lost.n += size;
      return [];
    }
    const part = size > 10 ? 10 : 2;
    const n = size / part;
    const out: any[] = [];
    for (let i = 0; i < n; i++)
      out.push(...(await getNumberedPage(template, (page - 1) * n + i + 1, part, ctx, lost)));
    return out;
  }
}

export const ocdsConnector: Connector = {
  type: 'ocds',
  async fetch(source, config, ctx) {
    const day = (d: number) => new Date(ctx.now.getTime() - d * 86400_000).toISOString().slice(0, 10);
    const days = Math.min(60, Math.max(1, Number(config.days) || 7));
    const template = String(config.url ?? '')
      .replaceAll('{from}', day(days))
      .replaceAll('{to}', day(0));
    if (!isPublicHttpUrl(template.replace('{page}', '1').replace('{size}', '50')))
      throw new FetchError('OCDS source needs a public https config.url', undefined, false);
    const pages = Math.min(10, Math.max(1, Number(config.pages) || 3));
    const lost = { n: 0 };
    const releases: any[] = [];
    let readBackTo: string | undefined;
    if (template.includes('{page}')) {
      const size = 50;
      for (let p = 1; p <= pages; p++) {
        const before = lost.n;
        const got = await getNumberedPage(template, p, size, ctx, lost);
        releases.push(...got);
        if (got.length + (lost.n - before) < size) {
          if (template !== config.url) readBackTo = `${day(days)}T23:59:59.999Z`;
          break;
        }
      }
      if (!releases.length && lost.n) throw new FetchError('Source error on every page', 500, true);
    } else {
      const host = new URL(template).host;
      let url = template;
      for (let i = 0; i < pages && url; i++) {
        const page = await getPage(url, ctx);
        releases.push(...page.releases);
        // Only ever follow the publisher's own pagination.
        url =
          page.releases.length && isPublicHttpUrl(page.next) && new URL(page.next).host === host
            ? page.next
            : '';
      }
    }
    // Newest first: the last date tells how far back we read.
    const [newest, oldest] = [releases[0], releases.at(-1)].map((r) => Date.parse(String(r?.date ?? '')));
    if (!readBackTo && newest > oldest) readBackTo = new Date(oldest).toISOString();
    // Part of the feed could not be read: whatever changed there is unknown, so nothing counts as unchanged.
    if (lost.n) readBackTo = undefined;
    // Only the latest release of each procurement counts, whatever it says and whatever order they come in.
    const latest = new Map<string, any>();
    const at = (r: any) => Date.parse(String(r?.date ?? '')) || 0;
    for (const r of releases) {
      const id = String(r?.ocid ?? '');
      const held = latest.get(id);
      if (!held || at(r) > at(held)) latest.set(id, r);
    }
    const items = new Map<string, NormalizedItem>();
    let skipped = lost.n + releases.length - latest.size;
    for (const r of latest.values()) {
      const item = mapOcds(r, config, source);
      if (item) items.set(item.external_id, item);
      else skipped++;
    }
    return { items: [...items.values()], complete: false, skipped, read_back_to: readBackTo, unread: lost.n };
  },
};
