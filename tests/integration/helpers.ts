import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { app } from '../../worker/index';
import type { Env } from '../../worker/env';
import { memoryEnv } from './memory-env';

export type TestEnv = Env & { __dispose: () => Promise<void> };

export async function createEnv(overrides: Partial<Env> = {}): Promise<TestEnv> {
  const proxy = memoryEnv();
  const env = {
    ...(proxy.env as Env),
    ENVIRONMENT: 'test',
    ADMIN_EMAILS: 'admin@example.test',
    PAYMENT_PROVIDER: 'mock',
    ...overrides,
  } as TestEnv;
  const dir = 'migrations';
  for (const f of readdirSync(dir)
    .filter((x) => x.endsWith('.sql'))
    .sort()) {
    const sql = readFileSync(join(dir, f), 'utf8')
      .split('\n')
      .filter((l) => !l.trim().startsWith('--'))
      .join('\n');
    for (const stmt of sql
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter(Boolean))
      await env.DB.prepare(stmt).run();
  }
  env.__dispose = () => proxy.dispose();
  return env;
}

class Ctx {
  promises: Promise<unknown>[] = [];
  waitUntil(p: Promise<unknown>) {
    this.promises.push(p);
  }
  passThroughOnException() {}
  props = {};
}

export class Client {
  cookie = '';
  constructor(
    private env: Env,
    public ip = `10.0.0.${Math.floor(Math.random() * 200) + 1}`,
  ) {}

  async req(method: string, path: string, body?: unknown, extra: Record<string, string> = {}) {
    const headers: Record<string, string> = { 'cf-connecting-ip': this.ip, ...extra };
    if (this.cookie) headers.cookie = [this.cookie, headers.cookie].filter(Boolean).join('; ');
    if (method !== 'GET' && !('x-or-csrf' in extra)) headers['x-or-csrf'] = '1';
    let payload: BodyInit | undefined;
    if (body instanceof FormData) payload = body;
    else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const ctx = new Ctx();
    const res = await app.fetch(
      new Request(`http://localhost${path}`, { method, headers, body: payload }),
      this.env,
      ctx as any,
    );
    await Promise.all(ctx.promises);
    // Read each Set-Cookie separately: a response may clear one cookie while setting the session.
    const session = res.headers.getSetCookie().find((c) => c.startsWith('or_session='));
    if (session) {
      const m = session.match(/^or_session=([^;]*)/);
      this.cookie = m?.[1] && !/Max-Age=0/i.test(session) ? `or_session=${m[1]}` : '';
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json, headers: res.headers };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown) => this.req('POST', p, b ?? {});
  put = (p: string, b?: unknown) => this.req('PUT', p, b ?? {});
  patch = (p: string, b?: unknown) => this.req('PATCH', p, b ?? {});
  del = (p: string) => this.req('DELETE', p);
}

export async function signup(env: Env, email: string, name = 'Test User', password = 'Password1234') {
  const c = new Client(env);
  const r = await c.post('/api/auth/signup', { name, email, password, accept_terms: true });
  if (r.status !== 201) throw new Error(`signup failed ${r.status} ${JSON.stringify(r.json)}`);
  return c;
}

export function mockFetch(
  routes: Array<[RegExp, (req: Request) => Response | Promise<Response>]>,
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input as any, init);
    for (const [re, h] of routes) if (re.test(req.url)) return h(req);
    return new Response('not mocked', { status: 404 });
  }) as typeof fetch;
}

export const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { 'content-type': 'application/json' } });

/**
 * Ends the person's free trial, and puts them on a plan when one is given. "small" has tight limits, to test limits
 * with: one career profile, 1 CV, 5 exports, 3 documents, 10 tracked, weekly alerts, no AI, Word, tailoring or letters.
 */
export async function endTrial(env: Env, c: Client, plan?: 'small' | 'basic' | 'pro' | 'elite') {
  const id = (await c.get('/api/auth/me')).json.user.id as string;
  const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
  const small = {
    profile_types: ['career'],
    max_profiles: 1,
    max_cvs: 1,
    cv_exports_per_month: 5,
    docx_export: false,
    cv_tailoring: false,
    cover_letters: false,
    max_tracked: 10,
    alert_frequencies: ['weekly'],
    max_documents: 3,
    ai_requests_per_month: 0,
  };
  await env.DB.batch([
    env.DB.prepare(
      "INSERT OR IGNORE INTO system_config (key, value, updated_at) VALUES ('trial.from', ?, '')",
    ).bind(JSON.stringify(day(-60))),
    env.DB.prepare('UPDATE users SET created_at = ? WHERE id = ?').bind(day(-60), id),
    env.DB.prepare(
      "INSERT OR IGNORE INTO plans (id, code, name, price_ugx, price_minor, currency, entitlements, active, sort, updated_at) VALUES ('plan_small', 'small', 'Small', 0, 500, 'USD', ?, 0, 0, '')",
    ).bind(JSON.stringify(small)),
    ...(plan
      ? [
          env.DB.prepare(
            "INSERT INTO subscriptions (id, user_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES (?, ?, ?, 'active', ?, ?, ?, ?)",
          ).bind(crypto.randomUUID(), id, `plan_${plan}`, day(-1), day(29), day(-1), day(-1)),
        ]
      : []),
  ]);
  return id;
}
