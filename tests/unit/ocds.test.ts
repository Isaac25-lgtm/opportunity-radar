import { describe, expect, it } from 'vitest';
import { mapOcds, ocdsConnector } from '../../worker/domain/ingestion/connectors/ocds';

const release = (id: string, over: any = {}) => ({
  ocid: `ocds-9t57fa-${id}`,
  id: `ocds-9t57fa-${id}-2026`,
  date: '2026-12-24T00:00:00Z',
  tender: {
    title: `REF/${id}`,
    description: 'SUPPLY AND DELIVERY OF LEARNING MATERIALS',
    mainProcurementCategory: 'goods',
    procurementMethodDetails: 'Request for Bid(Open-Tender)',
    tenderPeriod: { endDate: '2027-01-29T16:30:00Z' },
    ...over,
  },
  buyer: { name: 'Western Cape College' },
});
const source: any = { owner: 'National Treasury', website: 'https://www.etenders.gov.za' };
const config = { country: 'South Africa', title_from: 'description', local_time: true, days: 7, pages: 2 };

describe('open contracting tenders', () => {
  it('uses the description as title, the buyer, and the local closing time', () => {
    const i = mapOcds(release('1'), config, source)!;
    expect(i.title).toBe('Supply and delivery of learning materials');
    expect(i.reference_no).toBe('REF/1');
    expect(i.organization).toBe('Western Cape College');
    expect(i.deadline_at).toBe('2027-01-29T14:30:00.000Z'); // 16:30 in South Africa
    expect(i.requirements).toMatchObject({ applicant_type: 'business', procurement_categories: ['goods'] });
  });
  it('reads the kind of request and says when a procurement ended', () => {
    const rfq = mapOcds(release('2', { procurementMethodDetails: 'Request for Quotation' }), config, source)!;
    expect(rfq.category).toBe('rfq');
    const status = (s: string) => mapOcds(release('3', { status: s }), config, source)?.status_hint;
    expect(['active', 'complete', 'unsuccessful', 'withdrawn', 'cancelled', 'planned'].map(status)).toEqual([
      'open',
      'closed',
      'closed',
      'cancelled',
      'cancelled',
      undefined,
    ]);
    // A withdrawal may carry no text.
    const bare = mapOcds(
      { ocid: 'x-1', date: '2026-12-24', tender: { status: 'withdrawn' } },
      config,
      source,
    );
    expect(bare).toMatchObject({ external_id: 'x-1', status_hint: 'cancelled' });
  });
  it('steps around a record that breaks the portal instead of losing the page', async () => {
    // Record 7 of 60 makes any page containing it fail.
    const fetcher = (async (url: string) => {
      const q = new URL(url).searchParams;
      const [p, n] = [Number(q.get('p')), Number(q.get('n'))];
      const ids = Array.from({ length: 60 }, (_, i) => i + 1).slice((p - 1) * n, p * n);
      if (ids.includes(7)) return new Response('', { status: 500 });
      return Response.json({ releases: ids.map((i) => release(String(i))) });
    }) as unknown as typeof fetch;
    const r = await ocdsConnector.fetch(
      source,
      { ...config, url: 'https://ocds.example.org/r?p={page}&n={size}' },
      { env: {} as any, fetcher, now: new Date('2026-12-24') },
    );
    expect(r.items).toHaveLength(58); // only 7 and its neighbour in the smallest piece are lost
    expect(r.skipped).toBe(2);
  });

  it('goes by the latest release of a tender, in whatever order they arrive', async () => {
    const read = async (order: number[]) => {
      const versions = [
        { ...release('9'), date: '2026-12-20T00:00:00Z' },
        { ...release('9', { status: 'withdrawn' }), date: '2026-12-22T00:00:00Z' },
      ];
      const r = await ocdsConnector.fetch(
        source,
        { ...config, url: 'https://ocds.example.org/feed', pages: 1 },
        {
          env: {} as any,
          fetcher: (async () =>
            Response.json({ releases: order.map((i) => versions[i]) })) as unknown as typeof fetch,
          now: new Date('2026-12-24'),
        },
      );
      return r.items.map((i) => i.status_hint);
    };
    expect(await read([1, 0])).toEqual(['cancelled']);
    expect(await read([0, 1])).toEqual(['cancelled']);
  });

  it('says how far back a newest-first feed was read, and nothing when the order is unknown', async () => {
    const read = async (dates: string[]) =>
      (
        await ocdsConnector.fetch(
          source,
          { ...config, url: 'https://ocds.example.org/feed', pages: 1 },
          {
            env: {} as any,
            fetcher: (async () =>
              Response.json({
                releases: dates.map((date, i) => ({ ...release(String(i)), date })),
              })) as unknown as typeof fetch,
            now: new Date('2026-12-24'),
          },
        )
      ).read_back_to;
    expect(await read(['2026-12-23T10:00:00Z', '2026-12-03T12:00:00Z'])).toBe('2026-12-03T12:00:00.000Z');
    expect(await read(['2026-12-03T12:00:00Z', '2026-12-23T10:00:00Z'])).toBeUndefined();
  });

  it('does not call a feed fully read when the source failed on some of it', async () => {
    const read = async (broken: boolean) =>
      ocdsConnector.fetch(
        source,
        { ...config, url: 'https://ocds.example.org/feed?from={from}&page={page}&size={size}', pages: 1 },
        {
          env: {} as any,
          fetcher: (async (url: string) => {
            const q = new URL(String(url)).searchParams;
            const [page, size] = [Number(q.get('page')), Number(q.get('size'))];
            // The second record breaks every page it is on.
            if (broken && (page - 1) * size < 2) return new Response('no', { status: 500 });
            return Response.json({ releases: page * size <= 10 ? [release(`${page}-${size}`)] : [] });
          }) as unknown as typeof fetch,
          now: new Date('2026-12-24'),
        },
      );
    expect(await read(false)).toMatchObject({ unread: 0, read_back_to: expect.any(String) });
    const partly = await read(true);
    expect(partly.unread).toBe(2);
    expect(partly.read_back_to).toBeUndefined();
  });
});
