import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Client, createEnv, signup, type TestEnv } from './helpers';
import { forgetRates, rememberRates } from '../../worker/lib/rates';
import { sweepFiles } from '../../worker/lib/files';
import { setConfig } from '../../worker/lib/store';
import { ocdsConnector } from '../../worker/domain/ingestion/connectors/ocds';
import { startRun, drainTasks, upsertItems } from '../../worker/domain/ingestion/pipeline';
import type { SourceRow } from '../../worker/domain/ingestion/types';

let env: TestEnv;
beforeEach(async () => {
  env = await createEnv();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  forgetRates();
  await env.__dispose();
});
const member = () => signup(env, 'one@example.test');
const erase = (client: Client) => client.post('/api/auth/delete-account', { password: 'Password1234' });
async function upload(client: Client) {
  const form = new FormData();
  form.append('file', new Blob(['%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF']), 'cv.pdf');
  form.append('kind', 'cv');
  return client.req('POST', '/api/documents', form);
}
it('account erasure covers an in-flight upload', async () => {
  const client = await member();
  const batch = env.DB.batch.bind(env.DB);
  let erased = 0;
  vi.spyOn(env.DB, 'batch').mockImplementation(async (list) => {
    if (/INSERT.*INTO documents/i.test((list[0] as unknown as { sql: string }).sql))
      erased = (await erase(client)).status;
    return batch(list);
  });
  const response = await upload(client);
  expect(erased, JSON.stringify(response.json)).toBe(200);
  await sweepFiles(env, new Date(Date.now() + 7200000));
  const row = await env.DB.prepare('SELECT storage_key FROM documents').first<{ storage_key: string }>();
  if (row) expect(!!(await env.DOCS.get(row.storage_key))).toBe(false);
  expect(row).toBeNull();
});
it('one bad storage key does not block the sweep', async () => {
  const client = await member();
  await upload(client);
  await upload(client);
  const keys = (
    await env.DB.prepare('SELECT storage_key FROM documents').all<{ storage_key: string }>()
  ).results.map((row) => row.storage_key);
  expect(keys).toHaveLength(2);
  const remove = env.DOCS.delete.bind(env.DOCS);
  let offline = true;
  vi.spyOn(env.DOCS, 'delete').mockImplementation(async (key) => {
    if (offline || key === keys[0]) throw Error('down');
    return remove(key);
  });
  expect((await erase(client)).status).toBe(200);
  offline = false;
  await env.DB.prepare("UPDATE file_deletions SET created_at='2020-01-01' WHERE storage_key=?")
    .bind(keys[0])
    .run();
  await sweepFiles(env, new Date(Date.now() + 7200000)).catch(() => null);
  expect(!!(await env.DOCS.get(keys[1]))).toBe(false);
});
async function feed(day: number, tender?: object, awards?: object[]) {
  const source = (await env.DB.prepare(
    "SELECT * FROM sources WHERE connector='ocds' LIMIT 1",
  ).first<SourceRow>())!;
  const releases = [
    {
      ocid: 'ocds-case-1',
      id: 'r' + day,
      date: `2026-12-${day}T12:00:00Z`,
      buyer: { name: 'Office' },
      tag: [awards ? 'award' : 'tender'],
      tender,
      awards,
    },
  ];
  const result = await ocdsConnector.fetch(
    source,
    { url: 'https://example.org/feed', country: 'Kenya', portal_url: 'https://example.org/notice' },
    { env, now: new Date(), fetcher: async () => Response.json({ releases }) },
  );
  await upsertItems(env, source, result.items, null);
  return (await env.DB.prepare('SELECT id,status,meta FROM opportunities LIMIT 1').first<{
    id: string;
    status: string;
    meta: string;
  }>())!;
}
const offer = (amount = 500) => ({
  title: 'Construction of water systems',
  status: 'active',
  description: 'Build rural water systems',
  value: { currency: 'USD', amount },
  tenderPeriod: { endDate: '2030-01-01T00:00:00Z' },
});
it('award-only release closes the tender', async () => {
  expect((await feed(10, offer())).status).toBe('open');
  expect((await feed(11, undefined, [{ id: 'a', status: 'active' }])).status).not.toBe('open');
});
it('withdrawal closes the tender', async () => {
  expect((await feed(10, offer())).status).toBe('open');
  expect((await feed(11, { status: 'withdrawn' })).status).not.toBe('open');
});
it('older release cannot roll back a changed value', async () => {
  await feed(10, offer());
  expect(JSON.parse((await feed(11, offer(900))).meta).value).toBe('USD 900');
  expect(JSON.parse((await feed(10, offer())).meta).value).toBe('USD 900');
});
it('three complete empty reads then recovery', async () => {
  await env.DB.prepare("UPDATE sources SET connector='lever',config=? WHERE id='src_curated_jobs'")
    .bind(JSON.stringify({ company: 'acme', employer_name: 'Acme' }))
    .run();
  const posting = {
    id: 'p1',
    text: 'Data Analyst',
    hostedUrl: 'https://jobs.lever.co/acme/p1',
    applyUrl: 'https://jobs.lever.co/acme/p1/apply',
    categories: { location: 'Kampala' },
    createdAt: Date.now(),
  };
  const states = [];
  for (const index of [0, 1, 2, 3, 4]) {
    const now = new Date(Date.now() + index * 7 * 3600000);
    await startRun(env, 'test', { sourceIds: ['src_curated_jobs'], now });
    await drainTasks(env, { now, max: 5, fetcher: async () => Response.json(index % 4 ? [] : [posting]) });
    states.push(await env.DB.prepare('SELECT status FROM opportunities').first('status'));
  }
  expect(states).toEqual(['open', 'open', 'open', 'status_uncertain', 'open']);
});
it('health flags a scheduler stalled for 51 minutes', async () => {
  await setConfig(
    env,
    'tick.last',
    { at: new Date(Date.now() - 51 * 60000).toISOString(), failed: [] },
    null,
  );
  expect((await new Client(env).get('/api/health')).status).toBe(503);
});
it('health flags days of attempts without a single read', async () => {
  await setConfig(env, 'tick.last', { at: new Date().toISOString(), failed: [] }, null);
  await env.DB.prepare(
    "UPDATE sources SET enabled=1,last_attempt_at='2026-01-01T00:00:00Z',consecutive_failures=110,last_success_at=NULL WHERE connector!='manual'",
  ).run();
  expect((await new Client(env).get('/api/health')).status).toBe(503);
});
it('health returns 503 even with a session cookie during DB failure', async () => {
  const client = await member();
  await env.DB.prepare('DROP TABLE sessions').run();
  await env.DB.prepare('DROP TABLE exchange_rates').run();
  expect((await new Client(env).get('/api/health')).status).toBe(503);
  expect((await client.get('/api/health')).status).toBe(503);
});
it('visitor USD, profile currency and explicit USD remain separate', async () => {
  rememberRates({ USD: 1, UGX: 3700, GBP: 0.75, KES: 130 });
  const client = await member();
  const money = async (person: Client) =>
    (await person.req('GET', '/api/public/money', undefined, { 'cf-ipcountry': 'UG' })).json.currency;
  await client.put('/api/profiles/career', { data: { country: 'Uganda' } });
  expect(await money(client)).toBe('UGX');
  expect(await money(new Client(env))).toBe('USD');
  await client.patch('/api/auth/me', { currency: 'USD' });
  await client.put('/api/profiles/career', { data: { country: 'Kenya' } });
  expect(await money(client)).toBe('USD');
});
it('tracking rejects foreign references and strips deleted ones', async () => {
  const client = await member(),
    other = await signup(env, 'two@example.test');
  const cv_id = (await client.post('/api/cvs', { title: 'Mine' })).json.id;
  const document = (await upload(client)).json.document.id;
  const entry = { kind: 'application', title: 'Job', cv_id, document_ids: [document] };
  expect((await other.post('/api/applications', { ...entry, document_ids: [] })).status).toBe(404);
  expect((await other.post('/api/applications', { ...entry, cv_id: null })).status).toBe(404);
  const path = '/api/applications/' + (await client.post('/api/applications', entry)).json.id;
  expect((await other.put(path, entry)).status).toBe(404);
  await client.del('/api/documents/' + document);
  await client.del('/api/cvs/' + cv_id);
  expect((await client.put(path, entry)).json.removed).toBe(true);
});
it('a concurrent save cannot restore a deleted attachment', async () => {
  const client = await member();
  const document = (await upload(client)).json.document.id;
  const entry = { kind: 'application', title: 'Job', document_ids: [document] };
  const path = '/api/applications/' + (await client.post('/api/applications', entry)).json.id;
  const prepare = env.DB.prepare.bind(env.DB);
  let deleted = 0;
  vi.spyOn(env.DB, 'prepare').mockImplementation((sql) => {
    const statement = prepare(sql);
    if (sql.includes('UPDATE applications SET kind')) {
      const bind = statement.bind.bind(statement);
      statement.bind = (...args) => {
        const bound = bind(...args);
        const run = bound.run.bind(bound);
        bound.run = async () => {
          deleted = (await client.del('/api/documents/' + document)).status;
          return run();
        };
        return bound;
      };
    }
    return statement;
  });
  expect((await client.put(path, entry)).status).toBe(200);
  expect(deleted).toBe(200);
  expect((await client.get('/api/applications')).json.applications[0].document_ids).toEqual([]);
});
it('double tracking creates one row', async () => {
  const client = await member();
  const entry = { kind: 'application', title: 'Job', opportunity_id: (await feed(10, offer())).id };
  await Promise.all([client.post('/api/applications', entry), client.post('/api/applications', entry)]);
  expect(await env.DB.prepare('SELECT COUNT(*) AS total FROM applications').first('total')).toBe(1);
});
it.each(['012', '021', '102', '120', '201', '210'])(
  'January 31 confirmation order %s preserves all paid time',
  async (order) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-01-31T12:34:56.789Z'));
    const client = await member(),
      other = await signup(env, 'two@example.test');
    const plans = ['basic', 'pro', 'elite'];
    const ids = [];
    for (const plan_code of plans)
      ids.push(
        (await client.post('/api/billing/checkout', { plan_code })).json.redirect_url.split('/').pop(),
      );
    const ends = new Map<string, number>();
    const start = Date.now();
    for (const digit of order) {
      const index = Number(digit),
        tracking_id = ids[index];
      await client.post('/api/billing/mock/' + tracking_id, { outcome: 'completed' });
      expect((await other.post('/api/billing/verify', { tracking_id })).status).toBe(404);
      const verify = () => client.post('/api/billing/verify', { tracking_id });
      await Promise.all([verify(), verify()]);
      const begins = start + plans.slice(index + 1).reduce((sum, plan) => sum + (ends.get(plan) ?? 0), 0);
      const end = new Date(begins);
      end.setUTCMonth(
        end.getUTCMonth() + 1,
        Math.min(
          end.getUTCDate(),
          new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 2, 0)).getUTCDate(),
        ),
      );
      ends.set(plans[index], end.getTime() - begins);
      let cursor = start;
      const expected = plans
        .slice()
        .reverse()
        .filter((plan) => ends.has(plan))
        .map((plan) => {
          const from = new Date(cursor).toISOString();
          cursor += ends.get(plan)!;
          return {
            plan_id: 'plan_' + plan,
            current_period_start: from,
            current_period_end: new Date(cursor).toISOString(),
          };
        });
      expect(
        (
          await env.DB.prepare(
            "SELECT plan_id,current_period_start,current_period_end FROM subscriptions WHERE status='active' ORDER BY current_period_start",
          ).all()
        ).results,
      ).toEqual(expected);
    }
    expect((await client.post('/api/billing/checkout', { plan_code: 'basic' })).status).toBe(409);
  },
);
it('leap January upgrade, extension, late verification and middle refund', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2028-01-31T12:00:00Z'));
  const client = await member();
  const buy = async (plan_code: string) => {
    const response = await client.post('/api/billing/checkout', { plan_code });
    expect(response.status, JSON.stringify(response.json)).toBe(200);
    return response.json.redirect_url.split('/').pop() as string;
  };
  const settle = async (tracking_id: string, outcome = 'completed') => {
    await client.post('/api/billing/mock/' + tracking_id, { outcome });
    return (await client.post('/api/billing/verify', { tracking_id })).json.status;
  };
  const periods = async () =>
    (
      await env.DB.prepare(
        "SELECT plan_id,current_period_start,current_period_end FROM subscriptions WHERE status='active' ORDER BY current_period_start",
      ).all<{ plan_id: string; current_period_start: string; current_period_end: string }>()
    ).results.map((row) => [
      row.plan_id,
      row.current_period_start.slice(0, 10),
      row.current_period_end.slice(0, 10),
    ]);
  await settle(await buy('basic'));
  expect(await periods()).toEqual([['plan_basic', '2028-01-31', '2028-02-29']]);
  vi.setSystemTime(new Date('2028-02-02T12:00:00Z'));
  const late = await buy('pro');
  await settle(await buy('elite'));
  const repeat = await buy('elite');
  await settle(repeat);
  await settle(late);
  await settle(late);
  expect(await periods()).toEqual([
    ['plan_elite', '2028-02-02', '2028-03-02'],
    ['plan_elite', '2028-03-02', '2028-04-02'],
    ['plan_pro', '2028-04-02', '2028-05-02'],
    ['plan_basic', '2028-05-02', '2028-05-29'],
  ]);
  await settle(repeat, 'refunded');
  expect(await periods()).toEqual([
    ['plan_elite', '2028-02-02', '2028-03-02'],
    ['plan_pro', '2028-03-02', '2028-04-01'],
    ['plan_basic', '2028-04-01', '2028-04-28'],
  ]);
});
