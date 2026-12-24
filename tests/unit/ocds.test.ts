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
  it('reads the kind of request and leaves out finished procurements', () => {
    const rfq = mapOcds(release('2', { procurementMethodDetails: 'Request for Quotation' }), config, source)!;
    expect(rfq.category).toBe('rfq');
    expect(mapOcds(release('3', { status: 'complete' }), config, source)).toBeNull();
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
});
