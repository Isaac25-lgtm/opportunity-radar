import type { Env } from '../env';
import { parseJson } from './util';

const HOUR = 3600_000;

/**
 * For uptime monitors. `ok` is false (HTTP 503) when the service does not do its job: the database is down, the
 * 15-minute schedule stopped, or no source could be read for a day. `problems` also lists what is wrong but
 * leaves the site usable; a monitor can look for `"problems":[]`. Counts only, nothing about people.
 */
export async function health(env: Env, now = Date.now()) {
  const at = (ms: number) => new Date(now - ms).toISOString();
  const base = { environment: env.ENVIRONMENT, time: at(0) };
  const r = await env.DB.prepare(
    `SELECT (SELECT value FROM system_config WHERE key = 'tick.last') AS tick,
            (SELECT as_of FROM exchange_rates WHERE id = 1) AS rates_as_of,
            (SELECT MAX(last_success_at) FROM sources WHERE enabled = 1 AND connector != 'manual') AS last_read,
            (SELECT COUNT(*) FROM sources WHERE enabled = 1 AND connector != 'manual') AS sources,
            (SELECT COUNT(*) FROM sources WHERE enabled = 1 AND connector != 'manual'
               AND (consecutive_failures >= 2 OR (last_attempt_at IS NOT NULL AND COALESCE(last_success_at, '') < ?1))) AS failing,
            (SELECT COUNT(*) FROM notification_deliveries WHERE status = 'pending' AND send_after < ?2) AS emails_late,
            (SELECT COUNT(*) FROM payments WHERE status = 'pending' AND status_detail LIKE '%manual review%') AS payments_to_review,
            (SELECT COUNT(*) FROM file_deletions WHERE created_at < ?3) AS files_late`,
  )
    .bind(at(36 * HOUR), at(2 * HOUR), at(6 * HOUR))
    .first<Record<string, any>>()
    .catch(() => null);
  if (!r) return { ok: false, problems: ['database'], database: false, ...base };

  const tick = parseJson<{ at: string; failed: string[] } | null>(r.tick, null);
  // Never having run is not "fine so far": a new installation is ready after its first run and first reading.
  const late = !tick || now - Date.parse(tick.at) > 50 * 60_000;
  const unread = r.sources > 0 && (!r.last_read || r.last_read < at(24 * HOUR));
  const checks: Array<[string, boolean]> = [
    [tick ? 'schedule stopped' : 'schedule has not run yet', late],
    [r.last_read ? 'no source read for a day' : 'no source read yet', unread],
    ['steps failing', !!tick?.failed.length],
    ['sources failing', r.failing > 0],
    ['exchange rates old', !!r.rates_as_of && now - Date.parse(r.rates_as_of) > 96 * HOUR],
    ['emails waiting', r.emails_late > 0],
    ['payments to review', r.payments_to_review > 0],
    ['files waiting to be removed', r.files_late > 0],
  ];
  return {
    ok: !late && !unread,
    problems: checks.filter(([, bad]) => bad).map(([name]) => name),
    database: true,
    schedule: tick ? { last_run: tick.at, on_time: !late, failed_steps: tick.failed.length } : null,
    sources: { total: r.sources, failing: r.failing, last_read: r.last_read },
    exchange_rates: r.rates_as_of,
    ...base,
  };
}
