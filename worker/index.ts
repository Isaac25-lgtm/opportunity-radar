import { Hono } from 'hono';
import type { AppEnv, Env } from './env';
import { isProduction } from './env';
import { sessionMiddleware } from './lib/auth';
import { z } from 'zod';
import { HttpError, body } from './lib/http';
import { csrfMiddleware, rateLimit, securityHeaders } from './lib/security';
import { getConfig, setConfig } from './lib/store';
import { log, newId, nowIso } from './lib/util';
import { adminRoutes } from './routes/admin';
import { accountRoutes } from './routes/account';
import { authRoutes } from './routes/auth';
import { oauthRoutes } from './routes/oauth';
import { assistantRoutes } from './routes/assistant';
import { checkRoutes } from './routes/check';
import { billingRoutes } from './routes/billing';
import { coverLetterRoutes, cvRoutes } from './routes/cvs';
import { documentRoutes } from './routes/documents';
import { opportunityRoutes } from './routes/opportunities';
import { profileRoutes } from './routes/profiles';
import { applicationRoutes } from './routes/applications';
import { dashboardRoutes } from './routes/dashboard';
import { notificationRoutes } from './routes/notifications';
import {
  drainTasks,
  maybeStartScheduledRun,
  recoverStaleRuns,
  expireOpportunities,
} from './domain/ingestion/pipeline';
import {
  processDigests,
  processMatchAlerts,
  processReminders,
  queueNoticeEmails,
  sendDeliveries,
  tidyUp,
} from './domain/alerts';
import { sendPopUps } from './domain/popups';
import { isCurrency, countryCode, countryName, currencyOfCountry } from '../shared/currency';
import { loadRates, refreshRates } from './lib/rates';
import { rereadStored } from './domain/ingestion/reread';
import { expireStalePayments } from './domain/payments/service';

export const app = new Hono<AppEnv>().basePath('/api');

app.use('*', securityHeaders);
app.use('*', sessionMiddleware);
app.use('*', csrfMiddleware);

app.get('/health', async (c) => {
  const now = Date.now();
  const last = await getConfig<{ at: string; failed: string[] } | null>(c.env, 'tick.last', null).catch(
    () => undefined,
  );
  const database = last !== undefined;
  // The schedule runs every 15 minutes. Three missed runs mean alerts and new listings have stopped.
  const late = !!last && now - Date.parse(last.at) > 50 * 60_000;
  const ok = database && !late;
  c.header('Cache-Control', 'no-store');
  return c.json(
    {
      ok,
      database,
      schedule: last ? { last_run: last.at, on_time: !late, failed_steps: last.failed.length } : null,
      environment: c.env.ENVIRONMENT,
      time: new Date(now).toISOString(),
    },
    ok ? 200 : 503,
  );
});

/** Public transparency data: what sources exist and how fresh they are. */
app.get('/public/sources', async (c) => {
  const rows = (
    await c.env.DB.prepare(
      `SELECT name, owner, source_type, automation, enabled, categories, geography, last_success_at, terms_url,
        (SELECT COUNT(*) FROM opportunities o WHERE o.source_id = s.id AND o.status = 'open' AND o.moderation = 'approved') AS open_items
       FROM sources s ORDER BY enabled DESC, name`,
    ).all<any>()
  ).results;
  const totals = (
    await c.env.DB.prepare(
      "SELECT category, COUNT(*) AS n FROM opportunities WHERE status = 'open' AND moderation = 'approved' GROUP BY category",
    ).all()
  ).results;
  return c.json({
    sources: rows.map((r) => ({
      ...r,
      categories: JSON.parse(r.categories || '[]'),
      geography: JSON.parse(r.geography || '[]'),
      enabled: !!r.enabled,
    })),
    totals,
  });
});

/**
 * Which currency to show amounts in, and the day's rates. In order: the person's own choice, the country in their
 * profile, the country the visit comes from (Cloudflare tells us; it is not stored), US dollars.
 */
app.get('/public/money', async (c) => {
  const u = c.get('user');
  const known = await loadRates(c.env);
  const from = String(
    (c.req.raw as { cf?: { country?: string } }).cf?.country ?? c.req.header('cf-ipcountry') ?? '',
  );
  let country = /^[A-Z]{2}$/.test(from) && from !== 'XX' ? from : null;
  let source: 'chosen' | 'profile' | 'visit' | 'default' = country ? 'visit' : 'default';
  if (u) {
    const row = await c.env.DB.prepare(
      `SELECT COALESCE(NULLIF(json_extract(data, '$.country'), ''), NULLIF(json_extract(data, '$.residence_country'), ''),
         NULLIF(json_extract(data, '$.registration_country'), '')) AS country
       FROM profiles WHERE user_id = ? AND deleted_at IS NULL
       ORDER BY CASE type WHEN 'career' THEN 0 WHEN 'academic' THEN 1 ELSE 2 END`,
    )
      .bind(u.id)
      .all<{ country: string | null }>();
    const home = row.results.map((r) => countryCode(r.country)).find(Boolean);
    if (home) {
      country = home;
      source = 'profile';
    }
  }
  const usable = (cur: string) => cur === 'USD' || !!known?.rates[cur];
  const automatic = usable(currencyOfCountry(country)) ? currencyOfCountry(country) : 'USD';
  const chosen = u && isCurrency(u.currency) && usable(u.currency) ? u.currency : null;
  c.header('Cache-Control', 'no-store');
  return c.json({
    currency: chosen ?? automatic,
    automatic,
    source: chosen ? 'chosen' : source,
    signed_in: !!u,
    country: country ? countryName(country) : null,
    rates: known?.rates ?? { USD: 1 },
    as_of: known?.as_of ?? null,
  });
});

app.post('/public/contact', async (c) => {
  await rateLimit(c, 'contact', 5, 3600);
  const input = await body(
    c,
    z.object({
      name: z.string().trim().min(2).max(120),
      email: z.string().trim().email().max(200),
      topic: z.enum([
        'account',
        'opportunity',
        'payment',
        'privacy',
        'accessibility',
        'partnership',
        'other',
      ]),
      message: z.string().trim().min(10).max(5000),
    }),
  );
  await c.env.DB.prepare(
    'INSERT INTO contact_messages (id, user_id, name, email, topic, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(
      newId('msg'),
      c.get('user')?.id ?? null,
      input.name,
      input.email,
      input.topic,
      input.message,
      new Date().toISOString(),
    )
    .run();
  return c.json({ ok: true }, 201);
});

app.route('/auth', authRoutes);
app.route('/auth', accountRoutes);
app.route('/auth', oauthRoutes);
app.route('/assistant', assistantRoutes);
app.route('/check', checkRoutes);
app.route('/profiles', profileRoutes);
app.route('/documents', documentRoutes);
app.route('/cvs', cvRoutes);
app.route('/cover-letters', coverLetterRoutes);
app.route('/opportunities', opportunityRoutes);
app.route('/applications', applicationRoutes);
app.route('/notifications', notificationRoutes);
app.route('/dashboard', dashboardRoutes);
app.route('/billing', billingRoutes);
app.route('/admin', adminRoutes);

app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found.' } }, 404));

app.onError((err, c) => {
  if (err instanceof HttpError) {
    return c.json(
      { error: { code: err.code, message: err.message, details: err.details ?? null } },
      err.status as any,
    );
  }
  // Unexpected: log a reference without request bodies or personal data; never leak internals.
  const ref = crypto.randomUUID().slice(0, 8);
  log('error', 'unhandled', {
    ref,
    path: new URL(c.req.url).pathname,
    error: String((err as Error)?.message ?? err).slice(0, 300),
  });
  return c.json(
    { error: { code: 'server_error', message: `Something went wrong (ref ${ref}). Please try again.` } },
    500,
  );
});

/** One scheduler tick (cron every 15 minutes). Each step is bounded and isolated. */
export async function tick(env: Env, now = new Date()) {
  const steps: Array<[string, () => Promise<unknown>]> = [
    ['rates', () => refreshRates(env, now)],
    ['recover', () => recoverStaleRuns(env, now)],
    ['schedule', () => maybeStartScheduledRun(env, now)],
    ['drain', () => drainTasks(env, { now })],
    ['expire', () => expireOpportunities(env, now)],
    ['reread', () => rereadStored(env, now)],
    ['alerts', () => processMatchAlerts(env, now)],
    ['reminders', () => processReminders(env, now)],
    ['popups', () => sendPopUps(env, now)],
    ['digests', () => processDigests(env, now)],
    ['queue_emails', () => queueNoticeEmails(env, now)],
    ['deliveries', () => sendDeliveries(env, now)],
    ['tidy', () => tidyUp(env, now)],
    ['payments', () => expireStalePayments(env, now)],
  ];
  const out: Record<string, unknown> = {};
  const failed: string[] = [];
  for (const [name, fn] of steps) {
    try {
      out[name] = await fn();
    } catch (e) {
      out[name] = { error: String((e as Error).message ?? e).slice(0, 200) };
      log('error', 'tick.step_failed', {
        step: name,
        error: String((e as Error).message ?? e).slice(0, 200),
      });
      failed.push(name);
    }
  }
  // For /api/health: a site that answers can still have a schedule that stopped.
  await setConfig(env, 'tick.last', { at: nowIso(now), failed }, null).catch(() => undefined);
  return out;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return app.fetch(request, env, ctx);
    if (env.ASSETS) {
      // Only paths with no matching file arrive here. A missing file must be an honest 404 that nobody
      // keeps: during a deployment a browser can ask for a new script before every server has it.
      if (/^\/(static|assets)\/|\.[a-z0-9]{2,5}$/i.test(url.pathname))
        return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
      // Everything else is a page of the app.
      const res = await env.ASSETS.fetch(new Request(new URL('/', url), { method: request.method }));
      const h = new Headers(res.headers);
      h.set('Cache-Control', 'public, max-age=0, must-revalidate');
      h.set('X-Content-Type-Options', 'nosniff');
      h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      h.set('X-Frame-Options', 'DENY');
      h.set(
        'Content-Security-Policy',
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      );
      if (isProduction(env)) h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      return new Response(res.body, { status: res.status, headers: h });
    }
    return new Response('Not found', { status: 404 });
  },
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      tick(env, new Date(controller.scheduledTime)).then((r) =>
        log('info', 'tick.done', { steps: Object.keys(r) }),
      ),
    );
  },
} satisfies ExportedHandler<Env>;
