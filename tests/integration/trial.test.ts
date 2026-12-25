/** The free trial: everything included, counted from when people can pay, then read-only without a plan. */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { processMatchAlerts, processReminders } from '../../worker/domain/alerts';
import { runTrials } from '../../worker/domain/payments/trials';
import { setConfig } from '../../worker/lib/store';
import { Client, createEnv, endTrial, signup, type TestEnv } from './helpers';

let env: TestEnv;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(async () => env.__dispose());

const DAY = 86400_000;
const at = (days: number) => new Date(Date.now() + days * DAY);
const plan = async (c: Client) => (await c.get('/api/auth/me')).json.plan;
const titles = async () =>
  (await env.DB.prepare('SELECT title FROM notifications ORDER BY created_at, title').all<any>()).results.map(
    (r) => r.title,
  );

it('includes everything and does not run out while nobody can pay', async () => {
  const closed = { ...env, PAYMENT_PROVIDER: 'none' } as TestEnv;
  const c = await signup(closed, 'early@example.test');
  await runTrials(closed);
  await env.DB.prepare('UPDATE users SET created_at = ?').bind(at(-300).toISOString()).run();
  const p = await plan(c);
  expect(p).toMatchObject({ code: 'trial', on_trial: true, trial_ends: null, read_only: false });
  expect(p.entitlements.profile_types).toEqual(['career', 'academic', 'business']);
  expect((await new Client(closed).get('/api/billing/plans')).json.plans.map((x: any) => x.code)).toEqual([
    'basic',
    'pro',
    'elite',
  ]);
});

it('starts to count when payments open, tells people in time, and stops counting when they close', async () => {
  const c = await signup(env, 'counted@example.test');
  await env.DB.prepare('UPDATE users SET created_at = ?').bind(at(-90).toISOString()).run();
  const opened = at(0);
  await runTrials(env, opened);
  const ends = new Date(opened.getTime() + 7 * DAY);
  expect(await plan(c)).toMatchObject({ on_trial: true, trial_ends: ends.toISOString() });
  const day = ends.toISOString().slice(0, 10);
  expect(await titles()).toEqual([`Your free trial runs until ${day}`]);
  for (const d of [1, 5.5, 5.6, 7.1, 7.2]) await runTrials(env, new Date(opened.getTime() + d * DAY));
  expect(await titles()).toEqual([
    `Your free trial runs until ${day}`,
    `Your free trial ends on ${day}`,
    'Your free trial has ended',
  ]);
  await runTrials({ ...env, PAYMENT_PROVIDER: 'none' } as TestEnv);
  expect((await plan(c)).trial_ends).toBeNull();
  // Somebody who signs up later has seven days from then.
  await setConfig(env, 'trial.from', at(-60).toISOString(), null);
  const late = await signup(env, 'late@example.test');
  expect(Math.round((Date.parse((await plan(late)).trial_ends) - Date.now()) / DAY)).toBe(7);
});

it('afterwards leaves everything readable and removable, and nothing else', async () => {
  const c = await signup(env, 'over@example.test');
  const cv = (await c.post('/api/cvs', { title: 'Mine' })).json.id;
  const entry = { kind: 'application', title: 'Job' };
  const tracked = (await c.post('/api/applications', entry)).json.id;
  await c.put('/api/profiles/career', { data: { country: 'Kenya' } });
  await endTrial(env, c);
  expect(await plan(c)).toMatchObject({ code: 'none', on_trial: false, read_only: true });
  const refused = [
    c.put(`/api/cvs/${cv}`, { title: 'New', template: 'ats', data: {} }),
    c.post('/api/cvs', { title: 'Two' }),
    c.post(`/api/cvs/${cv}/duplicate`),
    c.put('/api/profiles/career', { data: { country: 'Uganda' } }),
    c.put(`/api/applications/${tracked}`, entry),
    c.post('/api/applications', entry),
    c.post('/api/check', { text: 'x'.repeat(200) }),
    c.post('/api/documents'),
    c.post('/api/cover-letters/draft', {}),
    c.post('/api/opportunities/any/save'),
  ];
  expect((await Promise.all(refused)).map((r) => r.status)).toEqual(refused.map(() => 402));
  expect((await c.get(`/api/cvs/${cv}`)).json.cv.title).toBe('Mine');
  expect((await c.get('/api/dashboard')).json.top_matches).toEqual([]);
  for (const format of ['pdf', 'docx'])
    expect((await c.post(`/api/cvs/${cv}/export`, { format })).status).toBe(200);
  expect((await c.get('/api/auth/export')).status).toBe(200);
  expect((await c.del(`/api/applications/${tracked}`)).status).toBe(200);
  expect((await c.patch('/api/auth/me', { currency: 'USD' })).status).toBe(200);
  // A plan brings everything back.
  const pay = (await c.post('/api/billing/checkout', { plan_code: 'basic' })).json.redirect_url
    .split('/')
    .pop();
  await c.post(`/api/billing/mock/${pay}`, { outcome: 'completed' });
  await c.post('/api/billing/verify', { tracking_id: pay });
  expect(await plan(c)).toMatchObject({ code: 'basic', read_only: false });
  expect((await c.post('/api/cvs', { title: 'Two' })).status).toBe(201);
});

it('keeps the whole trial for someone who pays for a smaller plan early', async () => {
  await runTrials(env);
  const c = await signup(env, 'keen@example.test');
  const pay = (await c.post('/api/billing/checkout', { plan_code: 'basic' })).json.redirect_url
    .split('/')
    .pop();
  await c.post(`/api/billing/mock/${pay}`, { outcome: 'completed' });
  await c.post('/api/billing/verify', { tracking_id: pay });
  const p = await plan(c);
  expect(p).toMatchObject({ code: 'basic', on_trial: true });
  expect(p.entitlements.profile_types).toContain('business');
});

it('sends matches and reminders to people on a trial or a plan only', async () => {
  const people = {
    trial: await signup(env, 'a@example.test'),
    paid: await signup(env, 'b@example.test'),
    over: await signup(env, 'c@example.test'),
  };
  const data = {
    country: 'Kenya',
    nationality: 'Kenyan',
    headline: 'Data analyst',
    target_titles: ['Data Analyst'],
    skills: ['SQL', 'Python', 'Excel'],
    highest_education: 'bachelor',
  };
  for (const c of Object.values(people)) {
    await c.put('/api/profiles/career', { data });
    await c.post('/api/applications', {
      kind: 'application',
      title: 'Tracked',
      deadline_at: at(0.5).toISOString(),
    });
  }
  await endTrial(env, people.paid, 'basic');
  await endTrial(env, people.over);
  await env.DB.prepare(
    `INSERT INTO opportunities (id, canonical_key, category, title, organization, description, country, location, remote, source_id, source_url, status, requirements, requirements_source, first_seen_at, last_seen_at, last_checked_at, created_at, updated_at)
     VALUES ('o1', 'o1', 'job', 'Data Analyst', 'Org', 'SQL, Python and Excel', 'Kenya', 'Nairobi', 'onsite', 'src_curated_jobs', 'https://example.org/o1', 'open', '{"skills":["SQL","Python","Excel"]}', 'structured', ?1, ?1, ?1, ?1, ?1)`,
  )
    .bind(at(0).toISOString())
    .run();
  await processMatchAlerts(env);
  await processReminders(env);
  const got = (
    await env.DB.prepare(
      'SELECT u.email, n.kind FROM notifications n JOIN users u ON u.id = n.user_id ORDER BY u.email, n.kind',
    ).all<any>()
  ).results;
  expect(got.map((r) => `${r.email[0]} ${r.kind}`)).toEqual([
    'a deadline',
    'a new_match',
    'b deadline',
    'b new_match',
  ]);
});
