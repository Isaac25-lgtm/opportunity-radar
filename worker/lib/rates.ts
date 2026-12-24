import { CURRENCIES, type Rates } from '../../shared/currency';
import type { Env } from '../env';
import { safeFetch } from './url';
import { log, nowIso } from './util';

/** Public-domain (CC0) daily rates, no key and no request limit. The second address is the project's own mirror. */
const FEEDS = [
  'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.min.json',
  'https://latest.currency-api.pages.dev/v1/currencies/usd.min.json',
];
const REFRESH_MS = 20 * 3600_000;
const KEEP_MS = 3600_000;
/** Older than this, a converted amount would mislead: we show the original currency only. */
const TOO_OLD_MS = 14 * 86400_000;

const current = (asOf: string, now: number) => {
  const age = now - Date.parse(asOf);
  return age < TOO_OLD_MS && age > -2 * 86400_000;
};

type Known = { rates: Rates; as_of: string };
let cached: { at: number; value: Known | null } | null = null;

/** Rates from the database, kept in memory for an hour. Null before the first download or when too old. */
export async function loadRates(env: Env, now = Date.now()): Promise<Known | null> {
  if (cached && now - cached.at < KEEP_MS && now >= cached.at) return cached.value;
  const row = await env.DB.prepare('SELECT as_of, rates, fetched_at FROM exchange_rates WHERE id = 1')
    .first<{ as_of: string; rates: string; fetched_at: string }>()
    .catch(() => null);
  // The day the rates are for, not the day we downloaded them: a feed can stop moving and still answer.
  const fresh = row && current(row.as_of, now);
  const value = fresh ? { rates: JSON.parse(row.rates) as Rates, as_of: row.as_of } : null;
  // Nothing yet: look again on the next request.
  cached = value ? { at: now, value } : null;
  return value;
}

/** What `loadRates` found last. For code that compares amounts and cannot wait for the database. */
export const knownRates = (): Rates | null => cached?.value?.rates ?? null;
/** For tests: set or clear what is in memory. */
export const forgetRates = () => {
  cached = null;
};
export const rememberRates = (rates: Rates) => {
  cached = { at: Date.now(), value: { rates, as_of: nowIso().slice(0, 10) } };
};

/** Keep only the currencies we show, and refuse a file that looks wrong. */
export function readFeed(text: string, now = Date.now()): Known | null {
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    return null;
  }
  const rates: Rates = { USD: 1 };
  for (const c of CURRENCIES) {
    const v = Number(j?.usd?.[c.toLowerCase()]);
    if (c !== 'USD' && Number.isFinite(v) && v > 0) rates[c] = v;
  }
  const ok =
    /^\d{4}-\d{2}-\d{2}$/.test(String(j?.date)) &&
    current(String(j.date), now) &&
    Object.keys(rates).length >= CURRENCIES.length * 0.8 &&
    rates.EUR > 0.4 &&
    rates.EUR < 2 &&
    rates.GBP > 0.3 &&
    rates.GBP < 2;
  return ok ? { rates, as_of: String(j.date) } : null;
}

/** Scheduler step: download the rates once a day. A failure keeps yesterday's. */
export async function refreshRates(env: Env, now = new Date(), fetcher?: typeof fetch) {
  const row = await env.DB.prepare('SELECT fetched_at FROM exchange_rates WHERE id = 1').first<{
    fetched_at: string;
  }>();
  if (row && now.getTime() - Date.parse(row.fetched_at) < REFRESH_MS) return { skipped: true };
  for (const url of FEEDS) {
    try {
      const res = await safeFetch(url, { fetcher, timeoutMs: 15000, maxBytes: 200_000 });
      const got = res.status === 200 ? readFeed(res.text, now.getTime()) : null;
      if (!got) continue;
      await env.DB.prepare(
        `INSERT INTO exchange_rates (id, as_of, rates, fetched_at) VALUES (1, ?1, ?2, ?3)
         ON CONFLICT(id) DO UPDATE SET as_of = ?1, rates = ?2, fetched_at = ?3`,
      )
        .bind(got.as_of, JSON.stringify(got.rates), nowIso(now))
        .run();
      cached = null;
      return { as_of: got.as_of, currencies: Object.keys(got.rates).length };
    } catch (e) {
      log('warn', 'rates.failed', {
        host: new URL(url).host,
        error: String((e as Error).message ?? e).slice(0, 120),
      });
    }
  }
  return { failed: true };
}
