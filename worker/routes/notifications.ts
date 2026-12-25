import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { notificationPrefsSchema } from '../../shared/schemas';
import { requireUser } from '../lib/auth';
import { badRequest, body } from '../lib/http';
import { rateLimit } from '../lib/security';
import { emailProvider } from '../lib/providers';
import { defaultMinScore, userPlan, VISIBLE_NOTIFICATION } from '../lib/store';
import { newId, nowIso, parseJson } from '../lib/util';
import { isPushEndpoint, pushKey, sendPush } from '../lib/webPush';

/** In-app notifications and alert preferences. */
export const notificationRoutes = new Hono<AppEnv>();

notificationRoutes.get('/', async (c) => {
  const u = requireUser(c);
  const rows = (
    await c.env.DB.prepare(
      `SELECT id, kind, title, body, link, opportunity_id, read_at, created_at FROM notifications WHERE user_id = ? AND ${VISIBLE_NOTIFICATION} ORDER BY created_at DESC LIMIT 100`,
    )
      .bind(u.id)
      .all()
  ).results;
  return c.json({ notifications: rows });
});
/** What arrived after a moment, newest first: drives the pop-up cards in the app. */
notificationRoutes.get('/new', async (c) => {
  const u = requireUser(c);
  const after = z.iso.datetime().safeParse(c.req.query('after'));
  if (!after.success) throw badRequest('Give the time to look from.');
  const where = `user_id = ? AND read_at IS NULL AND kind != 'digest' AND created_at > ? AND ${VISIBLE_NOTIFICATION}`;
  const [items, total] = await c.env.DB.batch<any>([
    c.env.DB.prepare(
      `SELECT id, kind, title, body, link, created_at FROM notifications WHERE ${where} ORDER BY kind = 'new_match', created_at DESC LIMIT 3`,
    ).bind(u.id, after.data),
    c.env.DB.prepare(
      `SELECT COUNT(*) AS n, MAX(created_at) AS latest FROM notifications WHERE ${where}`,
    ).bind(u.id, after.data),
  ]);
  return c.json({
    notifications: items.results,
    total: total.results[0]?.n ?? 0,
    latest: total.results[0]?.latest ?? null,
  });
});

/* ---------- Pop-ups on this device (Web Push) ---------- */
const MAX_DEVICES = 10;
const endpointSchema = z
  .string()
  .max(1000)
  .refine(isPushEndpoint, 'This browser uses a push service we do not support.');
const b64 = (bytes: number) =>
  z
    .string()
    .regex(/^[\w-]+$/)
    .length(Math.ceil((bytes * 4) / 3));
const deviceSchema = z.object({
  endpoint: endpointSchema,
  // The browser's public key (65 bytes) and shared secret (16 bytes).
  keys: z.object({ p256dh: b64(65), auth: b64(16) }),
});

notificationRoutes.get('/push', async (c) => {
  requireUser(c);
  return c.json({ public_key: (await pushKey(c.env)).publicKey });
});
notificationRoutes.post('/push', async (c) => {
  const u = requireUser(c);
  await rateLimit(c, 'push', 20, 3600);
  const { endpoint, keys } = await body(c, deviceSchema);
  // Confirm straight away, on the device itself. This also proves that it works.
  const result = await sendPush(
    c.env,
    await pushKey(c.env),
    { endpoint, ...keys },
    {
      title: 'Pop-ups are on',
      body: 'New matches and deadlines will appear here.',
      url: '/app/notifications',
      tag: 'welcome',
    },
  );
  if (result === 'gone') throw badRequest('This browser did not accept pop-ups. Please try again.');
  const ts = nowIso();
  await c.env.DB.batch([
    // A shared browser belongs to whoever switched it on last.
    c.env.DB.prepare(
      `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, notices_until, matches_until, checked_at, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6, ?6, ?6)
       ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth, failures = 0,
         notices_until = CASE WHEN user_id = excluded.user_id THEN notices_until ELSE excluded.notices_until END,
         matches_until = CASE WHEN user_id = excluded.user_id THEN matches_until ELSE excluded.matches_until END,
         user_id = excluded.user_id`,
    ).bind(newId('psh'), u.id, endpoint, keys.p256dh, keys.auth, ts),
    c.env.DB.prepare(
      `DELETE FROM push_subscriptions WHERE user_id = ?1 AND id NOT IN (
         SELECT id FROM push_subscriptions WHERE user_id = ?1 ORDER BY created_at DESC, id LIMIT ${MAX_DEVICES})`,
    ).bind(u.id),
  ]);
  return c.json({ ok: true, delivered: result === 'sent' }, 201);
});
notificationRoutes.post('/push/remove', async (c) => {
  const u = requireUser(c);
  const { endpoint } = await body(c, z.object({ endpoint: z.string().max(1000) }));
  await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
    .bind(u.id, endpoint)
    .run();
  return c.json({ ok: true });
});

notificationRoutes.post('/:id/read', async (c) => {
  const u = requireUser(c);
  await c.env.DB.prepare(
    `UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ? AND ${VISIBLE_NOTIFICATION}`,
  )
    .bind(nowIso(), c.req.param('id'), u.id)
    .run();
  return c.json({ ok: true });
});
notificationRoutes.post('/read-all', async (c) => {
  const u = requireUser(c);
  await c.env.DB.prepare(
    `UPDATE notifications SET read_at = ? WHERE user_id = ? AND ${VISIBLE_NOTIFICATION} AND read_at IS NULL`,
  )
    .bind(nowIso(), u.id)
    .run();
  return c.json({ ok: true });
});
notificationRoutes.get('/prefs', async (c) => {
  const u = requireUser(c);
  const p = await c.env.DB.prepare('SELECT * FROM notification_prefs WHERE user_id = ?')
    .bind(u.id)
    .first<any>();
  const plan = await userPlan(c.env, u.id);
  const prefs = p
    ? {
        ...p,
        email_enabled: !!p.email_enabled,
        in_app_enabled: !!p.in_app_enabled,
        categories: parseJson(p.categories, []),
      }
    : {
        email_enabled: true,
        in_app_enabled: true,
        frequency: 'weekly',
        categories: ['new_match', 'deadline', 'follow_up', 'status_change'],
        min_score: await defaultMinScore(c.env),
        quiet_start: null,
        quiet_end: null,
      };
  return c.json({
    prefs,
    allowed_frequencies: plan.entitlements.alert_frequencies,
    email_available: emailProvider(c.env).configured,
  });
});
notificationRoutes.put('/prefs', async (c) => {
  const u = requireUser(c);
  const input = await body(c, notificationPrefsSchema);
  const plan = await userPlan(c.env, u.id);
  // A frequency chosen under a bigger plan may stay (alerts then come weekly); it must not block the other settings.
  const held = await c.env.DB.prepare('SELECT frequency FROM notification_prefs WHERE user_id = ?')
    .bind(u.id)
    .first<{ frequency: string }>();
  if (
    input.frequency !== 'off' &&
    input.frequency !== held?.frequency &&
    !plan.entitlements.alert_frequencies.includes(input.frequency)
  )
    throw badRequest(`${input.frequency} alerts are not included in the ${plan.name} plan.`, {
      frequency: 'Not included in your plan',
    });
  await c.env.DB.prepare(
    `INSERT INTO notification_prefs (user_id, email_enabled, in_app_enabled, frequency, categories, min_score, quiet_start, quiet_end, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET email_enabled = excluded.email_enabled, in_app_enabled = excluded.in_app_enabled, frequency = excluded.frequency,
       categories = excluded.categories, min_score = excluded.min_score, quiet_start = excluded.quiet_start, quiet_end = excluded.quiet_end, updated_at = excluded.updated_at`,
  )
    .bind(
      u.id,
      input.email_enabled ? 1 : 0,
      input.in_app_enabled ? 1 : 0,
      input.frequency,
      JSON.stringify(input.categories),
      input.min_score,
      input.quiet_start,
      input.quiet_end,
      nowIso(),
    )
    .run();
  return c.json({ ok: true });
});
