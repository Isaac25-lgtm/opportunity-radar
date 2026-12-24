import { CATEGORIES_BY_PROFILE, type ProfileType } from '../../../shared/constants';
import {
  academicProfileSchema,
  businessProfileSchema,
  careerProfileSchema,
  requirementsSchema,
} from '../../../shared/schemas';
import { matchAcademic } from './academic';
import { matchBusiness } from './business';
import { matchCareer } from './career';
import { mergeWeights, type MatchOpportunity, type MatchResult, type Weights } from './common';

export * from './common';

export type ProfileRecord = { id: string; type: ProfileType; data: unknown };

export function profileAccepts(type: ProfileType, category: string): boolean {
  return (CATEGORIES_BY_PROFILE[type] as string[]).includes(category);
}

/** Profiles and notices are validated once per object, not once per comparison. */
const parsed = new WeakMap<object, unknown>();
function once<T>(raw: unknown, parse: (v: unknown) => T): T {
  if (!raw || typeof raw !== 'object') return parse(raw ?? {});
  let v = parsed.get(raw) as T | undefined;
  if (v === undefined) {
    v = parse(raw);
    parsed.set(raw, v);
  }
  return v;
}

export function matchProfile(
  profile: ProfileRecord,
  opp: MatchOpportunity,
  weights: Record<ProfileType, Weights> = mergeWeights(undefined),
  now = new Date(),
): MatchResult {
  const o = { ...opp, requirements: once(opp.requirements, (v) => requirementsSchema.parse(v)) };
  switch (profile.type) {
    case 'career':
      return matchCareer(
        once(profile.data, (v) => careerProfileSchema.parse(v)),
        o,
        weights.career,
        now,
      );
    case 'academic':
      return matchAcademic(
        once(profile.data, (v) => academicProfileSchema.parse(v)),
        o,
        weights.academic,
        now,
      );
    case 'business':
      return matchBusiness(
        once(profile.data, (v) => businessProfileSchema.parse(v)),
        o,
        weights.business,
        now,
      );
  }
}

/** Worth recommending: the person may apply, it is open now, and it breaks none of their own rules. */
export const isRecommendable = (m: MatchResult) =>
  (m.eligibility === 'eligible' || m.eligibility === 'potential') && !m.conflicts.length;

/** A "potential" match meets every known requirement but has one to confirm: rank it with eligible ones. */
const POTENTIAL_PENALTY = 5;

/**
 * Order: opportunities the person can apply for (eligible or potential) by relevance, then those with
 * too little information to judge, then those outside the person's own rules (or not open yet), then those
 * they are not eligible for. Relevance never lifts a
 * not-eligible opportunity above one they can apply for.
 */
export function rankMatches<T extends { match: MatchResult }>(items: T[]): T[] {
  const tier = (m: MatchResult) =>
    m.eligibility === 'eligible' || m.eligibility === 'potential'
      ? m.conflicts.length
        ? 2
        : 0
      : m.eligibility === 'insufficient'
        ? 1
        : 3;
  const rank = (m: MatchResult) => (m.score ?? -1) - (m.eligibility === 'potential' ? POTENTIAL_PENALTY : 0);
  return [...items].sort((a, b) => tier(a.match) - tier(b.match) || rank(b.match) - rank(a.match));
}
