import { notificationPrefsSchema } from '../../shared/schemas';
import { toZonedInput } from '../../shared/zoned';
import type { Env } from '../env';
import type { ProfileType } from '../../shared/constants';
import { CATEGORY_LABELS } from '../../shared/constants';
import { NO_PLAN, allowsProfileType, entitlementsSchema, type Entitlements } from '../../shared/entitlements';
import { emailProvider } from '../lib/providers';
import { MEMBER, ON_TRIAL } from '../lib/trial';
import { WANTS, defaultMinScore, getConfig, getWeights, setConfig } from '../lib/store';
import { addMinutes, log, newId, nowIso, parseJson } from '../lib/util';
import { isRecommendable, matchProfile, profileAccepts } from './matching';
import { toMatchOpportunity, toProfileRecord } from './feed';

type Prefs = {
  email_enabled: number;
  in_app_enabled: number;
  frequency: 'instant' | 'daily' | 'weekly' | 'off';
  categories: string;
  min_score: number;
  quiet_start: number | null;
  quiet_end: number | null;
};
const DEFAULT_PREFS: Prefs = {
  email_enabled: 1,
  in_app_enabled: 1,
  frequency: 'weekly',
  categories: '["new_match","deadline","follow_up","status_change"]',
  min_score: 60,
  quiet_start: null,
  quiet_end: null,
};
export const DEFAULT_TZ = 'Africa/Kampala';

/** Local hour in an IANA timezone (falls back to Africa/Kampala). */
export function localHour(d: Date, tz: string): number {
  try {
    return Number(
      new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: tz }).format(d),
    );
  } catch {
    return (d.getUTCHours() + 3) % 24;
  }
}
function isLocalMonday(d: Date, tz: string): boolean {
  try {
    return new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: tz }).format(d) === 'Mon';
  } catch {
    return d.getUTCDay() === 1;
  }
}
export function inQuietHours(hour: number, start: number | null, end: number | null): boolean {
  if (start === null || end === null || start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** SQL for the paid plan of a person at a moment. With ON_TRIAL and MEMBER it mirrors userPlan(), for bulk queries. */
const PLAN_ID = (
  user: string,
  at: string,
) => `(SELECT s.plan_id FROM subscriptions s JOIN plans pl ON pl.id = s.plan_id
  WHERE s.user_id = ${user} AND s.status = 'active' AND s.current_period_start <= ${at} AND s.current_period_end > ${at}
  ORDER BY pl.sort DESC, s.current_period_end DESC LIMIT 1)`;

type Plan = { entitlements: Entitlements };
async function loadPlans(env: Env): Promise<{ byId: Map<string, Plan>; everything: Plan }> {
  const byId = new Map<string, Plan>();
  let everything: Plan = { entitlements: NO_PLAN };
  const rows = await env.DB.prepare('SELECT id, entitlements FROM plans ORDER BY sort').all<any>();
  for (const p of rows.results) {
    const e = entitlementsSchema.safeParse(parseJson(p.entitlements, {}));
    const plan = { entitlements: e.success ? e.data : NO_PLAN };
    byId.set(p.id, plan);
    everything = plan;
  }
  return { byId, everything };
}

/* ======================= New matches ======================= */

/**
 * Where the alert job has got to. A batch of listings is fixed by `until`; people are then worked through in
 * pages and `after` records the last page finished, so a stopped or failed run resumes where it left off and
 * nobody is skipped, however many members there are.
 */
type Cursor = { time: string; id: string; until?: { time: string; id: string }; after?: string };
const NEWS_AT = 'COALESCE(alert_at, first_seen_at)';
const PROFILE_PAGE = 250;

/**
 * New-match alerts, in the order listings became news (first seen, approved, reopened or changed). The
 * (user, dedupe_key) unique index guarantees nobody is told twice about the same listing.
 */
export async function processMatchAlerts(env: Env, now = new Date(), maxOpps = 25, maxProfiles = 2000) {
  const stored = await getConfig<string | Cursor>(env, 'alerts.cursor', '1970-01-01T00:00:00.000Z');
  const cur: Cursor = typeof stored === 'string' ? { time: stored, id: '' } : stored;
  const opps = (
    await env.DB.prepare(
      `SELECT *, ${NEWS_AT} AS news_at FROM opportunities
       WHERE (${NEWS_AT}, id) > (?, ?) ${cur.until ? `AND (${NEWS_AT}, id) <= (?, ?)` : ''}
         AND moderation = 'approved' AND is_demo = 0
       ORDER BY ${NEWS_AT}, id LIMIT ?`,
    )
      .bind(cur.time, cur.id, ...(cur.until ? [cur.until.time, cur.until.id] : []), maxOpps)
      .all<any>()
  ).results;
  if (!opps.length) {
    if (cur.until) await setConfig(env, 'alerts.cursor', cur.until, null);
    return { opportunities: 0, notifications: 0 };
  }
  const last = opps[opps.length - 1];
  const until = cur.until ?? { time: last.news_at as string, id: last.id as string };
  const live = opps
    .filter((o) => o.status === 'open' && !(o.deadline_at && Date.parse(o.deadline_at) < now.getTime()))
    .map((o) => ({ row: o, mo: toMatchOpportunity(o) }));

  const weights = await getWeights(env);
  const plans = await loadPlans(env);
  const minScore = await defaultMinScore(env);

  const ts = nowIso(now);
  let created = 0;
  let after = cur.after ?? '';
  let finished = !live.length;
  for (let seen = 0; !finished && seen < maxProfiles; seen += PROFILE_PAGE) {
    const profiles = (
      await env.DB.prepare(
        `SELECT p.id, p.user_id, p.type, p.data,
                np.email_enabled, np.in_app_enabled, np.frequency, np.categories, np.min_score, np.quiet_start, np.quiet_end,
                ${PLAN_ID('p.user_id', '?1')} AS plan_id, ${ON_TRIAL('p.user_id', '?1')} AS on_trial
         FROM profiles p JOIN users u ON u.id = p.user_id
         LEFT JOIN notification_prefs np ON np.user_id = p.user_id
         WHERE p.id > ?2 AND p.deleted_at IS NULL AND u.status = 'active' AND p.completeness >= 20 AND ${MEMBER('p.user_id', '?1')}
         ORDER BY p.id LIMIT ?3`,
      )
        .bind(ts, after, PROFILE_PAGE)
        .all<any>()
    ).results;
    const stmts: D1PreparedStatement[] = [];
    for (const p of profiles) {
      const prefs: Prefs = p.frequency ? p : { ...DEFAULT_PREFS, min_score: minScore };
      if (prefs.frequency === 'off' || !parseJson<string[]>(prefs.categories, []).includes('new_match'))
        continue;
      const plan = p.on_trial ? plans.everything : plans.byId.get(p.plan_id);
      if (!plan) continue;
      if (!allowsProfileType(plan.entitlements, p.type as ProfileType)) continue;
      const record = toProfileRecord(p);
      for (const { row: o, mo } of live) {
        if (!profileAccepts(p.type as ProfileType, o.category)) continue;
        const m = matchProfile(record, mo, weights, now);
        if (!isRecommendable(m) || (m.score ?? 0) < prefs.min_score) continue;
        const notifId = newId('ntf');
        stmts.push(
          env.DB.prepare(
            `INSERT INTO matches (id, user_id, profile_id, opportunity_id, score, eligibility, confidence, explanation, computed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(profile_id, opportunity_id) DO UPDATE SET score = excluded.score, eligibility = excluded.eligibility,
               confidence = excluded.confidence, explanation = excluded.explanation, computed_at = excluded.computed_at`,
          ).bind(
            newId('mch'),
            p.user_id,
            p.id,
            o.id,
            m.score,
            m.eligibility,
            m.confidence,
            JSON.stringify(m),
            ts,
          ),
          env.DB.prepare(
            `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, link, opportunity_id, dedupe_key, created_at)
             SELECT ?1, ?2, 'new_match', ?3, ?4, ?5, ?6, ?7, ?8
             WHERE NOT EXISTS (SELECT 1 FROM user_opportunity WHERE user_id = ?2 AND opportunity_id = ?6 AND state = 'dismissed')`,
          ).bind(
            notifId,
            p.user_id,
            `${m.score}% match: ${o.title.slice(0, 120)}`,
            `${CATEGORY_LABELS[o.category as keyof typeof CATEGORY_LABELS] ?? 'Opportunity'} · ${o.organization}. ${m.reasons[0]?.detail ?? ''}`.slice(
              0,
              400,
            ),
            `/app/opportunities/${o.id}`,
            o.id,
            `match:${o.id}`,
            ts,
          ),
        );
        if (
          prefs.email_enabled &&
          prefs.frequency === 'instant' &&
          plan.entitlements.alert_frequencies.includes('instant')
        )
          stmts.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO notification_deliveries (id, notification_id, user_id, channel, status, send_after, created_at, updated_at)
               SELECT ?, id, user_id, 'email', 'pending', ?, ?, ? FROM notifications WHERE id = ?`,
            ).bind(newId('dlv'), ts, ts, ts, notifId),
          );
        created++;
      }
    }
    for (let i = 0; i < stmts.length; i += 60) await env.DB.batch(stmts.slice(i, i + 60));
    finished = profiles.length < PROFILE_PAGE;
    if (!finished) {
      after = profiles[profiles.length - 1].id;
      await setConfig(env, 'alerts.cursor', { time: cur.time, id: cur.id, until, after }, null);
    }
  }
  if (finished) await setConfig(env, 'alerts.cursor', until, null);
  return { opportunities: opps.length, notifications: created, finished };
}

/* ======================= Deadlines and follow-ups ======================= */

const HOUR = 60;
/** Two chances to act: a first warning inside three days, and a last one inside 24 hours. */
const WINDOWS = [
  { key: '3d', from: 24 * HOUR, to: 72 * HOUR, title: 'Deadline approaching: ' },
  { key: '1d', from: 0, to: 24 * HOUR, title: 'Last day to apply: ' },
];
/** Applications that still need sending. */
const UNSENT = "('interested','preparing')";

/**
 * Deadline reminders for saved and tracked opportunities, and follow-up reminders. Safe to run on every
 * tick: each (item, deadline, window) is sent once, so something saved six hours before it closes is
 * reminded straight away and an extended deadline is reminded again.
 */
export async function processReminders(env: Env, now = new Date()) {
  const ts = nowIso(now);
  const at = (m: number) => addMinutes(now, m).toISOString();
  await env.DB.batch([
    ...WINDOWS.flatMap((w) => [
      // Saved, unless the person is already tracking it (their tracker entry reminds them instead).
      env.DB.prepare(
        `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, link, opportunity_id, dedupe_key, created_at)
         SELECT 'ntf_' || lower(hex(randomblob(10))), uo.user_id, 'deadline', ?1 || substr(o.title, 1, 120),
                'Closes ' || substr(o.deadline_at, 1, 10) || ' ' || substr(o.deadline_at, 12, 5) || ' UTC — ' || o.organization,
                '/app/opportunities/' || o.id, o.id, 'deadline:' || o.id || ':' || o.deadline_at || ':' || ?2, ?3
         FROM user_opportunity uo JOIN opportunities o ON o.id = uo.opportunity_id
         LEFT JOIN notification_prefs np ON np.user_id = uo.user_id
         WHERE uo.state = 'saved' AND o.moderation = 'approved' AND o.status IN ('open','status_uncertain')
           AND o.deadline_at > ?4 AND o.deadline_at <= ?5 AND ${WANTS('deadline')} AND ${MEMBER('uo.user_id', '?3')}
           AND NOT EXISTS (SELECT 1 FROM applications a WHERE a.user_id = uo.user_id AND a.opportunity_id = o.id AND a.deleted_at IS NULL)`,
      ).bind(w.title, w.key, ts, at(w.from), at(w.to)),
      env.DB.prepare(
        `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, link, opportunity_id, dedupe_key, created_at)
         SELECT 'ntf_' || lower(hex(randomblob(10))), a.user_id, 'deadline', ?1 || substr(a.title, 1, 120),
                'Your tracked ' || a.kind || ' is due ' || substr(a.deadline_at, 1, 10) || ' ' || substr(a.deadline_at, 12, 5) || ' UTC.',
                '/app/tracker', a.opportunity_id, 'appdeadline:' || a.id || ':' || a.deadline_at || ':' || ?2, ?3
         FROM applications a LEFT JOIN notification_prefs np ON np.user_id = a.user_id
         LEFT JOIN opportunities o ON o.id = a.opportunity_id
         WHERE a.deleted_at IS NULL AND (o.id IS NULL OR (o.status NOT IN ('cancelled','closed') AND o.moderation != 'rejected'))
           AND a.status IN ${UNSENT} AND a.deadline_at > ?4 AND a.deadline_at <= ?5 AND ${WANTS('deadline')} AND ${MEMBER('a.user_id', '?3')}`,
      ).bind(w.title, w.key, ts, at(w.from), at(w.to)),
    ]),
    env.DB.prepare(
      `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, link, opportunity_id, dedupe_key, created_at)
       SELECT 'ntf_' || lower(hex(randomblob(10))), a.user_id, 'follow_up', 'Follow up: ' || substr(a.title, 1, 120),
              'You planned to follow up on ' || substr(a.follow_up_at, 1, 10) || '.', '/app/tracker', a.opportunity_id,
              'followup:' || a.id || ':' || substr(a.follow_up_at, 1, 10), ?1
       FROM applications a LEFT JOIN notification_prefs np ON np.user_id = a.user_id
       WHERE a.deleted_at IS NULL AND a.follow_up_at IS NOT NULL AND a.follow_up_at <= ?2 AND a.follow_up_at >= ?3
         AND a.status NOT IN ('awarded','rejected','withdrawn','closed') AND ${WANTS('follow_up')} AND ${MEMBER('a.user_id', '?1')}`,
    ).bind(ts, at(24 * HOUR), at(-24 * HOUR)),
  ]);
  return { ok: true };
}

/**
 * Queue emails for deadline, follow-up and status notices. They exist in the app first; this makes sure an
 * email is actually scheduled for everyone who wants one. Recent ones only, so switching email on never
 * sends a backlog.
 */
export async function queueNoticeEmails(env: Env, now = new Date()) {
  const ts = nowIso(now);
  const r = await env.DB.prepare(
    `INSERT OR IGNORE INTO notification_deliveries (id, notification_id, user_id, channel, status, send_after, created_at, updated_at)
     SELECT 'dlv_' || lower(hex(randomblob(10))), n.id, n.user_id, 'email', 'pending', ?1, ?1, ?1
     FROM notifications n JOIN users u ON u.id = n.user_id
     LEFT JOIN notification_prefs np ON np.user_id = n.user_id
     WHERE n.kind IN ('deadline','follow_up','status_change') AND n.created_at > ?2 AND n.read_at IS NULL
       AND u.status = 'active' AND COALESCE(np.email_enabled, 1) = 1
       AND NOT EXISTS (SELECT 1 FROM notification_deliveries d WHERE d.notification_id = n.id)
     LIMIT 500`,
  )
    .bind(ts, addMinutes(now, -3 * HOUR).toISOString())
    .run();
  return { queued: r.meta.changes ?? 0 };
}

/* ======================= Digests ======================= */

const DIGEST_ITEMS = 5;
const DIGEST_PAGE = 200;

/**
 * Daily and weekly (Monday) digests, from 07:00 in each person's own timezone. Lists the best new matches
 * that are still open, not the whole backlog. Works through everyone in pages: a person drops out of the
 * query once their digest exists, so a stopped run simply continues on the next tick.
 */
export async function processDigests(env: Env, now = new Date(), maxPages = 10) {
  const ts = nowIso(now);
  const recent = addMinutes(now, -20 * HOUR).toISOString();
  const week = addMinutes(now, -7 * 24 * HOUR).toISOString();
  const plans = await loadPlans(env);
  let sent = 0;
  let after = '';
  for (let page = 0; page < maxPages; page++) {
    const users = (
      await env.DB.prepare(
        `SELECT np.user_id, np.frequency, u.timezone, ${PLAN_ID('np.user_id', '?5')} AS plan_id, ${ON_TRIAL('np.user_id', '?5')} AS on_trial,
                (SELECT MAX(d.created_at) FROM notifications d WHERE d.user_id = np.user_id AND d.kind = 'digest') AS last_digest
         FROM notification_prefs np JOIN users u ON u.id = np.user_id
         WHERE np.user_id > ?1 AND u.status = 'active' AND np.email_enabled = 1 AND np.frequency IN ('instant','daily','weekly')
           AND ${WANTS('new_match')} AND ${MEMBER('np.user_id', '?5')}
           AND NOT EXISTS (SELECT 1 FROM notifications d WHERE d.user_id = np.user_id AND d.kind = 'digest' AND d.created_at > ?2)
           AND EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = np.user_id AND n.kind = 'new_match' AND n.read_at IS NULL AND n.created_at > ?3)
         ORDER BY np.user_id LIMIT ?4`,
      )
        .bind(after, recent, week, DIGEST_PAGE, ts)
        .all<any>()
    ).results;
    for (const u of users) {
      const tz = u.timezone || DEFAULT_TZ;
      // A plan that ended may no longer include the chosen frequency: fall back to weekly, never to nothing.
      const allowed = ((u.on_trial ? plans.everything : plans.byId.get(u.plan_id)) ?? plans.everything)
        .entitlements.alert_frequencies;
      const frequency = allowed.includes(u.frequency) ? u.frequency : 'weekly';
      if (frequency === 'instant') continue; // already emailed one by one
      if (localHour(now, tz) < 7 || (frequency === 'weekly' && !isLocalMonday(now, tz))) continue;
      // Only what is new since the last digest, still open and not dismissed.
      const since = u.last_digest && u.last_digest > week ? u.last_digest : week;
      const items = (
        await env.DB.prepare(
          `SELECT o.title, o.organization, o.deadline_at, o.deadline_tz, n.title AS headline, n.body, n.link
           FROM notifications n JOIN opportunities o ON o.id = n.opportunity_id
           LEFT JOIN matches m ON m.user_id = n.user_id AND m.opportunity_id = o.id
           WHERE n.user_id = ?1 AND n.kind = 'new_match' AND n.read_at IS NULL AND n.created_at > ?2
             AND o.status = 'open' AND o.moderation = 'approved' AND (o.deadline_at IS NULL OR o.deadline_at > ?3)
             AND NOT EXISTS (SELECT 1 FROM user_opportunity uo WHERE uo.user_id = n.user_id AND uo.opportunity_id = o.id AND uo.state = 'dismissed')
           GROUP BY o.id ORDER BY MAX(m.score) DESC, o.deadline_at IS NULL, o.deadline_at LIMIT 50`,
        )
          .bind(u.user_id, since, ts)
          .all<any>()
      ).results;
      if (!items.length) continue;
      const base = env.APP_URL ?? '';
      const lines = items.slice(0, DIGEST_ITEMS).map((i) => {
        const closes = i.deadline_at
          ? `Closes ${toZonedInput(i.deadline_at, i.deadline_tz || 'UTC').slice(0, 10)}`
          : 'No deadline published';
        return `• ${i.headline}\n  ${i.body}\n  ${closes} · ${base}${i.link}`;
      });
      const more = items.length - lines.length;
      const id = newId('ntf');
      await env.DB.batch([
        env.DB.prepare(
          `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, link, dedupe_key, created_at) VALUES (?, ?, 'digest', ?, ?, '/app/notifications', ?, ?)`,
        ).bind(
          id,
          u.user_id,
          items.length === 1 ? '1 new match for you' : `${items.length} new matches for you`,
          [...lines, ...(more > 0 ? [`…and ${more} more in the app.`] : [])].join('\n\n').slice(0, 4000),
          `digest:${frequency}:${ts.slice(0, 10)}`,
          ts,
        ),
        env.DB.prepare(
          `INSERT OR IGNORE INTO notification_deliveries (id, notification_id, user_id, channel, status, send_after, created_at, updated_at)
           SELECT ?, id, user_id, 'email', 'pending', ?, ?, ? FROM notifications WHERE id = ?`,
        ).bind(newId('dlv'), ts, ts, ts, id),
      ]);
      sent++;
    }
    if (users.length < DIGEST_PAGE) break;
    after = users[users.length - 1].user_id;
  }
  return { users: sent };
}

/* ======================= Delivery ======================= */

/** The kinds of notice people can switch off one by one. */
const CHOICES: string[] = notificationPrefsSchema.shape.categories.element.options;

/** Email delivery with quiet hours, retries and recorded provider errors. Notifications are never lost. */
export async function sendDeliveries(env: Env, now = new Date(), max = 50) {
  const provider = emailProvider(env);
  const ts = nowIso(now);
  const rows = (
    await env.DB.prepare(
      `SELECT d.id, d.attempts, n.title, n.body, n.link, n.kind, n.opportunity_id, u.email, u.status AS user_status, ${MEMBER('d.user_id', '?1')} AS member, u.timezone, np.quiet_start, np.quiet_end, np.email_enabled, np.categories,
              o.application_url, o.official_url, o.source_url, o.verification, o.deadline_at, o.status AS opp_status, o.moderation,
              EXISTS (SELECT 1 FROM user_opportunity uo WHERE uo.user_id = d.user_id AND uo.opportunity_id = n.opportunity_id AND uo.state = 'dismissed') AS dismissed
       FROM notification_deliveries d JOIN notifications n ON n.id = d.notification_id JOIN users u ON u.id = d.user_id
       LEFT JOIN notification_prefs np ON np.user_id = d.user_id
       LEFT JOIN opportunities o ON o.id = n.opportunity_id
       WHERE d.status = 'pending' AND d.send_after <= ?1 ORDER BY d.send_after LIMIT ?2`,
    )
      .bind(ts, max)
      .all<any>()
  ).results;
  let sent = 0;
  const skip = (id: string, why: string) =>
    env.DB.prepare(
      "UPDATE notification_deliveries SET status = 'skipped', error = ?, updated_at = ? WHERE id = ?",
    )
      .bind(why, ts, id)
      .run();
  for (const r of rows) {
    if (r.user_status !== 'active') {
      await skip(r.id, 'account is not active');
      continue;
    }
    if (r.email_enabled === 0) {
      await skip(r.id, 'email disabled by user');
      continue;
    }
    // Changed their mind while the email waited. A digest is made of new matches; billing messages always go.
    const kind = r.kind === 'digest' ? 'new_match' : r.kind;
    if (r.categories && CHOICES.includes(kind) && !r.categories.includes(kind)) {
      await skip(r.id, 'kind switched off by user');
      continue;
    }
    // The trial or plan ended while the email waited. Billing messages still go.
    if (!r.member && CHOICES.includes(kind)) {
      await skip(r.id, 'no trial or plan');
      continue;
    }
    // Never send "apply now" for something that closed while the email waited.
    const over =
      (r.deadline_at && Date.parse(r.deadline_at) < now.getTime()) ||
      ['closed', 'expired', 'cancelled'].includes(r.opp_status) ||
      r.moderation === 'rejected';
    if (over && (r.kind === 'new_match' || r.kind === 'deadline')) {
      await skip(r.id, 'opportunity closed before sending');
      continue;
    }
    if (r.dismissed && r.kind === 'new_match') {
      await skip(r.id, 'dismissed by user');
      continue;
    }
    const hour = localHour(now, r.timezone || DEFAULT_TZ);
    if (inQuietHours(hour, r.quiet_start, r.quiet_end)) {
      const wait = ((r.quiet_end - hour + 24) % 24 || 1) * 60;
      await env.DB.prepare('UPDATE notification_deliveries SET send_after = ?, updated_at = ? WHERE id = ?')
        .bind(addMinutes(now, wait).toISOString(), ts, r.id)
        .run();
      continue;
    }
    const officialLine =
      r.opportunity_id && r.source_url
        ? `\nOfficial link: ${r.official_url || r.application_url || r.source_url}`
        : '';
    const base = env.APP_URL ?? '';
    const res = await provider.send({
      to: r.email,
      subject: r.title,
      text: `${r.body}\n${officialLine}\n\nOpen in Opportunity Radar: ${base}${r.link ?? '/app'}\n\nManage alerts: ${base}/app/settings`,
    });
    if (res.status === 'sent') sent++;
    const retry = res.status === 'failed' && r.attempts < 2;
    await env.DB.prepare(
      `UPDATE notification_deliveries SET status = ?, provider = ?, provider_message_id = ?, error = ?, attempts = attempts + 1, send_after = ?, updated_at = ? WHERE id = ?`,
    )
      .bind(
        retry ? 'pending' : res.status,
        res.provider,
        res.providerMessageId ?? null,
        res.error ?? null,
        addMinutes(now, 15 * (r.attempts + 1)).toISOString(),
        ts,
        r.id,
      )
      .run();
    if (res.status === 'failed') log('warn', 'email.failed', { provider: res.provider, error: res.error });
  }
  if (rows.length)
    log('info', 'alerts.deliveries', { processed: rows.length, sent, provider: provider.name });
  return { processed: rows.length, sent };
}

/* ======================= Housekeeping ======================= */

/** Remove what is no longer needed: expired sessions, used-up reset links and old rate-limit counters. */
export async function tidyUp(env: Env, now = new Date()) {
  const day = nowIso(now).slice(0, 10);
  if ((await getConfig(env, 'housekeeping.day', '')) === day) return { skipped: true };
  const ts = nowIso(now);
  const old = Math.floor(now.getTime() / 1000) - 2 * 86400;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(ts),
    env.DB.prepare('DELETE FROM password_resets WHERE expires_at < ?').bind(ts),
    env.DB.prepare('DELETE FROM rate_limits WHERE window_start < ?').bind(old),
    // People delete for good now; these are rows that were only hidden by earlier versions.
    ...['cover_letters', 'applications', 'documents', 'cvs', 'profiles'].map((t) =>
      env.DB.prepare(`DELETE FROM ${t} WHERE deleted_at IS NOT NULL`),
    ),
  ]);
  await setConfig(env, 'housekeeping.day', day, null);
  return { ok: true };
}
