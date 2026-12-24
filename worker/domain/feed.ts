/**
 * Live matching of stored opportunities against a user's profiles. Shared by the opportunity feed,
 * the dashboard and the alert job so that every surface ranks with exactly the same rules.
 */
import type { Env } from '../env';
import { CATEGORIES_BY_PROFILE, type ProfileType } from '../../shared/constants';
import { allowsMatchCategory } from '../../shared/entitlements';
import { parseJson } from '../lib/util';
import {
  isRecommendable,
  matchProfile,
  rankMatches,
  type MatchOpportunity,
  type MatchResult,
  type ProfileRecord,
  type Weights,
} from './matching';
import { OPP_LIST_COLUMNS } from './opportunities';

export type ProfileRow = { id: string; type: ProfileType; data: string };
export type Scored<R> = { row: R; match: MatchResult };

/** Database row (opportunities table) → matcher input. */
export function toMatchOpportunity(r: any): MatchOpportunity {
  return {
    id: r.id,
    category: r.category,
    title: r.title,
    organization: r.organization,
    description: r.description ?? '',
    country: r.country,
    countries: parseJson(r.countries, []),
    location: r.location,
    remote: r.remote,
    deadline_at: r.deadline_at,
    status: r.status,
    requirements: parseJson(r.requirements, {}) as MatchOpportunity['requirements'],
    requirements_source: r.requirements_source,
    meta: parseJson(r.meta, {}),
  };
}

export function toProfileRecord(p: ProfileRow): ProfileRecord {
  return { id: p.id, type: p.type, data: parseJson(p.data, {}) };
}

const MATCH_COLUMNS = `o.id, o.category, o.title, o.organization, o.description, o.country, o.countries, o.location,
  o.remote, o.deadline_at, o.status, o.requirements, o.requirements_source, o.meta`;

/** Listings scored per request. Far above the live inventory; the feed says so when it is reached. */
export const MAX_SCAN = 5000;
const CHUNK = 200;
const PARALLEL = 4;

/**
 * Score every listing in `ids` for one profile, a chunk at a time so memory stays small however large the
 * inventory grows. Ranking happens after everything is scored, so a good match can never be pushed out by
 * a flood of newer, unrelated listings.
 */
export async function scoreIds(
  env: Env,
  profile: ProfileRow,
  ids: string[],
  weights: Record<ProfileType, Weights>,
  now = new Date(),
): Promise<Map<string, MatchResult>> {
  const record = toProfileRecord(profile);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += CHUNK) chunks.push(ids.slice(i, i + CHUNK));
  const out = new Map<string, MatchResult>();
  for (let i = 0; i < chunks.length; i += PARALLEL)
    await Promise.all(
      chunks.slice(i, i + PARALLEL).map(async (chunk) => {
        const rows = (
          await env.DB.prepare(
            `SELECT ${MATCH_COLUMNS} FROM opportunities o WHERE o.id IN (SELECT value FROM json_each(?))`,
          )
            .bind(JSON.stringify(chunk))
            .all<any>()
        ).results;
        for (const r of rows) out.set(r.id, matchProfile(record, toMatchOpportunity(r), weights, now));
      }),
    );
  return out;
}

/** Full list rows for one page of results, in the order given. */
export async function rowsById(env: Env, ids: string[]): Promise<any[]> {
  if (!ids.length) return [];
  const rows = (
    await env.DB.prepare(
      `SELECT ${OPP_LIST_COLUMNS} FROM opportunities o LEFT JOIN sources s ON s.id = o.source_id
       WHERE o.id IN (SELECT value FROM json_each(?))`,
    )
      .bind(JSON.stringify(ids))
      .all<any>()
  ).results;
  const by = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => by.get(id)).filter(Boolean);
}

/**
 * Best current matches across all of a user's profiles: open, not dismissed, something they may apply for
 * that breaks none of their own rules, relevance at or above `minScore`, de-duplicated across profiles,
 * highest relevance first.
 */
export async function topMatchesForUser(
  env: Env,
  userId: string,
  profiles: ProfileRow[],
  opts: {
    weights: Record<ProfileType, Weights>;
    planCode: string;
    allowedTypes: readonly ProfileType[];
    limit?: number;
    minScore?: number;
    now?: Date;
  },
): Promise<Scored<any>[]> {
  const now = opts.now ?? new Date();
  const best = new Map<string, { id: string; match: MatchResult }>();
  for (const p of profiles) {
    if (!opts.allowedTypes.includes(p.type)) continue;
    const cats = CATEGORIES_BY_PROFILE[p.type].filter((category) =>
      allowsMatchCategory(opts.planCode, category),
    );
    if (!cats.length) continue;
    const ids = (
      await env.DB.prepare(
        `SELECT o.id FROM opportunities o
         WHERE o.moderation = 'approved' AND o.status = 'open' AND o.category IN (${cats.map(() => '?').join(',')})
           AND (o.deadline_at IS NULL OR o.deadline_at > ?)
           AND NOT EXISTS (SELECT 1 FROM user_opportunity uo WHERE uo.user_id = ? AND uo.opportunity_id = o.id AND uo.state = 'dismissed')
         ORDER BY COALESCE(o.published_at, o.first_seen_at) DESC LIMIT ${MAX_SCAN}`,
      )
        .bind(...cats, now.toISOString(), userId)
        .all<{ id: string }>()
    ).results.map((r) => r.id);
    for (const [id, match] of await scoreIds(env, p, ids, opts.weights, now)) {
      if (!isRecommendable(match) || (match.score ?? 0) < (opts.minScore ?? 40)) continue;
      const s = { id, match };
      const prev = best.get(id);
      if (!prev || rankMatches([prev, s])[0] === s) best.set(id, s);
    }
  }
  const top = rankMatches([...best.values()]).slice(0, opts.limit ?? 6);
  const rows = await rowsById(
    env,
    top.map((t) => t.id),
  );
  return rows.map((row) => ({ row, match: best.get(row.id)!.match }));
}
