import { TRIAL_DAYS } from '../../shared/entitlements';

/**
 * Every account starts with a free trial of everything. The days count from the sign-up, or from the moment online
 * payments opened if that was later (`trial.from` in system_config, set by the schedule). While nobody can pay, no trial
 * ends. Afterwards a person without a plan can still see, download and delete what they have.
 */

export function trialEnd(createdAt: string, from: string | null): string | null {
  if (!from) return null;
  return new Date(Date.parse(from > createdAt ? from : createdAt) + TRIAL_DAYS * 86400_000).toISOString();
}

const FROM = "(SELECT json_extract(value, '$') FROM system_config WHERE key = 'trial.from')";

/** SQL: is this person's trial running at a moment? `user` is a column, `at` an ISO time. */
export const ON_TRIAL = (user: string, at: string) =>
  `(${FROM} IS NULL OR EXISTS (SELECT 1 FROM users tu WHERE tu.id = ${user}
     AND MAX(tu.created_at, ${FROM}) > strftime('%Y-%m-%dT%H:%M:%fZ', ${at}, '-${TRIAL_DAYS} days')))`;

/** SQL: trial running or a paid plan. Matches, alerts and reminders are for these people only. */
export const MEMBER = (user: string, at: string) =>
  `(${ON_TRIAL(user, at)} OR EXISTS (SELECT 1 FROM subscriptions ts WHERE ts.user_id = ${user} AND ts.status = 'active'
     AND ts.current_period_start <= ${at} AND ts.current_period_end > ${at}))`;
