import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import {
  CATEGORIES_BY_PROFILE,
  OPPORTUNITY_CATEGORIES,
  PROFILE_TYPES,
  type ProfileType,
} from '../../shared/constants';
import { allowsMatchCategory, allowsProfileType } from '../../shared/entitlements';
import { requireUser } from '../lib/auth';
import { body } from '../lib/http';
import { returnAiRequest, takeAiRequest } from '../lib/aiBudget';
import { rateLimit } from '../lib/security';
import { getWeights, planForProfileType, usage, userPlan } from '../lib/store';
import { toProfileRecord } from '../domain/feed';
import { matchProfile, type MatchOpportunity } from '../domain/matching';
import { readNotice } from '../domain/notice';

/** "Check an opportunity": private, nothing is stored. */
export const checkRoutes = new Hono<AppEnv>();

checkRoutes.post('/', async (c) => {
  const u = requireUser(c);
  await rateLimit(c, 'check', 20, 3600, u.id);
  const input = await body(
    c,
    z.object({
      text: z
        .string()
        .trim()
        .min(80, 'Paste the full notice: at least a few sentences.')
        .max(120_000, 'This notice is very long. Paste the main part: who can apply, and the requirements.'),
      title: z.string().trim().max(200).optional(),
      category: z.enum(OPPORTUNITY_CATEGORIES).optional(),
    }),
  );
  const plan = await userPlan(c.env, u.id);
  const ai = c.env.DEEPSEEK_API_KEY ? await takeAiRequest(c.env, u.id, plan) : null;
  const notice = await readNotice(c.env, input.text, input, !!ai);
  if (ai && notice.method !== 'ai') await returnAiRequest(c.env, u.id, ai);

  const opp: MatchOpportunity = {
    id: 'check',
    category: notice.category,
    title: notice.title,
    organization: notice.organization,
    description: input.text.slice(0, 40_000),
    country: notice.country,
    countries: [],
    location: notice.country,
    remote: notice.remote,
    deadline_at: notice.deadline?.iso ?? null,
    status: 'open',
    requirements: notice.requirements,
    // Read automatically, so the answer is "you may qualify: check", never "you qualify".
    requirements_source: 'heuristic',
    meta: {},
  };
  const profiles = (
    await c.env.DB.prepare('SELECT id, type, data FROM profiles WHERE user_id = ? AND deleted_at IS NULL')
      .bind(u.id)
      .all<any>()
  ).results;
  const weights = await getWeights(c.env);
  const matches: unknown[] = [];
  const missing: ProfileType[] = [];
  for (const type of PROFILE_TYPES) {
    if (!(CATEGORIES_BY_PROFILE[type] as string[]).includes(notice.category)) continue;
    if (!allowsProfileType(plan.entitlements, type) || !allowsMatchCategory(plan.code, notice.category)) {
      const up = await planForProfileType(c.env, type, notice.category);
      matches.push({ profile_type: type, gated: 'plan_segment', upgrade_plan: up?.name });
      continue;
    }
    const p = profiles.find((x) => x.type === type);
    if (p) matches.push(matchProfile(toProfileRecord(p), opp, weights));
    else missing.push(type);
  }
  const limit = plan.entitlements.ai_requests_per_month;
  return c.json({
    notice,
    matches,
    missing_profiles: missing,
    ai: { used: await usage(c.env, u.id, 'ai_request'), limit },
  });
});
