import { MEMBER } from '../lib/trial';
import type { Env } from '../env';
import { VISIBLE_NOTIFICATION, userPlan } from '../lib/store';
import { addMinutes, log, nowIso } from '../lib/util';
import { pushKey, sendPush, type PopUp } from '../lib/webPush';
import { DEFAULT_TZ, inQuietHours, localHour } from './alerts';

type Notice = { kind: string; title: string; body: string; link: string | null; created_at: string };

/** One pop-up per visit: the alert itself, or a short list when there are several. */
export function popUpFor(items: Notice[], total = items.length): PopUp {
  if (items.length === 1) {
    const [n] = items;
    return { title: n.title, body: n.body.slice(0, 200), url: n.link ?? '/app/notifications', tag: 'alert' };
  }
  const lines = items.slice(0, 3).map((n) => n.title.slice(0, 90));
  if (total > 3) lines.push(`and ${total - 3} more`);
  return {
    title: `${total} new alerts`,
    body: lines.join('\n'),
    url: '/app/notifications',
    tag: 'alert',
  };
}

const DAY = 24 * 60;
/** The kinds people can switch off one by one. */
const KINDS = "'new_match', 'deadline', 'follow_up', 'status_change'";
/** Minutes between match pop-ups. A little under a day and a week, so the time of day does not drift later. */
const WAIT: Record<string, number> = { instant: 0, daily: DAY - 60, weekly: 7 * DAY - 60 };

/** SQL: still worth a pop-up now? The person may have switched the kind off, or the listing closed, since it was written. */
const CURRENT = (at: string) => `NOT EXISTS (
    SELECT 1 FROM notification_prefs c WHERE c.user_id = notifications.user_id AND notifications.kind IN (${KINDS})
      AND c.categories NOT LIKE '%"' || notifications.kind || '"%')
  AND NOT (kind IN ('new_match', 'deadline') AND EXISTS (
    SELECT 1 FROM opportunities o WHERE o.id = notifications.opportunity_id
      AND (o.status IN ('closed', 'expired', 'cancelled') OR o.moderation = 'rejected' OR o.deadline_at <= ${at})))
  AND NOT (kind = 'new_match' AND EXISTS (SELECT 1 FROM user_opportunity x
    WHERE x.user_id = notifications.user_id AND x.opportunity_id = notifications.opportunity_id AND x.state = 'dismissed'))`;

/**
 * Send new notifications to people's devices. Deadlines, follow-ups and changes go out at once; new matches
 * follow the chosen alert frequency. Quiet hours hold everything back. A failed send is tried again on the
 * next tick, because the "shown until" times only move after a success.
 */
export async function sendPopUps(
  env: Env,
  now = new Date(),
  max = 25,
  fetcher?: typeof fetch,
): Promise<{ sent: number; removed: number }> {
  const ts = nowIso(now);
  const ago = (m: number) => addMinutes(now, -m).toISOString();
  const rows = (
    await env.DB.prepare(
      `SELECT s.*, u.timezone, np.quiet_start, np.quiet_end, np.frequency
       FROM push_subscriptions s JOIN users u ON u.id = s.user_id
       LEFT JOIN notification_prefs np ON np.user_id = s.user_id
       WHERE u.status = 'active' AND ${MEMBER('s.user_id', '?1')} AND EXISTS (
         SELECT 1 FROM notifications WHERE notifications.user_id = s.user_id AND read_at IS NULL AND ${VISIBLE_NOTIFICATION} AND ${CURRENT('?1')}
           AND ((kind NOT IN ('new_match', 'digest') AND created_at > s.notices_until)
             OR (kind = 'new_match' AND created_at > s.matches_until AND s.matches_until <=
                 CASE COALESCE(np.frequency, 'weekly') WHEN 'instant' THEN ?1 WHEN 'daily' THEN ?2 WHEN 'weekly' THEN ?3 END)))
       ORDER BY s.checked_at LIMIT ?4`,
    )
      .bind(ts, ago(WAIT.daily), ago(WAIT.weekly), max)
      .all<any>()
  ).results;
  if (!rows.length) return { sent: 0, removed: 0 };
  const key = await pushKey(env);
  let sent = 0;
  let removed = 0;
  for (const s of rows) {
    await env.DB.prepare('UPDATE push_subscriptions SET checked_at = ? WHERE id = ?').bind(ts, s.id).run();
    if (inQuietHours(localHour(now, s.timezone || DEFAULT_TZ), s.quiet_start, s.quiet_end)) continue;
    // A plan that ended may no longer include the chosen frequency: matches then go weekly, never lost.
    const frequency = s.frequency ?? 'weekly';
    const plan = await userPlan(env, s.user_id);
    const pace = plan.entitlements.alert_frequencies.includes(frequency) ? frequency : 'weekly';
    // Checked again here: a deadline may have brought this device up before its matches are due.
    const matches = frequency !== 'off' && s.matches_until <= ago(WAIT[pace]);
    const items = (
      await env.DB.prepare(
        `SELECT kind, title, body, link, created_at, COUNT(*) OVER () AS total FROM notifications
         WHERE user_id = ?1 AND read_at IS NULL AND ${VISIBLE_NOTIFICATION} AND ${CURRENT('?5')}
           AND ((kind NOT IN ('new_match', 'digest') AND created_at > ?2) OR (?4 = 1 AND kind = 'new_match' AND created_at > ?3))
         ORDER BY kind = 'new_match', created_at DESC LIMIT 50`,
      )
        .bind(s.user_id, s.notices_until, s.matches_until, matches ? 1 : 0, ts)
        .all<Notice & { total: number }>()
    ).results;
    if (!items.length) continue;
    const result = await sendPush(env, key, s, popUpFor(items, items[0].total), now, fetcher);
    if (result === 'gone' || (result === 'failed' && s.failures >= 9)) {
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE id = ?').bind(s.id).run();
      removed++;
    } else if (result === 'failed')
      await env.DB.prepare('UPDATE push_subscriptions SET failures = failures + 1 WHERE id = ?')
        .bind(s.id)
        .run();
    else {
      sent++;
      const newest = items
        .map((n) => n.created_at)
        .sort()
        .at(-1)!;
      const until = newest > ts ? newest : ts;
      await env.DB.prepare(
        'UPDATE push_subscriptions SET failures = 0, notices_until = ?, matches_until = CASE WHEN ? = 1 THEN ? ELSE matches_until END WHERE id = ?',
      )
        .bind(until, items.some((n) => n.kind === 'new_match') ? 1 : 0, until, s.id)
        .run();
    }
  }
  log('info', 'popups.sent', { sent, removed, devices: rows.length });
  return { sent, removed };
}
