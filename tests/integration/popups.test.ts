import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { sendPopUps } from '../../worker/domain/popups';
import { encryptPush, fromB64url, isPushEndpoint, toB64url } from '../../worker/lib/webPush';
import { createEnv, signup, type TestEnv } from './helpers';

let env: TestEnv;
beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => env.__dispose());

const utf8 = new TextEncoder();
const ec = { name: 'ECDH', namedCurve: 'P-256' };

/** A pretend browser: makes real keys and can read the pop-ups sent to it. */
async function browser(id: string) {
  const pair = (await crypto.subtle.generateKey(ec, true, ['deriveBits'])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const hkdf = async (salt: Uint8Array, key: Uint8Array, info: Uint8Array, n: number) =>
    new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'HKDF', hash: 'SHA-256', salt, info } as any,
        await crypto.subtle.importKey('raw', key as any, 'HKDF', false, ['deriveBits']),
        n * 8,
      ),
    );
  return {
    device: {
      endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
      keys: { p256dh: toB64url(pub), auth: toB64url(auth) },
    },
    async read(body: Uint8Array) {
      const salt = body.slice(0, 16);
      const theirs = body.slice(21, 86);
      const from = await crypto.subtle.importKey('raw', theirs, ec, false, []);
      const shared = new Uint8Array(
        await crypto.subtle.deriveBits({ name: 'ECDH', public: from }, pair.privateKey, 256),
      );
      const info = new Uint8Array([...utf8.encode('WebPush: info\0'), ...pub, ...theirs]);
      const secret = await hkdf(auth, shared, info, 32);
      const key = await hkdf(salt, secret, utf8.encode('Content-Encoding: aes128gcm\0'), 16);
      const iv = await hkdf(salt, secret, utf8.encode('Content-Encoding: nonce\0'), 12);
      const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
      const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aes, body.slice(86)));
      return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
    },
  };
}

/** Stands in for the browser maker's push service. */
function service(status = 201) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: Uint8Array }> = [];
  const f = (async (url: string, init: any) => {
    calls.push({ url: String(url), headers: init.headers, body: init.body });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  return { calls, f };
}

const notify = (user: string, kind: string, title: string, at: string) =>
  env.DB.prepare(
    "INSERT INTO notifications (id, user_id, kind, title, body, link, dedupe_key, created_at) VALUES (?1, ?2, ?3, ?4, 'Details', '/app/tracker', ?1, ?5)",
  )
    .bind(`n_${user}_${title}`, user, kind, title, at)
    .run();
const userId = async (email: string) =>
  (await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first<{ id: string }>())!.id;

async function withDevice(email: string) {
  const c = await signup(env, email);
  const b = await browser(email.split('@')[0]);
  const s = service();
  vi.stubGlobal('fetch', s.f);
  const r = await c.post('/api/notifications/push', b.device);
  vi.unstubAllGlobals();
  expect(r.status).toBe(201);
  return { c, b, id: await userId(email), welcome: s.calls };
}
const inMinutes = (m: number) => new Date(Date.now() + m * 60_000);

describe('device pop-ups', () => {
  it('encrypts exactly as the published example (RFC 8291, section 5)', async () => {
    const pub = 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8';
    const raw = fromB64url(pub);
    const jwk = {
      kty: 'EC',
      crv: 'P-256',
      x: toB64url(raw.slice(1, 33)),
      y: toB64url(raw.slice(33)),
    };
    const keys = {
      publicKey: await crypto.subtle.importKey('jwk', jwk, ec, true, []),
      privateKey: await crypto.subtle.importKey(
        'jwk',
        { ...jwk, d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' },
        ec,
        true,
        ['deriveBits'],
      ),
    };
    const out = await encryptPush(
      {
        p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
        auth: 'BTBZMqHH6r4Tts7J_aSIgg',
      },
      'When I grow up, I want to be a watermelon',
      { salt: fromB64url('DGv6ra1nlYgDCS1FRnbzlw'), keys },
    );
    expect(toB64url(out)).toBe(
      'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
    );
  });

  it('only ever calls real push services', async () => {
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushEndpoint('https://web.push.apple.com/x')).toBe(true);
    for (const bad of [
      'http://fcm.googleapis.com/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evilpush.apple.com.example/x',
      'https://fcm.googleapis.com:8443/x',
      'https://127.0.0.1/x',
      'nonsense',
    ])
      expect(isPushEndpoint(bad), bad).toBe(false);
    const c = await signup(env, 'pop-bad@example.test');
    const { device } = await browser('bad');
    const r = await c.post('/api/notifications/push', { ...device, endpoint: 'https://example.com/hook' });
    expect(r.status).toBe(400);
  });

  it('confirms on the device, signed with our key', async () => {
    const { b, c, welcome } = await withDevice('pop-one@example.test');
    expect(welcome).toHaveLength(1);
    expect(await b.read(welcome[0].body)).toMatchObject({ title: 'Pop-ups are on' });
    const { public_key } = (await c.get('/api/notifications/push')).json;
    const [, token, k] = /^vapid t=([^,]+), k=(.+)$/.exec(welcome[0].headers.Authorization)!;
    expect(k).toBe(public_key);
    const [h, p, sig] = token.split('.');
    const verify = await crypto.subtle.importKey(
      'raw',
      fromB64url(public_key),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    const good = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      verify,
      fromB64url(sig),
      utf8.encode(`${h}.${p}`),
    );
    expect(good).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(fromB64url(p))).aud).toBe('https://fcm.googleapis.com');
  });

  it('sends a deadline once; matches wait for the weekly alert on Free', async () => {
    const { b, id } = await withDevice('pop-two@example.test');
    await notify(id, 'deadline', 'Last day to apply: Grant', inMinutes(1).toISOString());
    await notify(id, 'new_match', '80% match: Analyst', inMinutes(1).toISOString());
    const s = service();
    await sendPopUps(env, inMinutes(2), 25, s.f);
    expect(s.calls).toHaveLength(1);
    expect(await b.read(s.calls[0].body)).toMatchObject({
      title: 'Last day to apply: Grant',
      url: '/app/tracker',
    });
    await sendPopUps(env, inMinutes(17), 25, s.f);
    expect(s.calls).toHaveLength(1);
    await sendPopUps(env, inMinutes(7 * 24 * 60), 25, s.f);
    expect(s.calls).toHaveLength(2);
    expect(await b.read(s.calls[1].body)).toMatchObject({ title: '80% match: Analyst' });
  });

  it('leaves out kinds switched off and listings closed while the pop-up waited', async () => {
    const { id } = await withDevice('pop-off@example.test');
    const at = inMinutes(1).toISOString();
    await env.DB.prepare(
      "INSERT INTO opportunities (id, canonical_key, category, title, organization, source_url, status, first_seen_at, last_seen_at, last_checked_at, created_at, updated_at) VALUES ('gone', 'gone', 'job', 'Gone', 'Org', 'https://example.org', 'cancelled', ?1, ?1, ?1, ?1, ?1)",
    )
      .bind(at)
      .run();
    await notify(id, 'follow_up', 'Follow up: X', at);
    await notify(id, 'deadline', 'Last day to apply: Gone', at);
    await env.DB.prepare(
      "UPDATE notifications SET opportunity_id = 'gone' WHERE user_id = ? AND kind = 'deadline'",
    )
      .bind(id)
      .run();
    const only = (categories: string) =>
      env.DB.prepare(
        "INSERT OR REPLACE INTO notification_prefs (user_id, frequency, categories, updated_at) VALUES (?, 'instant', ?, '')",
      )
        .bind(id, categories)
        .run();
    await only('["deadline"]');
    const s = service();
    await sendPopUps(env, inMinutes(2), 25, s.f);
    expect(s.calls).toHaveLength(0);
    await only('["deadline","follow_up"]');
    await sendPopUps(env, inMinutes(3), 25, s.f);
    expect(s.calls).toHaveLength(1);
  });

  it('keeps daily matches for the daily alert even when a deadline pops up earlier', async () => {
    const { b, id } = await withDevice('pop-daily@example.test');
    const at = (m: number) => inMinutes(m).toISOString();
    await env.DB.prepare(
      "INSERT INTO subscriptions (id, user_id, plan_id, status, current_period_start, current_period_end, created_at, updated_at) VALUES ('sub_daily', ?1, 'plan_basic', 'active', ?2, ?3, ?2, ?2)",
    )
      .bind(id, at(-10), at(30 * 24 * 60))
      .run();
    await env.DB.prepare('DELETE FROM notification_prefs WHERE user_id = ?').bind(id).run();
    await env.DB.prepare(
      "INSERT INTO notification_prefs (user_id, frequency, categories, updated_at) VALUES (?, 'daily', ?, ?)",
    )
      .bind(id, '["new_match","deadline"]', at(0))
      .run();
    await notify(id, 'deadline', 'Closes today', at(1));
    await notify(id, 'new_match', '90% match: Engineer', at(1));
    const s = service();
    await sendPopUps(env, inMinutes(2), 25, s.f);
    expect(await b.read(s.calls[0].body)).toMatchObject({ title: 'Closes today' });
    await sendPopUps(env, inMinutes(24 * 60), 25, s.f);
    expect(s.calls).toHaveLength(2);
    expect(await b.read(s.calls[1].body)).toMatchObject({ title: '90% match: Engineer' });
  });

  it('keeps quiet hours, tries again after a failure and forgets a browser that is gone', async () => {
    const { c, id } = await withDevice('pop-three@example.test');
    const prefs = {
      email_enabled: true,
      in_app_enabled: true,
      frequency: 'weekly',
      categories: ['deadline'],
      min_score: 60,
    };
    const at = inMinutes(2);
    const hour = Number(
      new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: 'UTC' }).format(at),
    );
    await env.DB.prepare("UPDATE users SET timezone = 'UTC' WHERE id = ?").bind(id).run();
    const quiet = { quiet_start: hour, quiet_end: (hour + 1) % 24 };
    expect((await c.put('/api/notifications/prefs', { ...prefs, ...quiet })).status).toBe(200);
    await notify(id, 'deadline', 'Closes soon', inMinutes(1).toISOString());
    const ok = service();
    await sendPopUps(env, at, 25, ok.f);
    expect(ok.calls).toHaveLength(0);
    await c.put('/api/notifications/prefs', { ...prefs, quiet_start: null, quiet_end: null });
    await sendPopUps(env, inMinutes(3), 25, service(500).f);
    await sendPopUps(env, inMinutes(18), 25, ok.f);
    expect(ok.calls).toHaveLength(1);
    await notify(id, 'deadline', 'Another', inMinutes(30).toISOString());
    expect((await sendPopUps(env, inMinutes(31), 25, service(410).f)).removed).toBe(1);
    await sendPopUps(env, inMinutes(46), 25, ok.f);
    expect(ok.calls).toHaveLength(1);
  });

  it('a shared browser shows alerts only to whoever switched it on last', async () => {
    const first = await withDevice('pop-four@example.test');
    const c = await signup(env, 'pop-five@example.test');
    vi.stubGlobal('fetch', service().f);
    await c.post('/api/notifications/push', first.b.device);
    vi.unstubAllGlobals();
    await notify(first.id, 'deadline', 'Private', inMinutes(1).toISOString());
    const s = service();
    await sendPopUps(env, inMinutes(2), 25, s.f);
    expect(s.calls).toHaveLength(0);
    const owned = async () =>
      (await env.DB.prepare('SELECT COUNT(*) n FROM push_subscriptions WHERE endpoint = ?')
        .bind(first.b.device.endpoint)
        .first<{ n: number }>())!.n;
    await first.c.post('/api/notifications/push/remove', { endpoint: first.b.device.endpoint });
    expect(await owned()).toBe(1); // not theirs to remove any more
    await c.post('/api/notifications/push/remove', { endpoint: first.b.device.endpoint });
    expect(await owned()).toBe(0);
  });
});

describe('pop-up cards in the app', () => {
  it('lists only what is new and unread, for the signed-in person', async () => {
    const c = await signup(env, 'pop-cards@example.test');
    const id = await userId('pop-cards@example.test');
    const from = inMinutes(0).toISOString();
    for (let i = 1; i <= 5; i++) await notify(id, 'new_match', `M${i}`, inMinutes(i).toISOString());
    const r = (await c.get(`/api/notifications/new?after=${from}`)).json;
    expect([r.total, r.notifications.map((n: any) => n.title)]).toEqual([5, ['M5', 'M4', 'M3']]);
    expect((await c.get(`/api/notifications/new?after=${r.latest}`)).json.total).toBe(0);
    await c.post('/api/notifications/read-all');
    expect((await c.get(`/api/notifications/new?after=${from}`)).json.total).toBe(0);
    expect((await c.get('/api/notifications/new?after=x')).status).toBe(400);
  });
});
