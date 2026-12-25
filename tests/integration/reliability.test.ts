/** Deleting is final, limits hold when requests arrive together, and a stopped schedule shows. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { processMatchAlerts, tidyUp } from '../../worker/domain/alerts';
import { tick } from '../../worker/index';
import { setConfig } from '../../worker/lib/store';
import { Client, createEnv, endTrial, signup, type TestEnv } from './helpers';

let env: TestEnv;
beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => env.__dispose());

const count = async (table: string, where = '1 = 1') =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).first<{ n: number }>())!.n;
const idOf = async (c: Client) => (await c.get('/api/auth/me')).json.user.id as string;
const upgrade = async (id: string, plan: string) => {
  const day = (d: number) => new Date(Date.now() + d * 86400_000).toISOString();
  await env.DB.prepare(
    "INSERT INTO subscriptions (id, user_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES (?1, ?2, ?3, 'active', ?4, ?5, ?4, ?4)",
  )
    .bind(`sub_${id}`, id, plan, day(-1), day(29))
    .run();
};
const upload = (c: Client) => {
  const f = new FormData();
  f.append('file', new Blob(['%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF']), 'cv.pdf');
  f.append('kind', 'cv');
  return c.req('POST', '/api/documents', f);
};
const analyst = {
  headline: 'Data Analyst',
  country: 'Uganda',
  target_titles: ['Data Analyst'],
  skills: ['SQL', 'Python', 'Excel'],
  preferred_countries: ['Uganda'],
  highest_education: 'bachelor',
};

describe('deleting', () => {
  it('removes a CV and its versions, a tracked application and a profile for good', async () => {
    const c = await signup(env, 'erase@example.test');
    const uid = await idOf(c);
    const cv = (await c.post('/api/cvs', { title: 'Mine' })).json.id;
    const app = (await c.post('/api/applications', { kind: 'application', title: 'Job', cv_id: cv })).json.id;
    await c.put('/api/profiles/career', { data: analyst });
    expect(await count('cv_versions', `cv_id = '${cv}'`)).toBe(1);

    expect((await c.del(`/api/cvs/${cv}`)).status).toBe(200);
    expect(await count('cvs', `user_id = '${uid}'`)).toBe(0);
    expect(await count('cv_versions', `cv_id = '${cv}'`)).toBe(0);
    // The tracker entry stays; it only loses its link to the CV.
    expect(await count('applications', `id = '${app}' AND cv_id IS NULL`)).toBe(1);

    expect((await c.del(`/api/applications/${app}`)).status).toBe(200);
    expect((await c.del('/api/profiles/career')).status).toBe(200);
    expect(await count('applications', `user_id = '${uid}'`)).toBe(0);
    expect(await count('profiles', `user_id = '${uid}'`)).toBe(0);
    expect((await c.del(`/api/cvs/${cv}`)).status).toBe(404);
  });

  it('does not let anyone delete another person’s work', async () => {
    const a = await signup(env, 'owner@example.test');
    const b = await signup(env, 'other@example.test');
    const cv = (await a.post('/api/cvs', { title: 'Mine' })).json.id;
    const app = (await a.post('/api/applications', { kind: 'application', title: 'Job' })).json.id;
    expect((await b.del(`/api/cvs/${cv}`)).status).toBe(404);
    expect((await b.del(`/api/applications/${app}`)).status).toBe(404);
    expect((await a.get(`/api/cvs/${cv}`)).status).toBe(200);
  });

  it('clears rows that earlier versions only hid', async () => {
    const c = await signup(env, 'hidden@example.test');
    const old = (await c.post('/api/cvs', { title: 'Old' })).json.id;
    await env.DB.prepare("UPDATE cvs SET deleted_at = '2026-11-01' WHERE id = ?").bind(old).run();
    const kept = (await c.post('/api/cvs', { title: 'Kept' })).json.id;
    await tidyUp(env, new Date(Date.now() + 86400_000));
    expect(await count('cvs', `id = '${old}'`)).toBe(0);
    expect(await count('cvs', `id = '${kept}'`)).toBe(1);
  });
});

describe('uploads', () => {
  it('leaves no file without a record, and no record without a file', async () => {
    const c = await signup(env, 'upload@example.test');
    const uid = await idOf(c);
    const keys = new Set<string>();
    const real = env.DOCS;
    const docs = (afterPut: () => void) =>
      ({
        ...real,
        put: async (k: string, v: any) => {
          await real.put(k, v);
          keys.add(k);
          afterPut();
        },
        delete: async (k: string) => {
          await real.delete(k);
          keys.delete(k);
        },
      }) as any;
    // Storage saves the file and then reports a failure.
    env.DOCS = docs(() => {
      throw new Error('storage down');
    });
    expect((await upload(c)).status).toBe(500);
    expect(keys.size).toBe(0);
    expect(await count('documents', `user_id = '${uid}'`)).toBe(0);
    env.DOCS = docs(() => {});
    expect((await upload(c)).status).toBe(201);
    expect(keys.size).toBe(1);
    env.DOCS = real;
  });
});

describe('plan limits', () => {
  it('hold when requests arrive at the same moment', async () => {
    const c = await signup(env, 'race@example.test');
    await endTrial(env, c, 'small');
    const uid = await idOf(c);
    const all = (f: (i: number) => Promise<{ status: number }>, n: number) =>
      Promise.all(Array.from({ length: n }, (_, i) => f(i))).then((r) => r.map((x) => x.status).sort());

    // Small: 1 CV, 3 documents, 10 tracked.
    expect(await all((i) => c.post('/api/cvs', { title: `CV ${i}` }), 4)).toEqual([201, 402, 402, 402]);
    expect(await all(() => upload(c), 5)).toEqual([201, 201, 201, 402, 402]);
    const tracked = await all(
      (i) => c.post('/api/applications', { kind: 'application', title: `Job ${i}` }),
      12,
    );
    expect(tracked.filter((s) => s === 201)).toHaveLength(10);
    expect(await count('cvs', `user_id = '${uid}'`)).toBe(1);
    expect(await count('documents', `user_id = '${uid}'`)).toBe(3);
  });

  it('saves one profile when the button is pressed twice', async () => {
    const c = await signup(env, 'twice@example.test');
    const r = await Promise.all([0, 1].map(() => c.put('/api/profiles/career', { data: analyst })));
    expect(r.map((x) => x.status < 300)).toEqual([true, true]);
    expect(r[0].json.id).toBe(r[1].json.id);
    expect(await count('profiles', `user_id = '${await idOf(c)}'`)).toBe(1);
  });
});

describe('alerts and dismissed listings', () => {
  const addJob = async (id: string) => {
    const ts = new Date().toISOString();
    await env.DB.prepare(
      `INSERT INTO opportunities (id, canonical_key, category, title, organization, description, country, location, remote, source_id, source_url, status,
         requirements, requirements_source, published_at, first_seen_at, last_seen_at, last_checked_at, created_at, updated_at)
       VALUES (?1, ?1, 'job', 'Data Analyst', 'Org', 'SQL, Python and Excel', 'Uganda', 'Kampala', 'onsite', 'src_curated_jobs', 'https://example.org/' || ?1, 'open',
         '{"skills":["SQL","Python","Excel"]}', 'admin', ?2, ?2, ?2, ?2, ?2, ?2)`,
    )
      .bind(id, ts)
      .run();
  };
  it('sends no new-match alert for something already dismissed, and drops a waiting one', async () => {
    const c = await signup(env, 'dismiss@example.test');
    const uid = await idOf(c);
    await c.put('/api/profiles/career', { data: analyst });
    await addJob('opp_no');
    await addJob('opp_yes');
    await c.post('/api/opportunities/opp_no/dismiss');
    await processMatchAlerts(env);
    const about = (id: string, more = '') =>
      count(
        'notifications',
        `user_id = '${uid}' AND kind = 'new_match' AND opportunity_id = '${id}' ${more}`,
      );
    expect(await about('opp_no')).toBe(0);
    expect(await about('opp_yes', 'AND read_at IS NULL')).toBe(1);
    await c.post('/api/opportunities/opp_yes/dismiss');
    expect(await about('opp_yes', 'AND read_at IS NULL')).toBe(0);
  });
});

describe('check a notice', () => {
  const text =
    'Consultancy: evaluation of a health programme in Uganda. The consultant will design the study and write the report. Applications close on 31 January 2099.';
  it('follows the same plan rules as the feed', async () => {
    const c = await signup(env, 'gate@example.test');
    await c.put('/api/profiles/career', { data: analyst });
    await endTrial(env, c);
    const ask = () => c.post('/api/check', { text, category: 'consultancy' });
    const job = (r: any) => r.json.matches.find((m: any) => m.profile_type === 'career');
    // Trial over and nothing chosen: no new work.
    expect((await ask()).status).toBe(402);
    await upgrade(await idOf(c), 'plan_basic');
    expect(job(await ask()).gated).toBeUndefined();
  });
});

describe('health', () => {
  const health = () => new Client(env).get('/api/health');
  it('fails when the schedule stopped or the database does not answer', async () => {
    expect(await health()).toMatchObject({
      status: 503,
      json: { problems: ['schedule has not run yet', 'no source read yet'] },
    });
    await setConfig(env, 'tick.last', { at: new Date().toISOString(), failed: ['drain'] }, null);
    // Runs on time, and still has never read a source.
    expect(await health()).toMatchObject({
      status: 503,
      json: { problems: expect.arrayContaining(['no source read yet']) },
    });
    await env.DB.prepare("UPDATE sources SET last_success_at = ? WHERE connector != 'manual'")
      .bind(new Date().toISOString())
      .run();
    expect(await health()).toMatchObject({ status: 200, json: { ok: true, schedule: { failed_steps: 1 } } });
    await setConfig(
      env,
      'tick.last',
      { at: new Date(Date.now() - 2 * 3600_000).toISOString(), failed: [] },
      null,
    );
    expect(await health()).toMatchObject({ status: 503, json: { ok: false, database: true } });
    const broken = {
      ...env,
      DB: { prepare: () => ({ bind: () => ({ first: async () => Promise.reject(new Error('down')) }) }) },
    };
    expect(await new Client(broken as any).get('/api/health')).toMatchObject({
      status: 503,
      json: { ok: false, database: false },
    });
  });
  it('records each run of the schedule', async () => {
    const f = globalThis.fetch;
    globalThis.fetch = (async () => new Response('', { status: 503 })) as any;
    await tick(env).finally(() => (globalThis.fetch = f));
    expect((await health()).json.schedule).toMatchObject({ on_time: true });
  });
});
