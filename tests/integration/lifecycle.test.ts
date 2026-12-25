/** What happens afterwards: plans that change, tenders that are withdrawn, files and listings that go away. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processReminders, sendDeliveries } from '../../worker/domain/alerts';
import { upsertItems } from '../../worker/domain/ingestion/pipeline';
import { sweepFiles } from '../../worker/lib/files';
import { setConfig } from '../../worker/lib/store';
import { tick } from '../../worker/index';
import { Client, createEnv, endTrial, signup, type TestEnv } from './helpers';

let env: TestEnv;
beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => env.__dispose());

const DAY = 86400_000;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString();
const rows = async (sql: string, ...b: unknown[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...(b as string[]))
      .all<any>()
  ).results;
const count = async (table: string, where: string) =>
  (await rows(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`))[0].n as number;
const idOf = async (c: Client) => (await c.get('/api/auth/me')).json.user.id as string;
const upload = (c: Client) => {
  const f = new FormData();
  f.append('file', new Blob(['%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF']), 'cv.pdf');
  f.append('kind', 'cv');
  return c.req('POST', '/api/documents', f);
};
const addOpp = async (id: string, over: Record<string, string | null> = {}) => {
  const ts = new Date().toISOString();
  const row: Record<string, string | null> = {
    id,
    canonical_key: id,
    category: 'job',
    title: `Post ${id}`,
    organization: 'Org',
    description: 'Text',
    country: 'Kenya',
    remote: 'onsite',
    source_id: 'src_curated_jobs',
    source_url: `https://example.org/${id}`,
    status: 'open',
    published_at: ts,
    first_seen_at: ts,
    last_seen_at: ts,
    last_checked_at: ts,
    created_at: ts,
    updated_at: ts,
    ...over,
  };
  const k = Object.keys(row);
  await env.DB.prepare(`INSERT INTO opportunities (${k.join()}) VALUES (${k.map(() => '?').join()})`)
    .bind(...Object.values(row))
    .run();
};

describe('changing plans', () => {
  const start = async (c: Client, plan: string) => {
    const r = await c.post('/api/billing/checkout', { plan_code: plan });
    return r.status === 200 ? (r.json.redirect_url.split('/').pop() as string) : r;
  };
  const settle = async (c: Client, tracking: string, outcome = 'completed') => {
    await c.post(`/api/billing/mock/${tracking}`, { outcome });
    return (await c.post('/api/billing/verify', { tracking_id: tracking })).json.status;
  };
  const buy = async (c: Client, plan: string) => {
    const t = (await start(c, plan)) as string;
    expect(await settle(c, t)).toBe('completed');
    return t;
  };
  /** Active paid periods in order, as [plan, start in days, end in days]. */
  const periods = async (c: Client) =>
    (
      await rows(
        "SELECT plan_id, current_period_start s, current_period_end e FROM subscriptions WHERE user_id = ? AND status = 'active' ORDER BY s",
        await idOf(c),
      )
    ).map((r) => ({ plan: r.plan_id, s: Date.parse(r.s), e: Date.parse(r.e) }));
  /** Nothing paid for may run at the same time as something else, or be followed by a gap. */
  const joined = (p: Array<{ s: number; e: number }>) =>
    p.every((x, i) => x.e > x.s && (i === 0 || Math.abs(x.s - p[i - 1].e) < 5));

  it('shows the end of everything paid for, and refuses a smaller plan that would add nothing', async () => {
    const c = await signup(env, 'extend@example.test');
    await buy(c, 'elite');
    await buy(c, 'elite');
    const p = await periods(c);
    expect(joined(p)).toBe(true);
    const plan = (await c.get('/api/auth/me')).json.plan;
    expect(Date.parse(plan.period_end)).toBe(p[1].e);
    const smaller: any = await start(c, 'basic');
    expect(smaller.status).toBe(409);
    expect(smaller.json.error.message).toContain(plan.period_end.slice(0, 10));
  });

  it('starts an upgrade at once and keeps the days left on the smaller plan', async () => {
    const c = await signup(env, 'bigger@example.test');
    await buy(c, 'basic');
    const before = await periods(c);
    await buy(c, 'elite');
    const p = await periods(c);
    expect(p.map((x) => x.plan)).toEqual(['plan_elite', 'plan_basic']);
    expect(joined(p)).toBe(true);
    expect(p[0].s).toBeLessThanOrEqual(Date.now());
    expect(Math.abs(p[1].e - p[1].s - (before[0].e - p[0].s))).toBeLessThan(5);
    const billing = (await c.get('/api/billing')).json;
    expect(billing.plan.code).toBe('elite');
    expect(billing.later).toHaveLength(1);
    expect(Date.parse(billing.later[0].ends)).toBe(p[1].e);
  });

  it('puts a smaller plan that is confirmed late after the bigger one', async () => {
    const c = await signup(env, 'late@example.test');
    const small = (await start(c, 'basic')) as string;
    await buy(c, 'pro');
    expect(await settle(c, small)).toBe('completed');
    const p = await periods(c);
    expect(p.map((x) => x.plan)).toEqual(['plan_pro', 'plan_basic']);
    expect(joined(p)).toBe(true);
  });

  it('leaves no gap when the plan in use is refunded', async () => {
    const c = await signup(env, 'gap@example.test');
    await buy(c, 'basic');
    const big = await buy(c, 'elite');
    expect(await settle(c, big, 'refunded')).toBe('refunded');
    expect((await c.get('/api/auth/me')).json.plan.code).toBe('basic');
    const [left] = await periods(c);
    expect(Math.round((left.e - Date.now()) / DAY)).toBeGreaterThanOrEqual(27);
    expect(Math.round((left.e - Date.now()) / DAY)).toBeLessThanOrEqual(31);
  });

  it('counts paying members once, and only those paying now', async () => {
    const admin = await signup(env, 'admin@example.test');
    const [{ n }] = await rows("SELECT COUNT(DISTINCT user_id) n FROM subscriptions WHERE status = 'active'");
    expect(await count('subscriptions', "status = 'active'")).toBeGreaterThan(n);
    expect((await admin.get('/api/admin/metrics')).json.active_subscriptions).toBe(n);
  });
});

describe('files, CVs and the tracker', () => {
  it('removes a file whose document was deleted while it was being stored', async () => {
    const c = await signup(env, 'mid@example.test');
    const uid = await idOf(c);
    const real = env.DOCS;
    const stored = new Set<string>();
    let during = async () => {};
    env.DOCS = {
      ...real,
      put: async (k: string, v: any) => {
        await during();
        await real.put(k, v);
        stored.add(k);
      },
      delete: async (k: string) => {
        await real.delete(k);
        stored.delete(k);
      },
    } as any;
    during = async () => {
      const [d] = await rows('SELECT id FROM documents WHERE user_id = ?', uid);
      expect((await c.del(`/api/documents/${d.id}`)).status).toBe(200);
    };
    expect((await upload(c)).status).toBe(409);
    expect(stored.size).toBe(0);

    // Storage does not answer: the document is gone at once, and the file with the next sweep.
    during = async () => {};
    const id = (await upload(c)).json.document.id;
    const working = env.DOCS;
    env.DOCS = { ...working, delete: async () => Promise.reject(new Error('down')) } as any;
    expect((await c.del(`/api/documents/${id}`)).status).toBe(200);
    expect(stored.size).toBe(1);
    env.DOCS = working;
    await sweepFiles(env, new Date(Date.now() + 2 * 3600_000));
    expect(stored.size).toBe(0);
    expect(await count('file_deletions', '1 = 1')).toBe(0);
    env.DOCS = real;
  });

  it('lets an application be saved after its CV and file were deleted', async () => {
    const c = await signup(env, 'gone@example.test');
    const cv = (await c.post('/api/cvs', { title: 'Mine' })).json.id;
    const [a, b] = [(await upload(c)).json.document.id, (await upload(c)).json.document.id];
    const entry = { kind: 'application', title: 'Job', cv_id: cv, document_ids: [a, b] };
    const id = (await c.post('/api/applications', entry)).json.id;
    await c.del(`/api/documents/${a}`);
    await c.del(`/api/cvs/${cv}`);
    const [row] = await rows('SELECT document_ids FROM applications WHERE id = ?', id);
    expect(JSON.parse(row.document_ids)).toEqual([b]);
    // The form was opened before and still holds both.
    const r = await c.put(`/api/applications/${id}`, { ...entry, notes: 'called' });
    expect(r).toMatchObject({ status: 200, json: { removed: true } });
    const [after] = await rows('SELECT * FROM applications WHERE id = ?', id);
    expect(after).toMatchObject({ notes: 'called', cv_id: null, document_ids: JSON.stringify([b]) });
  });

  it('tracks a listing once when the button is pressed twice', async () => {
    const c = await signup(env, 'double@example.test');
    await addOpp('opp_twice');
    const r = await Promise.all(
      [0, 1, 2].map(() =>
        c.post('/api/applications', { kind: 'application', title: 'T', opportunity_id: 'opp_twice' }),
      ),
    );
    expect(new Set(r.map((x) => x.json.id)).size).toBe(1);
    expect(await count('applications', "opportunity_id = 'opp_twice'")).toBe(1);
  });

  it('never keeps a CV without its first version', async () => {
    const c = await signup(env, 'atomic@example.test');
    await endTrial(env, c, 'small');
    const uid = await idOf(c);
    await env.DB.prepare(
      "CREATE TRIGGER no_versions BEFORE INSERT ON cv_versions BEGIN SELECT RAISE(ABORT, 'down'); END",
    ).run();
    expect((await c.post('/api/cvs', { title: 'Mine' })).status).toBe(500);
    await env.DB.prepare('DROP TRIGGER no_versions').run();
    expect(await count('cvs', `user_id = '${uid}'`)).toBe(0);
    // The place in the plan is still free.
    expect((await c.post('/api/cvs', { title: 'Mine' })).status).toBe(201);
    expect((await c.post('/api/cvs', { title: 'Two' })).status).toBe(402);
    expect(await count('cv_versions', `cv_id IN (SELECT id FROM cvs WHERE user_id = '${uid}')`)).toBe(1);
  });

  it('does not use up another export for printing the same CV again', async () => {
    const c = await signup(env, 'reprint@example.test');
    const id = (await c.post('/api/cvs', { title: 'Mine' })).json.id;
    const used = async () => (await c.get('/api/billing')).json.usage.cv_exports;
    for (let i = 0; i < 3; i++)
      expect((await c.post(`/api/cvs/${id}/export`, { format: 'pdf' })).status).toBe(200);
    expect(await used()).toBe(1);
    await env.DB.prepare('UPDATE cvs SET updated_at = ? WHERE id = ?').bind(inDays(0.01), id).run();
    await c.post(`/api/cvs/${id}/export`, { format: 'pdf' });
    expect(await used()).toBe(2);
  });
});

describe('listings that change or end', () => {
  const item = (over: Record<string, unknown> = {}): any => ({
    external_id: 'T1',
    category: 'tender',
    title: 'Supply of desks',
    organization: 'Ministry',
    description: 'Desks for schools',
    country: 'Kenya',
    countries: [],
    location: 'Kenya',
    remote: 'onsite',
    source_url: 'https://tenders.example/1',
    application_url: 'https://tenders.example/1',
    official_url: null,
    reference_no: 'R1',
    published_at: null,
    deadline_at: inDays(20),
    deadline_tz: null,
    deadline_note: null,
    status_hint: 'open',
    verification: 'verified_official',
    meta: { value: 'USD 10,000' },
    requirements: {},
    requirements_source: 'heuristic',
    ...over,
  });
  const store = async (...items: any[]) => {
    const [src] = await rows("SELECT * FROM sources WHERE id = 'src_curated_jobs'");
    return upsertItems(env, src, items, null);
  };
  const told = (uid: string, like: string) =>
    count('notifications', `user_id = '${uid}' AND title LIKE '${like}'`);

  it('takes a withdrawn tender down and tells those who saved or track it', async () => {
    const a = await signup(env, 'saver@example.test');
    const b = await signup(env, 'tracker@example.test');
    const first = item();
    await store(first);
    const [{ id }] = await rows("SELECT id FROM opportunities WHERE reference_no = 'R1'");
    await a.post(`/api/opportunities/${id}/save`);
    await b.post('/api/applications', { kind: 'bid', title: 'Desks', opportunity_id: id });

    // The value changes, nothing else.
    const richer = { ...first, meta: { value: 'USD 900,000' } };
    await store(richer);
    const [o] = await rows('SELECT meta, alert_at FROM opportunities WHERE id = ?', id);
    expect(JSON.parse(o.meta).value).toBe('USD 900,000');
    expect(o.alert_at).toBeTruthy();
    for (const c of [a, b]) expect(await told(await idOf(c), 'Contract value changed%')).toBe(1);

    // Withdrawn in a notice without any text: the listing keeps its own.
    await store(item({ title: 'Tender T1', description: '', status_hint: 'cancelled', meta: {} }));
    const [end] = await rows('SELECT status, title FROM opportunities WHERE id = ?', id);
    expect(end).toEqual({ status: 'cancelled', title: 'Supply of desks' });
    for (const c of [a, b]) expect(await told(await idOf(c), 'Status update%')).toBe(1);
  });

  it('does not add a tender that is first seen when it has ended', async () => {
    const r = await store(
      item({ external_id: 'T2', title: 'Over', reference_no: 'R2', status_hint: 'closed' }),
    );
    expect(r.created).toBe(0);
    expect(await count('opportunities', "reference_no = 'R2'")).toBe(0);
  });

  it('sends no deadline reminder for a tracked listing that was cancelled', async () => {
    const c = await signup(env, 'remind@example.test');
    const uid = await idOf(c);
    await addOpp('opp_live', { deadline_at: inDays(2) });
    await addOpp('opp_dead', { deadline_at: inDays(2), status: 'cancelled' });
    for (const id of ['opp_live', 'opp_dead'])
      await c.post('/api/applications', {
        kind: 'application',
        title: id,
        opportunity_id: id,
        deadline_at: inDays(2),
      });
    await c.post('/api/applications', { kind: 'application', title: 'own', deadline_at: inDays(2) });
    await processReminders(env);
    const sent = await rows(
      "SELECT title FROM notifications WHERE user_id = ? AND kind = 'deadline' ORDER BY title",
      uid,
    );
    expect(sent.map((r) => r.title.split(': ')[1])).toEqual(['opp_live', 'own']);
  });

  it('does not email a match that was dismissed while the email waited', async () => {
    const c = await signup(env, 'mail@example.test');
    const uid = await idOf(c);
    const ts = new Date(Date.now() - 1000).toISOString();
    for (const id of ['opp_m1', 'opp_m2', 'opp_m3']) {
      await addOpp(id, id === 'opp_m3' ? { moderation: 'rejected' } : {});
      await env.DB.prepare(
        "INSERT INTO notifications (id, user_id, kind, title, body, link, opportunity_id, dedupe_key, created_at) VALUES (?1, ?2, 'new_match', 'New', 'b', '/x', ?1, ?1, ?3)",
      )
        .bind(id, uid, ts)
        .run();
      await env.DB.prepare(
        "INSERT INTO notification_deliveries (id, notification_id, user_id, channel, status, send_after, created_at, updated_at) VALUES (?1, ?1, ?2, 'email', 'pending', ?3, ?3, ?3)",
      )
        .bind(id, uid, ts)
        .run();
    }
    await c.post('/api/opportunities/opp_m1/dismiss');
    await env.DB.prepare(
      'UPDATE notification_prefs SET email_enabled = 1, quiet_start = NULL, quiet_end = NULL WHERE user_id = ?',
    )
      .bind(uid)
      .run();
    await sendDeliveries(env);
    const s = Object.fromEntries(
      (await rows('SELECT id, status, error FROM notification_deliveries WHERE user_id = ?', uid)).map(
        (r) => [r.id, r],
      ),
    );
    expect(s.opp_m1).toMatchObject({ status: 'skipped', error: 'dismissed by user' });
    expect(s.opp_m3.status).toBe('skipped');
    expect(s.opp_m2.error ?? '').not.toMatch(/dismissed|closed/);
  });

  it('keeps a listing taken down by an administrator off the home page', async () => {
    const c = await signup(env, 'home@example.test');
    await addOpp('opp_hide', { deadline_at: inDays(5) });
    await c.post('/api/opportunities/opp_hide/save');
    const page = async () => JSON.stringify((await c.get('/api/dashboard')).json);
    expect(await page()).toContain('opp_hide');
    await env.DB.prepare("UPDATE opportunities SET moderation = 'rejected' WHERE id = 'opp_hide'").run();
    expect(await page()).not.toContain('opp_hide');
  });

  it('moves matches and alerts along when two listings are merged', async () => {
    const c = await signup(env, 'merge@example.test');
    const uid = await idOf(c);
    await c.put('/api/profiles/career', { data: { headline: 'Analyst', country: 'Kenya' } });
    const [p] = await rows('SELECT id FROM profiles WHERE user_id = ?', uid);
    await addOpp('opp_from');
    await addOpp('opp_into');
    await env.DB.prepare(
      "INSERT INTO matches (id, user_id, profile_id, opportunity_id, score, eligibility, confidence, explanation, computed_at) VALUES ('m1', ?1, ?2, 'opp_from', 88, 'eligible', 'high', '{}', ?3)",
    )
      .bind(uid, p.id, inDays(0))
      .run();
    await env.DB.prepare(
      "INSERT INTO notifications (id, user_id, kind, title, body, link, opportunity_id, dedupe_key, created_at) VALUES ('n_from', ?1, 'new_match', 'New', 'b', '/app/opportunities/opp_from', 'opp_from', 'match:opp_from', ?2)",
    )
      .bind(uid, inDays(0))
      .run();
    await env.DB.prepare("UPDATE users SET role = 'admin' WHERE id = ?").bind(uid).run();
    expect((await c.post('/api/admin/opportunities/opp_from/merge', { into: 'opp_into' })).status).toBe(200);
    expect(await count('matches', "id = 'm1' AND opportunity_id = 'opp_into'")).toBe(1);
    const [n] = await rows("SELECT link, opportunity_id FROM notifications WHERE id = 'n_from'");
    expect(n).toEqual({ link: '/app/opportunities/opp_into', opportunity_id: 'opp_into' });
  });
});

describe('settings and health', () => {
  it('gives new members the alert score set by the administrators', async () => {
    await setConfig(env, 'alerts.min_score_default', 75, null);
    const c = await signup(env, 'score@example.test');
    expect((await c.get('/api/notifications/prefs')).json.prefs.min_score).toBe(75);
    await setConfig(env, 'alerts.min_score_default', 60, null);
  });

  it('reports trouble that no step stops for', async () => {
    const f = globalThis.fetch;
    globalThis.fetch = (async () => new Response('', { status: 503 })) as any;
    await tick(env).finally(() => (globalThis.fetch = f));
    const health = () => new Client(env).get('/api/health');
    await env.DB.prepare("UPDATE sources SET last_success_at = ? WHERE connector != 'manual'")
      .bind(new Date().toISOString())
      .run();
    const a = await health();
    expect(a.json).toMatchObject({ ok: true, schedule: { on_time: true } });
    expect(a.json.problems).toContain('steps failing');

    await env.DB.prepare(
      "UPDATE sources SET consecutive_failures = 4 WHERE id = (SELECT id FROM sources WHERE enabled = 1 AND connector != 'manual' LIMIT 1)",
    ).run();
    expect((await health()).json.problems).toContain('sources failing');
    await env.DB.prepare(
      'UPDATE sources SET last_success_at = ? WHERE last_success_at IS NOT NULL OR enabled = 1',
    )
      .bind(inDays(-3))
      .run();
    const b = await health();
    expect(b.status).toBe(503);
    expect(b.json.problems).toContain('no source read for a day');
  });
});
