import { loadRates } from './rates';
import type { Context, Next } from 'hono';
import type { AppEnv, Env } from '../env';
import {
  NO_PLAN,
  SEGMENT_LABELS,
  allowsProfileType,
  entitlementsSchema,
  type Entitlements,
} from '../../shared/entitlements';
import { mergeWeights, type Weights } from '../domain/matching/common';
import type { ProfileType } from '../../shared/constants';
import { HttpError, paymentRequired } from './http';
import { trialEnd } from './trial';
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
  /** The free trial is running: everything is included, whatever was paid for. */
  on_trial: boolean;
  /** When it ends; null while nobody can pay yet. */
  trial_ends: string | null;
  /** No trial and no plan: they can see, download and delete, nothing else. */
  read_only: boolean;
};

/** "Everything" is the biggest plan, also when it is not for sale at the moment: a promised trial does not shrink. */
export async function userPlan(env: Env, userId: string): Promise<PlanInfo> {
  const now = nowIso();
  const r = await env.DB.prepare(
    `SELECT u.created_at, (SELECT json_extract(value, '$') FROM system_config WHERE key = 'trial.from') AS trial_from,
       (SELECT entitlements FROM plans ORDER BY sort DESC LIMIT 1) AS everything, held.*
     FROM users u LEFT JOIN (
       SELECT p.code, p.name, p.entitlements, p.sort,
         (SELECT MAX(x.current_period_end) FROM subscriptions x WHERE x.user_id = ?1 AND x.plan_id = s.plan_id AND x.status = 'active') AS paid_until
       FROM subscriptions s JOIN plans p ON p.id = s.plan_id
       WHERE s.user_id = ?1 AND s.status = 'active' AND s.current_period_start <= ?2 AND s.current_period_end > ?2
       ORDER BY p.sort DESC, s.current_period_end DESC LIMIT 1) held ON 1
     WHERE u.id = ?1`,
  )
    .bind(userId, now)
    .first<any>();
  const includes = (json: string | null) => {
    const e = entitlementsSchema.safeParse(parseJson(json, {}));
    return e.success ? e.data : NO_PLAN;
  };
  const trial_ends = r ? trialEnd(r.created_at, r.trial_from) : null;
  const on_trial = !!r && (!trial_ends || trial_ends > now);
  const trial = { on_trial, trial_ends: on_trial ? trial_ends : null };
  if (r?.code)
    return {
      code: r.code,
      name: r.name,
      entitlements: includes(on_trial ? r.everything : r.entitlements),
      period_end: r.paid_until,
      rank: r.sort,
      read_only: false,
      ...trial,
    };
  return {
    code: on_trial ? 'trial' : 'none',
    name: on_trial ? 'Free trial' : 'No plan',
    entitlements: on_trial ? includes(r.everything) : NO_PLAN,
    period_end: null,
    read_only: !on_trial,
    ...trial,
  };
}

/** What "work" is: everything a plan pays for. Reading, downloading, deleting, settings and billing are not. */
const WORK = /^\/api\/(profiles|cvs|cover-letters|documents|applications|check|opportunities)(\/|$)/;
const DOWNLOAD = /^\/api\/cvs\/[^/]+\/export$/;

/** Middleware: without a trial or a plan an account can only be read. */
export async function planMiddleware(c: Context<AppEnv>, next: Next) {
  const u = c.get('user');
  const path = new URL(c.req.url).pathname;
  if (u && ['POST', 'PUT', 'PATCH'].includes(c.req.method) && WORK.test(path) && !DOWNLOAD.test(path)) {
    const plan = await userPlan(c.env, u.id);
    if (plan.read_only)
      throw paymentRequired(
        'Your free trial or plan has ended. You can still see, download and delete everything you made. Choose a plan on the Billing page to go on.',
        { plan: plan.code, read_only: true },
      );
  }
  await next();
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
export async function planForProfileType(env: Env, type: ProfileType) {
  const rows = (
    await env.DB.prepare(
      'SELECT code, name, price_minor, currency, entitlements FROM plans WHERE active = 1 ORDER BY sort',
    ).all<any>()
  ).results;
  const hit = rows.find((r) => {
    const e = entitlementsSchema.safeParse(parseJson(r.entitlements, {}));
    return e.success && allowsProfileType(e.data, type);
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
