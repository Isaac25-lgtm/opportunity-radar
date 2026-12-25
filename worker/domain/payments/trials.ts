import type { Env } from '../../env';
import { getConfig } from '../../lib/store';
import { TRIAL_DAYS } from '../../../shared/entitlements';
import { nowIso } from '../../lib/util';
import { paymentProvider } from './providers';

/** Can people pay online right now? That takes a provider and a plan to choose. */
export async function paymentsOpen(env: Env): Promise<boolean> {
  const provider = paymentProvider(env, env.APP_URL ?? '');
  if (!provider) return false;
  if (provider.name !== 'mock' && (await getConfig(env, 'payments.enabled', false)) !== true) return false;
  return !!(await env.DB.prepare('SELECT 1 FROM plans WHERE active = 1 AND price_minor > 0 LIMIT 1').first());
}

/**
 * Scheduler step. Trials start to count when payments open, and stop counting when payments close, so nobody is shut
 * out without a way to pay. No dates in the notices: the app shows the end in the reader's own time zone. People are told when their days start, two days before they end, and when they ended.
 */
export async function runTrials(env: Env, now = new Date()) {
  const ts = nowIso(now);
  const open = await paymentsOpen(env);
  let from = await getConfig<string | null>(env, 'trial.from', null);
  if (!open) {
    if (from) await env.DB.prepare("DELETE FROM system_config WHERE key = 'trial.from'").run();
    return { open };
  }
  const start: D1PreparedStatement[] = [];
  if (!from) {
    from = ts;
    start.push(
      env.DB.prepare(
        "INSERT INTO system_config (key, value, updated_at) VALUES ('trial.from', ?1, ?2) ON CONFLICT(key) DO UPDATE SET value = ?1, updated_at = ?2",
      ).bind(JSON.stringify(ts), ts),
    );
  }
  const ends = `strftime('%Y-%m-%dT%H:%M:%fZ', MAX(u.created_at, ?1), '+${TRIAL_DAYS} days')`;
  const tell = (key: string, title: string, body: string, when: string) =>
    env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, link, dedupe_key, created_at)
       SELECT 'ntf_' || lower(hex(randomblob(10))), u.id, 'system', ${title}, ?3, '/app/billing', ?4 || ?1, ?2
       FROM users u WHERE u.status = 'active' AND ${when}
         AND NOT EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = u.id AND s.status = 'active' AND s.current_period_end > ?2)`,
    ).bind(from, ts, body, key);
  await env.DB.batch([
    ...start,
    tell(
      'trial-start:',
      `'Your ${TRIAL_DAYS}-day free trial has started'`,
      `Online payments are open now, so your ${TRIAL_DAYS} free days have started, with everything included. The Billing page shows when they end.`,
      `u.created_at < ?1 AND ${ends} > ?2`,
    ),
    tell(
      'trial-soon:',
      "'Your free trial ends soon'",
      'The Billing page shows when. Choose a plan to keep your matches, alerts and editing. If you do not, nothing is deleted.',
      `${ends} > ?2 AND ${ends} <= strftime('%Y-%m-%dT%H:%M:%fZ', ?2, '+2 days')`,
    ),
    tell(
      'trial-ended:',
      "'Your free trial has ended'",
      'You can still see, download and delete everything you made. Choose a plan to go on.',
      `${ends} <= ?2 AND ${ends} > strftime('%Y-%m-%dT%H:%M:%fZ', ?2, '-7 days')`,
    ),
  ]);
  return { open };
}
