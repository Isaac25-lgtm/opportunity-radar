/** The 15 fictional people against the fixture opportunities, using the matcher only (no database needed). */
import { describe, expect, it } from 'vitest';
import { CATEGORIES_BY_PROFILE } from '../../shared/constants';
import { requirementsSchema } from '../../shared/schemas';
import { matchProfile, rankMatches } from '../../worker/domain/matching';
import { rememberRates } from '../../worker/lib/rates';
import { FIXTURE_OPPORTUNITIES, PERSONAS } from '../fixtures/personas';

// A round rate: some fixture tenders state their minimum turnover in shillings.
rememberRates({ USD: 1, UGX: 3700 });

describe.each(PERSONAS.map((p) => [p.name, p] as const))('%s', (_n, p) => {
  const ranked = rankMatches(
    FIXTURE_OPPORTUNITIES.filter((f) =>
      (CATEGORIES_BY_PROFILE[p.profileType] as string[]).includes((f.input as any).category),
    ).map((f) => ({
      key: f.key,
      match: matchProfile(
        { id: p.key, type: p.profileType, data: p.profile },
        {
          countries: [],
          country: null,
          location: null,
          remote: 'unknown',
          deadline_at: null,
          meta: {},
          ...(f.input as any),
          id: f.key,
          status: 'open',
          requirements_source: 'admin',
          requirements: requirementsSchema.parse((f.input as any).requirements ?? {}),
        },
      ),
    })),
  );
  const list = ranked
    .map((r) => `${r.key} ${r.match.score} ${r.match.eligibility} ${r.match.conflicts}`)
    .join('\n');

  if (p.expectTop)
    it('ranks the right opportunity first', () => expect(ranked[0].key, list).toBe(p.expectTop));
  it('gives the known right answer on eligibility', () => {
    for (const [key, want] of Object.entries(p.expectEligibility ?? {}))
      expect(ranked.find((r) => r.key === key)?.match.eligibility, `${key}\n${list}`).toBe(want);
  });
});
