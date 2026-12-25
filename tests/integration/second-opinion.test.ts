/** Defects found by an independent audit: one source leads a listing, followers hear every change, edits stay honest. */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { processDigests, sendDeliveries, queueNoticeEmails } from '../../worker/domain/alerts';
import { markMissing, upsertItems } from '../../worker/domain/ingestion/pipeline';
import type { NormalizedItem, SourceRow } from '../../worker/domain/ingestion/types';
import { reserveSpend, returnAiRequest, settleSpend, takeAiRequest } from '../../worker/lib/aiBudget';
import { userPlan } from '../../worker/lib/store';
import { Client, createEnv, signup, type TestEnv } from './helpers';

let env: TestEnv;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await env.__dispose();
});
const inDays = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
const rows = async (sql: string, ...b: unknown[]) =>
  (
    await env.DB.prepare(sql)
      .bind(...(b as string[]))
      .all<any>()
  ).results;
const idOf = async (c: Client) => (await c.get('/api/auth/me')).json.user.id as string;
const source = async (n: number) =>
  (await rows("SELECT * FROM sources WHERE connector != 'manual' ORDER BY id"))[n] as SourceRow;
const item = (over: Partial<NormalizedItem> = {}): NormalizedItem => ({
  external_id: 'x1',
  category: 'job',
  title: 'Field Officer',
  organization: 'Relief Org',
  description: 'Run the field office and report to the country lead.',
  country: 'Kenya',
  countries: ['Kenya'],
  location: 'Nairobi',
  remote: 'onsite',
  source_url: 'https://jobs.example.org/x1',
  application_url: 'https://jobs.example.org/x1/apply',
  official_url: 'https://jobs.example.org/x1',
  reference_no: null,
  published_at: inDays(-1),
  deadline_at: inDays(20),
  deadline_tz: null,
  deadline_note: null,
  status_hint: 'open',
  verification: 'verified_ats',
  meta: {},
  requirements: {},
  requirements_source: 'heuristic',
  ...over,
});
const elsewhere = (over: Partial<NormalizedItem> = {}) =>
  item({
    external_id: 'y1',
    source_url: 'https://other.example.net/y1',
    application_url: 'https://other.example.net/y1',
    official_url: 'https://other.example.net/y1',
    ...over,
  });
const put = async (n: number, i: NormalizedItem) => upsertItems(env, await source(n), [i], null);
const opps = () => rows('SELECT * FROM opportunities ORDER BY created_at');

describe('one source leads each listing', () => {
  it('keeps the official text and dates when a weaker source changes later', async () => {
    await put(0, item({ verification: 'verified_official' }));
    const weak = { verification: 'aggregator_only' as const };
    await put(1, elsewhere(weak));
    await put(
      1,
      elsewhere({ ...weak, description: 'Copied badly.', deadline_at: inDays(20.01), location: 'Mombasa' }),
    );
    const all = await opps();
    expect(all).toHaveLength(1);
    expect(all[0]).toMatchObject({
      location: 'Nairobi',
      official_url: 'https://jobs.example.org/x1',
      source_id: (await source(0)).id,
    });
    expect(all[0].description).toMatch(/^Run the field/);
    // Nor can it declare the listing over.
    await put(1, elsewhere({ ...weak, status_hint: 'cancelled' }));
    expect((await opps())[0].status).toBe('open');
  });

  it('lets a better source take over, and follows its corrected address', async () => {
    await put(0, item({ verification: 'aggregator_only' }));
    await put(1, elsewhere({ verification: 'verified_official', description: 'The official text.' }));
    expect((await opps())[0]).toMatchObject({
      description: 'The official text.',
      source_id: (await source(1)).id,
      verification: 'verified_official',
    });
    await put(
      1,
      elsewhere({
        verification: 'verified_official',
        description: 'The official text.',
        official_url: 'https://other.example.net/new',
      }),
    );
    expect((await opps())[0].official_url).toBe('https://other.example.net/new');
  });

  it('hands over when the leading source stops listing it', async () => {
    await put(0, item());
    await put(1, elsewhere({ description: 'Second text.' }));
    expect((await opps())[0].description).toMatch(/^Run/);
    for (const run of ['r1', 'r2', 'r3']) await markMissing(env, (await source(0)).id, run);
    await put(1, elsewhere({ description: 'Second text.' }));
    expect((await opps())[0]).toMatchObject({
      description: 'Second text.',
      source_id: (await source(1)).id,
      status: 'open',
    });
  });

  it('keeps jobs in different towns apart, and joins the same town written differently', async () => {
    await put(0, item());
    await put(1, elsewhere({ location: 'Kisumu' }));
    await put(
      1,
      elsewhere({
        external_id: 'y2',
        location: 'Nairobi, Kenya',
        official_url: 'https://other.example.net/y2',
      }),
    );
    expect((await opps()).map((o) => o.location).sort()).toEqual(['Kisumu', 'Nairobi']);
  });

  it('hands over when the leading source is switched off', async () => {
    const admin = await signup(env, 'admin@example.test');
    const lead = (await source(0)).id;
    await env.DB.prepare('UPDATE sources SET enabled = 1 WHERE id = ?').bind(lead).run();
    await put(0, item());
    const second = elsewhere({ description: 'Second text.' });
    await put(1, second);
    expect((await opps())[0].source_id).toBe(lead);
    await admin.post(`/api/admin/sources/${lead}/toggle`, { enabled: false });
    await put(1, { ...second, status_hint: 'closed' });
    // Even a notice that it ended brings its own address.
    expect((await opps())[0]).toMatchObject({ status: 'closed', official_url: second.official_url });
  });

  it('does not take South Portland for Portland', async () => {
    await put(0, item({ location: 'Portland, ME' }));
    await put(1, elsewhere({ location: 'South Portland, ME' }));
    expect(await opps()).toHaveLength(2);
  });

  it('records what a source said only together with its effect', async () => {
    await put(0, item());
    const batch = env.DB.batch.bind(env.DB);
    const broken = vi.spyOn(env.DB, 'batch').mockRejectedValueOnce(new Error('down'));
    const better = elsewhere({ verification: 'verified_official', description: 'Official.' });
    await put(1, better).catch(() => null);
    broken.mockImplementation(batch);
    expect(await rows("SELECT 1 FROM source_records WHERE external_id = 'y1'")).toHaveLength(0);
    await put(1, better);
    expect((await opps())[0].description).toBe('Official.');
  });
});

describe('people who follow a listing', () => {
  const follow = async (email: string, id: string) => {
    const c = await signup(env, email);
    const o = (await rows('SELECT deadline_at FROM opportunities WHERE id = ?', id))[0];
    await c.post('/api/applications', { kind: 'application', title: 'Mine', opportunity_id: id, ...o });
    return c;
  };
  const told = (id: string) =>
    rows(
      "SELECT title, body FROM notifications WHERE user_id = ? AND kind = 'status_change' ORDER BY created_at",
      id,
    );

  it('hear when a closing date is announced, moved and withdrawn', async () => {
    await put(0, item({ deadline_at: null }));
    const id = (await opps())[0].id;
    const c = await follow('follow@example.test', id);
    const [first, second] = [inDays(10), inDays(15)];
    const entry = async () => (await c.get('/api/applications')).json.applications[0].deadline_at;
    await put(0, item({ deadline_at: first }));
    expect(await entry()).toBe(first);
    await put(0, item({ deadline_at: second }));
    await put(0, item({ deadline_at: null }));
    expect(await entry()).toBe(second);
    expect((await told(await idOf(c))).map((n) => n.title.split(':')[0]).sort()).toEqual([
      'Closing date announced',
      'Closing date removed',
      'Deadline extended',
    ]);
  });

  it('read the closing day of the listing, not of UTC', async () => {
    await put(0, item({ deadline_at: null }));
    const c = await follow('zone@example.test', (await opps())[0].id);
    await put(0, item({ deadline_at: '2027-03-02T04:59:00.000Z', deadline_tz: 'America/New_York' }));
    expect((await told(await idOf(c)))[0].body).toBe('This now closes on 2027-03-01.');
  });

  it('get no digest of matches after switching matches off', async () => {
    await put(0, item());
    const c = await signup(env, 'digest@example.test');
    const uid = await idOf(c);
    const prefs = (await c.get('/api/notifications/prefs')).json.prefs;
    // Free accounts get their digest on Mondays.
    const monday = new Date(new Date().setUTCHours(23));
    while (monday.getUTCDay() !== 1) monday.setUTCDate(monday.getUTCDate() + 1);
    const digests = async () => {
      await env.DB.prepare(
        "INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, opportunity_id, dedupe_key, created_at) VALUES ('m1', ?, 'new_match', 'New', 'b', ?, 'm1', ?)",
      )
        .bind(uid, (await opps())[0].id, monday.toISOString().replace('T23', 'T20'))
        .run();
      await processDigests(env, monday);
      return rows("SELECT 1 FROM notifications WHERE kind = 'digest'");
    };
    await env.DB.prepare("UPDATE users SET timezone = 'UTC' WHERE id = ?").bind(uid).run();
    const only = { ...prefs, categories: ['deadline'] };
    expect((await c.put('/api/notifications/prefs', only)).status).toBe(200);
    expect(await digests()).toHaveLength(0);
    await c.put('/api/notifications/prefs', { ...prefs, categories: ['new_match'] });
    expect(await digests()).toHaveLength(1);
  });

  it('are told only what they asked for, on every channel', async () => {
    await put(0, item());
    const id = (await opps())[0].id;
    const quiet = await follow('quiet@example.test', id);
    const noMatches = await follow('nomatches@example.test', id);
    const prefs = (await quiet.get('/api/notifications/prefs')).json.prefs;
    const base = { ...prefs, quiet_start: null, quiet_end: null };
    expect((await quiet.put('/api/notifications/prefs', { ...base, categories: ['deadline'] })).status).toBe(
      200,
    );
    // "Off" is about new matches; changes to what they track still arrive.
    expect((await noMatches.put('/api/notifications/prefs', { ...base, frequency: 'off' })).status).toBe(200);
    await put(0, item({ deadline_at: inDays(30) }));
    expect(await told(await idOf(quiet))).toHaveLength(0);
    expect(await told(await idOf(noMatches))).toHaveLength(1);
    await queueNoticeEmails(env);
    expect(
      await rows('SELECT 1 FROM notification_deliveries WHERE user_id = ?', await idOf(noMatches)),
    ).toHaveLength(1);
    // Switched off while the email waited.
    await noMatches.put('/api/notifications/prefs', { ...base, categories: ['deadline'] });
    await sendDeliveries({
      ...env,
      EMAIL_PROVIDER: 'sendgrid',
      EMAIL_API_KEY: 'k',
      EMAIL_FROM: 'a@b.test',
    } as any);
    expect((await rows('SELECT status, error FROM notification_deliveries'))[0]).toMatchObject({
      status: 'skipped',
      error: 'kind switched off by user',
    });
  });
});

describe('administrators', () => {
  const edit = async (admin: Client, id: string, over: Record<string, unknown>) => {
    const o = (await admin.get(`/api/admin/opportunities/${id}`)).json.opportunity;
    const same = Object.fromEntries(
      [
        'category',
        'title',
        'organization',
        'description',
        'summary',
        'country',
        'location',
        'remote',
        'source_url',
        'application_url',
        'official_url',
        'reference_no',
        'published_at',
        'deadline_at',
        'deadline_tz',
        'status',
        'verification',
        'meta',
        'requirements',
      ].map((k) => [k, o[k] ?? '']),
    );
    return admin.put(`/api/admin/opportunities/${id}`, {
      ...same,
      countries: [o.country],
      source_id: o.source.id,
      ...over,
    });
  };

  it('pass a new date and a cancellation on to trackers', async () => {
    const admin = await signup(env, 'admin@example.test');
    await put(0, item());
    const id = (await opps())[0].id;
    const c = await signup(env, 'tracks@example.test');
    const deadline_at = (await opps())[0].deadline_at;
    await c.post('/api/applications', {
      kind: 'application',
      title: 'Mine',
      opportunity_id: id,
      deadline_at,
    });
    const to = inDays(40);
    expect((await edit(admin, id, { deadline_at: to })).status).toBe(200);
    expect((await c.get('/api/applications')).json.applications[0].deadline_at).toBe(to);
    await edit(admin, id, { status: 'cancelled' });
    expect(
      (
        await rows(
          "SELECT title FROM notifications WHERE user_id = ? AND kind = 'status_change'",
          await idOf(c),
        )
      ).length,
    ).toBe(2);
  });

  it('say that rules were checked, instead of any edit meaning so', async () => {
    const admin = await signup(env, 'admin@example.test');
    await put(0, item());
    const id = (await opps())[0].id;
    const state = async () => {
      const [o] = await opps();
      return [o.requirements_source, JSON.parse(o.meta).review_needed ?? false];
    };
    await edit(admin, id, { title: 'Field Officer (Nairobi)' });
    expect(await state()).toEqual(['heuristic', false]);
    const rules = { min_experience_years: 3 };
    expect((await edit(admin, id, { requirements: rules })).status).toBe(400);
    expect((await edit(admin, id, { requirements: rules, requirements_checked: true })).status).toBe(200);
    expect(await state()).toEqual(['admin', false]);
    // The notice changed after the check.
    await put(0, item({ description: 'At least ten years of experience are now required for this post.' }));
    expect(await state()).toEqual(['admin', true]);
    await edit(admin, id, { title: 'Field Officer' });
    expect(await state()).toEqual(['admin', true]);
    await edit(admin, id, { requirements_checked: true });
    expect(await state()).toEqual(['admin', false]);
  });

  it('merge two listings without leaving anyone two entries or losing what they wrote', async () => {
    const admin = await signup(env, 'admin@example.test');
    await put(0, item());
    await put(
      0,
      item({
        external_id: 'x2',
        title: 'Field officer post',
        official_url: 'https://jobs.example.org/x2',
        deadline_at: inDays(25),
      }),
    );
    const [a, b] = await opps();
    const c = await signup(env, 'both@example.test');
    const one = await signup(env, 'one@example.test');
    const entry = { kind: 'application', title: 'T' };
    await c.post('/api/applications', {
      ...entry,
      opportunity_id: a.id,
      status: 'applied',
      applied_at: '2026-12-01',
      notes: 'Sent by post',
    });
    await c.post('/api/applications', { ...entry, opportunity_id: b.id, notes: 'Call first' });
    await one.post('/api/applications', { ...entry, opportunity_id: a.id, deadline_at: a.deadline_at });
    await c.post(`/api/opportunities/${a.id}/save`);
    await c.post(`/api/opportunities/${b.id}/dismiss`);
    expect((await admin.post(`/api/admin/opportunities/${a.id}/merge`, { into: b.id })).status).toBe(200);
    const mine = (await c.get('/api/applications')).json.applications;
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({
      opportunity_id: b.id,
      status: 'applied',
      applied_at: expect.stringContaining('2026-12-01'),
      notes: 'Call first\n\nSent by post',
    });
    expect((await one.get('/api/applications')).json.applications).toMatchObject([
      { opportunity_id: b.id, deadline_at: b.deadline_at },
    ]);
    expect(await rows('SELECT opportunity_id, state FROM user_opportunity')).toEqual([
      { opportunity_id: b.id, state: 'saved' },
    ]);
  });
});

describe('accounts', () => {
  it('export holds saved versions, matches and usage', async () => {
    const c = await signup(env, 'export@example.test');
    const cv = (await c.post('/api/cvs', { title: 'Main', template: 'plain', from: 'blank' })).json.id;
    const full = (await c.get(`/api/cvs/${cv}`)).json.cv;
    await c.put(`/api/cvs/${cv}?base_updated_at=${encodeURIComponent(full.updated_at)}`, {
      title: 'Main',
      template: 'plain',
      data: full.data,
      snapshot: true,
      note: 'First',
    });
    await put(0, item());
    const id = (await opps())[0].id;
    const uid = await idOf(c);
    await env.DB.prepare(
      "INSERT INTO usage_counters (user_id, metric, period, count) VALUES (?, 'cv_exports', '2026-12', 2)",
    )
      .bind(uid)
      .run();
    const r = (await c.get('/api/auth/export')).json;
    expect(r.cv_versions).toMatchObject([
      { cv_id: cv, note: 'Created' },
      { cv_id: cv, note: 'First' },
    ]);
    expect(r.usage).toEqual([{ metric: 'cv_exports', period: '2026-12', count: 2 }]);
    expect(r).toHaveProperty('matches');
    expect(id).toBeTruthy();
  });

  it('accept nothing more once they are deleted', async () => {
    const c = await signup(env, 'gone@example.test');
    const uid = await idOf(c);
    await c.post('/api/auth/delete-account', { password: 'Password1234' });
    await env.DB.prepare(
      "INSERT INTO notifications (id, user_id, kind, title, body, dedupe_key, created_at) VALUES ('n', ?, 'system', 'a', 'b', 'k', '2026')",
    )
      .bind(uid)
      .run();
    expect(await rows('SELECT 1 FROM notifications')).toHaveLength(0);
    expect((await rows('SELECT timezone, currency FROM users WHERE id = ?', uid))[0]).toEqual({
      timezone: 'UTC',
      currency: null,
    });
  });
});

it('the unique index is created over older duplicates without losing an entry', async () => {
  const c = await signup(env, 'dupes@example.test');
  await put(0, item());
  const id = (await opps())[0].id;
  const uid = await idOf(c);
  await env.DB.prepare('DROP INDEX idx_applications_one_per_listing').run();
  for (const n of [1, 2])
    await env.DB.prepare(
      "INSERT INTO applications (id, user_id, opportunity_id, kind, title, status, notes, created_at, updated_at) VALUES (?1, ?2, ?3, 'application', 'T', 'interested', ?1, '2026', '2026')",
    )
      .bind(`a${n}`, uid, id)
      .run();
  const sql = readFileSync('migrations/0013_one_application_per_listing.sql', 'utf8').replace(/^--.*$/gm, '');
  for (const s of sql.split(/;\s*\n/).slice(0, 2)) await env.DB.prepare(s).run();
  expect(await rows('SELECT id, opportunity_id, notes FROM applications ORDER BY id')).toEqual([
    { id: 'a1', opportunity_id: null, notes: 'a1' },
    { id: 'a2', opportunity_id: id, notes: 'a2' },
  ]);
});

it('AI money and allowances are settled in the month they were taken from', async () => {
  const c = await signup(env, 'month@example.test');
  const uid = await idOf(c);
  const plan = await userPlan(env, uid);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2027-01-31T23:59:59Z'));
  const month = (await reserveSpend(env, 'letter', 500))!;
  const taken = (await takeAiRequest(env, uid, {
    ...plan,
    entitlements: { ...plan.entitlements, ai_requests_per_month: 5 },
  }))!;
  vi.setSystemTime(new Date('2027-02-01T00:00:03Z'));
  await settleSpend(env, month, 'letter', 500, 120);
  await returnAiRequest(env, uid, taken);
  expect([month, taken]).toEqual(['2027-01', '2027-01']);
  expect(await rows('SELECT * FROM ai_spend')).toMatchObject([{ month: '2027-01', micro_usd: 120 }]);
  expect(await rows('SELECT period, count FROM usage_counters')).toEqual([{ period: '2027-01', count: 0 }]);
});
