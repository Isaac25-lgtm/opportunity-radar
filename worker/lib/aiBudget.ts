import type { Env } from '../env';
import { getConfig, incrementUsage, type PlanInfo } from './store';
import { log, monthKey } from './util';

/**
 * Two separate limits on paid AI calls:
 *  - a site-wide monthly budget in US dollars (`ai.monthly_budget_usd`), so the bill can never run away;
 *  - each person's monthly allowance from their plan (`ai_requests_per_month`).
 * When either is used up, features fall back to the built-in tools instead of failing.
 */

/** DeepSeek Flash peak prices in millionths of a dollar per token (the higher rate, so estimates are safe). */
const PRICE = { input: 0.3, output: 1.2 };
export const costOf = (input: number, output: number) =>
  Math.ceil(input * PRICE.input + output * PRICE.output);
/** Cautious token estimate from characters. */
export const estimateTokens = (chars: number) => Math.ceil(chars / 3);

/** Set money aside before a call. Gives the month it was booked in, or null when that month's budget is used up. */
export async function reserveSpend(env: Env, feature: string, micro: number): Promise<string | null> {
  const month = monthKey();
  const usd = Number(await getConfig(env, 'ai.monthly_budget_usd', 5));
  const budget = Math.round((Number.isFinite(usd) && usd >= 0 ? usd : 5) * 1_000_000);
  const r = await env.DB.prepare(
    `INSERT INTO ai_spend (month, feature, micro_usd, calls)
     SELECT ?1, ?2, ?3, 1 WHERE (SELECT COALESCE(SUM(micro_usd), 0) FROM ai_spend WHERE month = ?1) + ?3 <= ?4
     ON CONFLICT(month, feature) DO UPDATE SET micro_usd = micro_usd + ?3, calls = calls + 1
     RETURNING calls`,
  )
    .bind(month, feature, micro, budget)
    .first();
  if (!r) log('warn', 'ai.budget_reached', { feature, budget_usd: budget / 1_000_000 });
  return r ? month : null;
}

/** Replace the estimate with what the provider actually charged for (0 when the call failed), in the month it was booked. */
export async function settleSpend(
  env: Env,
  month: string,
  feature: string,
  reserved: number,
  actual: number,
) {
  await env.DB.prepare(
    'UPDATE ai_spend SET micro_usd = MAX(0, micro_usd + ?) WHERE month = ? AND feature = ?',
  )
    .bind(actual - reserved, month, feature)
    .run();
}

const METRIC = 'ai_request';
/** Count one AI request against the person's plan. Gives the month it counted in, or null when none are left. */
export async function takeAiRequest(env: Env, userId: string, plan: PlanInfo): Promise<string | null> {
  const month = monthKey();
  const used = await incrementUsage(env, userId, METRIC, plan.entitlements.ai_requests_per_month, month);
  return used === null ? null : month;
}
/** Give it back when the AI did not deliver, in the month it was taken from. */
export async function returnAiRequest(env: Env, userId: string, month: string) {
  await env.DB.prepare(
    'UPDATE usage_counters SET count = MAX(0, count - 1) WHERE user_id = ? AND metric = ? AND period = ?',
  )
    .bind(userId, METRIC, month)
    .run();
}
