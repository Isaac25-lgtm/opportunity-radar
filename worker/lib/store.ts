import { loadRates } from './rates';
import type { Env } from '../env';
import {
  FREE_ENTITLEMENTS,
  SEGMENT_LABELS,
  allowsMatchCategory,
  allowsProfileType,
  entitlementsSchema,
  type Entitlements,
} from '../../shared/entitlements';
import { mergeWeights, type Weights } from '../domain/matching/common';
import type { ProfileType } from '../../shared/constants';
import { HttpError, paymentRequired } from './http';
import { monthKey, newId, nowIso, parseJson } from './util';

// Billing confirmations stay visible even when the user turns off in-app alerts.
export const VISIBLE_NOTIFICATION = `(kind = 'system' OR NOT EXISTS (
  SELECT 1 FROM notification_prefs np WHERE np.user_id = notifications.user_id AND np.in_app_enabled = 0
))`;

/* ---------- Audit ---------- */
export async function audit(
  env: Env,
  actorId: string | null,
  action: string,
  targetType: string | null,
  targetId: string | null,
  detail: Record<string, unknown> = {},
) {
  await env.DB.prepare(
    'INSERT INTO audit_logs (id, actor_id, action, target_type, target_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      newId('aud'),
      actorId,
      action,
      targetType,
      targetId,
      JSON.stringify(detail).slice(0, 4000),
      nowIso(),
    )
    .run();
}

/* ---------- System config ---------- */
export async function getConfig<T>(env: Env, key: string, fallback: T): Promise<T> {
  const row = await env.DB.prepare('SELECT value FROM system_config WHERE key = ?')
    .bind(key)
    .first<{ value: string }>();
  return row ? parseJson<T>(row.value, fallback) : fallback;
}

export async function setConfig(env: Env, key: string, value: unknown, actorId: string | null) {
  await env.DB.prepare(
    `INSERT INTO system_config (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  )
    .bind(key, JSON.stringify(value), actorId, nowIso())
    .run();
}

export async function getWeights(env: Env): Promise<Record<ProfileType, Weights>> {
  // Matching compares amounts in different currencies, so the rates have to be in memory by then.
  await loadRates(env);
  return mergeWeights(await getConfig(env, 'matching.weights', {}));
}

/* ---------- Plans & entitlements ---------- */
export type PlanInfo = {
  code: string;
  name: string;
  entitlements: Entitlements;
  /** The end of everything paid for on this plan, extensions included. */
  period_end: string | null;
  /** Position among the plans; a higher one includes everything below it. */
  rank?: number;
};

export async function userPlan(env: Env, userId: string): Promise<PlanInfo> {
  const row = await env.DB.prepare(
    `SELECT p.code, p.name, p.entitlements, p.sort,
       (SELECT MAX(x.current_period_end) FROM subscriptions x WHERE x.user_id = ?1 AND x.plan_id = s.plan_id AND x.status = 'active') AS paid_until
     FROM subscriptions s JOIN plans p ON p.id = s.plan_id
     WHERE s.user_id = ?1 AND s.status = 'active' AND s.current_period_start <= ?2 AND s.current_period_end > ?2
     ORDER BY p.sort DESC, s.current_period_end DESC LIMIT 1`,
  )
    .bind(userId, nowIso())
    .first<any>();
  if (row) {
    const parsed = entitlementsSchema.safeParse(parseJson(row.entitlements, {}));
    return {
      code: row.code,
      name: row.name,
      entitlements: parsed.success ? parsed.data : FREE_ENTITLEMENTS,
      period_end: row.paid_until,
      rank: row.sort,
    };
  }
  const free = await env.DB.prepare("SELECT name, entitlements FROM plans WHERE code = 'free'").first<any>();
  const parsed = entitlementsSchema.safeParse(parseJson(free?.entitlements, {}));
  return {
    code: 'free',
    name: free?.name ?? 'Free',
    entitlements: parsed.success ? parsed.data : FREE_ENTITLEMENTS,
    period_end: null,
  };
}

export async function usage(env: Env, userId: string, metric: string): Promise<number> {
  const r = await env.DB.prepare(
    'SELECT count FROM usage_counters WHERE user_id = ? AND metric = ? AND period = ?',
  )
    .bind(userId, metric, monthKey())
    .first<{ count: number }>();
  return r?.count ?? 0;
}

export async function incrementUsage(
  env: Env,
  userId: string,
  metric: string,
  limit: number,
  period = monthKey(),
) {
  const r = await env.DB.prepare(
    `INSERT INTO usage_counters (user_id, metric, period, count) SELECT ?1, ?2, ?3, 1 WHERE ?4 != 0
     ON CONFLICT(user_id, metric, period) DO UPDATE SET count = count + 1
       WHERE ?4 < 0 OR count < ?4 RETURNING count`,
  )
    .bind(userId, metric, period, limit)
    .first<{ count: number }>();
  return r?.count ?? null;
}

/** Throws 402 with a clear message when an entitlement is not included in the user's plan. */
export function requireFeature(plan: PlanInfo, feature: keyof Entitlements, label: string) {
  const v = plan.entitlements[feature];
  if (v === false)
    throw paymentRequired(`${label} is not included in the ${plan.name} plan.`, { feature, plan: plan.code });
}

/** The cheapest active plan that covers a profile type, for upgrade prompts. */
export async function planForProfileType(env: Env, type: ProfileType, category?: string) {
  const rows = (
    await env.DB.prepare(
      'SELECT code, name, price_minor, currency, entitlements FROM plans WHERE active = 1 ORDER BY sort',
    ).all<any>()
  ).results;
  const hit = rows.find((r) => {
    const e = entitlementsSchema.safeParse(parseJson(r.entitlements, {}));
    return (
      e.success && allowsProfileType(e.data, type) && (!category || allowsMatchCategory(r.code, category))
    );
  });
  return hit ? { code: hit.code as string, name: hit.name as string } : null;
}

/** Plans are segments: a profile type outside the plan cannot be created or matched. */
export async function requireProfileType(env: Env, plan: PlanInfo, type: ProfileType) {
  if (allowsProfileType(plan.entitlements, type)) return;
  const upgrade = await planForProfileType(env, type);
  throw paymentRequired(
    `${SEGMENT_LABELS[type]} are not included in the ${plan.name} plan.` +
      (upgrade ? ` Choose ${upgrade.name} to add them.` : ''),
    { feature: 'profile_types', profile_type: type, plan: plan.code, upgrade_plan: upgrade?.code ?? null },
  );
}

export function requireWithin(plan: PlanInfo, feature: keyof Entitlements, used: number, label: string) {
  const limit = plan.entitlements[feature] as number;
  if (limit >= 0 && used >= limit)
    throw paymentRequired(`Your ${plan.name} plan allows ${limit} ${label}. Upgrade to add more.`, {
      feature,
      plan: plan.code,
      limit,
      used,
    });
}

/**
 * Adds a row only while the plan has room for it. The count and the insert are one statement, so two requests at the
 * same moment cannot both take the last place.
 */
export async function insertWithin(
  env: Env,
  plan: PlanInfo,
  feature: 'max_cvs' | 'max_tracked' | 'max_documents',
  label: string,
  table: 'cvs' | 'applications' | 'documents',
  row: { user_id: string } & Record<string, string | number | null>,
  opts: {
    /** Written in the same transaction. Must do nothing when the row was not added. */
    also?: D1PreparedStatement[];
    /** Do not add a second row with the same value in this column. */
    once?: string;
  } = {},
): Promise<boolean> {
  const limit = plan.entitlements[feature];
  const columns = Object.keys(row);
  const same = opts.once
    ? `SELECT 1 FROM ${table} WHERE user_id = ? AND ${opts.once} = ? AND deleted_at IS NULL`
    : null;
  const sameBinds = opts.once ? [row.user_id, row[opts.once]] : [];
  const [r] = await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO ${table} (${columns.join(', ')}) SELECT ${columns.map(() => '?').join(', ')}
       WHERE (? < 0 OR (SELECT COUNT(*) FROM ${table} WHERE user_id = ? AND deleted_at IS NULL) < ?)
         ${same ? `AND NOT EXISTS (${same})` : ''}`,
    ).bind(...Object.values(row), limit, row.user_id, limit, ...sameBinds),
    ...(opts.also ?? []),
  ]);
  if (r.meta.changes) return true;
  if (
    same &&
    (await env.DB.prepare(same)
      .bind(...sameBinds)
      .first())
  )
    return false;
  requireWithin(plan, feature, limit, label);
  // Within the limit and still not added: the account was deleted while this request was on its way.
  throw new HttpError(401, 'unauthorized', 'This account no longer exists.');
}

/** Lowest score worth an alert for new members, set by administrators. */
export const defaultMinScore = async (env: Env) =>
  Math.max(0, Math.min(100, Number(await getConfig(env, 'alerts.min_score_default', 60)) || 0));

/** SQL: does the person want this kind of notice? No row or no list means yes. Expects `notification_prefs` as `np`. */
export const WANTS = (kind: 'new_match' | 'deadline' | 'follow_up' | 'status_change') =>
  `(np.categories IS NULL OR np.categories LIKE '%${kind}%')`;
