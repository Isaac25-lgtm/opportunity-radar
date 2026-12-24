import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENCIES } from '../../shared/currency';
import { forgetRates, loadRates, refreshRates } from '../../worker/lib/rates';
import { Client, createEnv, signup, type TestEnv } from './helpers';

let env: TestEnv;
beforeAll(async () => {
  env = await createEnv();
});
afterAll(async () => env.__dispose());
beforeEach(() => forgetRates());

const NOW = new Date();
const feed = (over: Record<string, number> = {}, date = '2026-12-24') =>
  JSON.stringify({
    date,
    usd: {
      ...Object.fromEntries(CURRENCIES.map((c) => [c.toLowerCase(), 10])),
      eur: 0.86,
      gbp: 0.75,
      ugx: 3700,
      btc: 0.00001,
      ...over,
    },
  });
const from = (country: string) => ({ 'cf-ipcountry': country });
const money = async (c: Client, country = '') =>
  (await c.req('GET', '/api/public/money', undefined, from(country))).json;

describe('amounts in the person’s own currency', () => {
  it('shows dollars until rates are known, and ignores a file that looks wrong', async () => {
    const c = new Client(env);
    expect(await money(c, 'UG')).toMatchObject({ currency: 'USD', as_of: null, rates: { USD: 1 } });
    const bad = vi.fn(async () => new Response(feed({ eur: 86 })));
    expect(await refreshRates(env, NOW, bad as any)).toEqual({ failed: true });
    expect(bad).toHaveBeenCalledTimes(2);
    expect(await loadRates(env)).toBeNull();
  });

  it('downloads once a day, from the second address when the first fails', async () => {
    let n = 0;
    const f = vi.fn(async () => (n++ ? new Response(feed()) : new Response('no', { status: 503 })));
    expect(await refreshRates(env, NOW, f as any)).toMatchObject({ as_of: '2026-12-24' });
    expect(await refreshRates(env, NOW, f as any)).toEqual({ skipped: true });
    expect(f).toHaveBeenCalledTimes(2);
    const known = await loadRates(env);
    expect(known?.rates.UGX).toBe(3700);
    expect(known?.rates).not.toHaveProperty('BTC');
  });

  it('follows the country of the visit', async () => {
    const c = new Client(env);
    expect(await money(c, 'UG')).toMatchObject({ currency: 'UGX', source: 'visit', country: 'Uganda' });
    expect(await money(c, 'FR')).toMatchObject({ currency: 'EUR', country: 'France' });
    // Unknown and Tor.
    for (const x of ['', 'XX', 'T1'])
      expect(await money(c, x)).toMatchObject({ currency: 'USD', source: 'default' });
  });

  it('puts the profile’s country before the visit, and the person’s choice before both', async () => {
    const c = await signup(env, 'currency@example.test');
    expect(await money(c, 'FR')).toMatchObject({ currency: 'EUR', source: 'visit' });
    await c.put('/api/profiles/career', { data: { country: 'Uganda' } });
    expect(await money(c, 'FR')).toMatchObject({ currency: 'UGX', source: 'profile', country: 'Uganda' });
    expect((await c.patch('/api/auth/me', { currency: 'GBP' })).status).toBe(200);
    expect(await money(c, 'FR')).toMatchObject({ currency: 'GBP', automatic: 'UGX', source: 'chosen' });
    // Saving something else keeps the choice.
    await c.patch('/api/auth/me', { name: 'New Name' });
    expect(await money(c, 'FR')).toMatchObject({ currency: 'GBP' });
    expect((await c.patch('/api/auth/me', { currency: 'BTC' })).status).toBe(400);
    await c.patch('/api/auth/me', { currency: null });
    expect(await money(c, 'FR')).toMatchObject({ currency: 'UGX', source: 'profile' });
  });

  it('stops converting when the rates are too old', async () => {
    await env.DB.prepare("UPDATE exchange_rates SET fetched_at = '2026-01-01T00:00:00.000Z'").run();
    expect(await money(new Client(env), 'UG')).toMatchObject({ currency: 'USD', as_of: null });
  });
});
