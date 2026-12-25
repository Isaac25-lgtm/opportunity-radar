import { MEMBER } from '../../lib/trial';
import { toZonedInput } from '../../../shared/zoned';
import type { Env } from '../../env';
import { requirementsSchema } from '../../../shared/schemas';
import { summarize } from '../../lib/sanitize';
import { getConfig, WANTS } from '../../lib/store';
import { FetchError } from '../../lib/url';
import { addMinutes, log, newId, nowIso, parseJson } from '../../lib/util';
import { norm } from '../matching/common';
import { CONNECTORS } from './connectors';
import { VERIFICATION_RANK, canonicalKey, contentHash, validItem } from './normalize';
import type { NormalizedItem, SourceRow } from './types';

const LOCK = 'ingestion';
const LOCK_HOURS = 3;

/* ======================= Locking ======================= */
async function acquireLock(env: Env, holder: string, now: Date): Promise<boolean> {
  const exp = new Date(now.getTime() + LOCK_HOURS * 3600_000).toISOString();
  const r = await env.DB.prepare(
    `INSERT INTO scheduler_locks (name, holder, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(name) DO UPDATE SET holder = excluded.holder, expires_at = excluded.expires_at
     WHERE scheduler_locks.expires_at < ?`,
  )
    .bind(LOCK, holder, exp, nowIso(now))
    .run();
  return (r.meta.changes ?? 0) > 0;
}
async function releaseLock(env: Env, holder: string) {
  await env.DB.prepare('DELETE FROM scheduler_locks WHERE name = ? AND holder = ?').bind(LOCK, holder).run();
}

/* ======================= Runs ======================= */
export type StartRunResult = { started: boolean; runId: string | null; reason?: string; tasks: number };

export async function startRun(
  env: Env,
  trigger: 'cron' | 'admin' | 'test',
  opts: { actorId?: string | null; sourceIds?: string[]; idempotencyKey?: string; now?: Date } = {},
): Promise<StartRunResult> {
  const now = opts.now ?? new Date();
  const runId = newId('run');
  const key = opts.idempotencyKey ?? `${trigger}:${runId}`;
  const dup = await env.DB.prepare('SELECT id FROM ingestion_runs WHERE idempotency_key = ?')
    .bind(key)
    .first<{ id: string }>();
  if (dup) return { started: false, runId: dup.id, reason: 'duplicate_trigger', tasks: 0 };
  if (!(await acquireLock(env, runId, now))) {
    const active = await env.DB.prepare(
      "SELECT id FROM ingestion_runs WHERE status = 'running' ORDER BY started_at DESC LIMIT 1",
    ).first<{ id: string }>();
    return { started: false, runId: active?.id ?? null, reason: 'run_in_progress', tasks: 0 };
  }
  let sql = "SELECT id FROM sources WHERE enabled = 1 AND connector != 'manual'";
  const binds: string[] = [];
  if (opts.sourceIds?.length) {
    sql = `SELECT id FROM sources WHERE connector != 'manual' AND id IN (${opts.sourceIds.map(() => '?').join(',')})`;
    binds.push(...opts.sourceIds);
  }
  const sources = (
    await env.DB.prepare(sql)
      .bind(...binds)
      .all<{ id: string }>()
  ).results;
  const ts = nowIso(now);
  try {
    await env.DB.prepare(
      `INSERT INTO ingestion_runs (id, trigger, status, idempotency_key, created_by, started_at, sources_total)
       VALUES (?, ?, 'running', ?, ?, ?, ?)`,
    )
      .bind(runId, trigger, key, opts.actorId ?? null, ts, sources.length)
      .run();
  } catch (e) {
    await releaseLock(env, runId);
    if (/UNIQUE/i.test(String(e)))
      return { started: false, runId: null, reason: 'duplicate_trigger', tasks: 0 };
    throw e;
  }
  if (sources.length) {
    await env.DB.batch(
      sources.map((s) =>
        env.DB.prepare(
          `INSERT INTO ingestion_tasks (id, run_id, source_id, status, attempts, max_attempts, next_attempt_at, created_at, updated_at)
           VALUES (?, ?, ?, 'pending', 0, 3, ?, ?, ?)`,
        ).bind(newId('tsk'), runId, s.id, ts, ts, ts),
      ),
    );
  }
  log('info', 'ingestion.run_started', { runId, trigger, sources: sources.length });
  if (!sources.length) await finalizeRunIfDone(env, runId, now);
  return { started: true, runId, tasks: sources.length };
}

/**
 * Called on every cron tick. Starts a full run when the configured interval has elapsed since the last
 * scheduled one (an administrator re-running a single source does not postpone the others). In between,
 * a source that has just been added is checked straight away instead of waiting for the next full run.
 */
export async function maybeStartScheduledRun(env: Env, now = new Date()): Promise<StartRunResult | null> {
  const hours = Math.max(1, Math.min(48, Number(await getConfig(env, 'ingestion.interval_hours', 6)) || 6));
  const last = await env.DB.prepare(
    `SELECT started_at FROM ingestion_runs
     WHERE status != 'skipped' AND idempotency_key LIKE 'cron:%' ORDER BY started_at DESC LIMIT 1`,
  ).first<{ started_at: string }>();
  const due = !last || now.getTime() - Date.parse(last.started_at) >= hours * 3600_000 - 5 * 60_000;
  if (!due) {
    const fresh = (
      await env.DB.prepare(
        `SELECT id FROM sources WHERE enabled = 1 AND connector != 'manual' AND last_attempt_at IS NULL LIMIT 50`,
      ).all<{ id: string }>()
    ).results;
    if (!fresh.length) return null;
    return startRun(env, 'cron', {
      idempotencyKey: `new-sources:${now.toISOString()}`, // not "cron:", so it never delays the full run
      sourceIds: fresh.map((s) => s.id),
      now,
    });
  }
  const slot = Math.floor(now.getTime() / (hours * 3600_000));
  return startRun(env, 'cron', { idempotencyKey: `cron:${hours}h:${slot}`, now });
}

/* ======================= Task queue ======================= */
export async function drainTasks(env: Env, opts: { max?: number; now?: Date; fetcher?: typeof fetch } = {}) {
  const now = opts.now ?? new Date();
  const max =
    opts.max ??
    Math.max(1, Math.min(10, Number(await getConfig(env, 'ingestion.max_tasks_per_tick', 3)) || 3));
  const ts = nowIso(now);
  const candidates = (
    await env.DB.prepare(
      `SELECT id FROM ingestion_tasks
       WHERE (status = 'pending' AND next_attempt_at <= ?) OR (status = 'running' AND lease_until < ?)
       ORDER BY next_attempt_at LIMIT ?`,
    )
      .bind(ts, ts, max)
      .all<{ id: string }>()
  ).results;
  const processed: string[] = [];
  for (const c of candidates) {
    const lease = addMinutes(now, 10).toISOString();
    const claim = await env.DB.prepare(
      `UPDATE ingestion_tasks SET status = 'running', lease_until = ?, attempts = attempts + 1, updated_at = ?
       WHERE id = ? AND ((status = 'pending' AND next_attempt_at <= ?) OR (status = 'running' AND lease_until < ?))`,
    )
      .bind(lease, ts, c.id, ts, ts)
      .run();
    if ((claim.meta.changes ?? 0) === 0) continue; // another invocation claimed it
    await processTask(env, c.id, now, opts.fetcher);
    processed.push(c.id);
  }
  return processed;
}

async function processTask(env: Env, taskId: string, now: Date, fetcher?: typeof fetch) {
  const task = await env.DB.prepare('SELECT * FROM ingestion_tasks WHERE id = ?').bind(taskId).first<any>();
  const source = await env.DB.prepare('SELECT * FROM sources WHERE id = ?')
    .bind(task.source_id)
    .first<SourceRow>();
  const ts = nowIso(now);
  if (!source) {
    await env.DB.prepare(
      "UPDATE ingestion_tasks SET status = 'dead', last_error = 'source deleted', updated_at = ? WHERE id = ?",
    )
      .bind(ts, taskId)
      .run();
    return finalizeRunIfDone(env, task.run_id, now);
  }
  await env.DB.prepare('UPDATE sources SET last_attempt_at = ? WHERE id = ?').bind(ts, source.id).run();
  const connector = CONNECTORS[source.connector];
  try {
    if (!connector) throw new FetchError(`Unknown connector "${source.connector}"`, undefined, false);
    const config = parseJson<Record<string, any>>(source.config, {});
    const result = await connector.fetch(source, config, { env, fetcher, now });
    const stats = await upsertItems(env, source, result.items, task.run_id, now, result.still_listed);
    // Only listings that were current when this reading starts, so no change can have slipped in between. Counted for each
    // listing, because the visit before may itself have had a gap.
    if (result.read_back_to)
      await env.DB.prepare(
        "UPDATE opportunities SET last_checked_at = ? WHERE source_id = ? AND status = 'open' AND deadline_at > ? AND last_checked_at >= ?",
      )
        .bind(ts, source.id, ts, result.read_back_to)
        .run();
    // An empty list counts: an employer may have closed every vacancy. Not when we could read none of it, though.
    if (result.complete && (result.items.length > 0 || !result.skipped))
      await markMissing(env, source.id, task.run_id, now);
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE ingestion_tasks SET status = 'done', lease_until = NULL, last_error = NULL, items_seen = ?, items_new = ?, items_updated = ?, updated_at = ? WHERE id = ?`,
      ).bind(stats.seen, stats.created, stats.updated, ts, taskId),
      env.DB.prepare(
        `UPDATE sources SET last_success_at = ?, consecutive_failures = 0, last_error = ?, last_item_at = COALESCE(?, last_item_at), updated_at = ? WHERE id = ?`,
      ).bind(
        ts,
        [
          result.unread && `${result.unread} records could not be read: the source failed on them`,
          stats.invalid && `${stats.invalid} skipped (already closed, repeated or incomplete)`,
        ]
          .filter(Boolean)
          .join('; ') || null,
        stats.created ? ts : null,
        ts,
        source.id,
      ),
    ]);
    log('info', 'ingestion.source_done', {
      source: source.slug,
      seen: stats.seen,
      created: stats.created,
      updated: stats.updated,
      skipped: result.skipped,
    });
  } catch (e) {
    const err =
      e instanceof FetchError ? e : new FetchError((e as Error).message ?? String(e), undefined, true);
    const retryable = err.retryable && task.attempts < task.max_attempts;
    const backoffMin = 5 * 2 ** Math.max(0, task.attempts - 1);
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE ingestion_tasks SET status = ?, lease_until = NULL, last_error = ?, next_attempt_at = ?, updated_at = ? WHERE id = ?`,
      ).bind(
        retryable ? 'pending' : 'dead',
        err.message.slice(0, 500),
        addMinutes(now, backoffMin).toISOString(),
        ts,
        taskId,
      ),
      env.DB.prepare(
        `UPDATE sources SET error_count = error_count + 1, consecutive_failures = consecutive_failures + ?, last_error = ?, updated_at = ? WHERE id = ?`,
      ).bind(retryable ? 0 : 1, err.message.slice(0, 500), ts, source.id),
    ]);
    log('warn', 'ingestion.source_failed', {
      source: source.slug,
      error: err.message.slice(0, 200),
      retry: retryable,
    });
  }
  await finalizeRunIfDone(env, task.run_id, now);
}

export async function finalizeRunIfDone(env: Env, runId: string, now = new Date()) {
  const agg = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN status IN ('pending','running') THEN 1 ELSE 0 END) AS open,
       SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS done,
       SUM(CASE WHEN status = 'dead' THEN 1 ELSE 0 END) AS dead,
       COALESCE(SUM(items_seen),0) AS seen, COALESCE(SUM(items_new),0) AS created, COALESCE(SUM(items_updated),0) AS updated
     FROM ingestion_tasks WHERE run_id = ?`,
  )
    .bind(runId)
    .first<any>();
  const open = Number(agg?.open ?? 0);
  const done = Number(agg?.done ?? 0);
  const dead = Number(agg?.dead ?? 0);
  await env.DB.prepare(
    `UPDATE ingestion_runs SET sources_done = ?, sources_failed = ?, items_seen = ?, items_new = ?, items_updated = ? WHERE id = ?`,
  )
    .bind(done, dead, agg?.seen ?? 0, agg?.created ?? 0, agg?.updated ?? 0, runId)
    .run();
  if (open > 0) return false;
  const status = dead === 0 ? 'completed' : done === 0 ? 'failed' : 'completed_with_errors';
  const r = await env.DB.prepare(
    "UPDATE ingestion_runs SET status = ?, finished_at = ? WHERE id = ? AND status = 'running'",
  )
    .bind(status, nowIso(now), runId)
    .run();
  if ((r.meta.changes ?? 0) > 0) {
    await releaseLock(env, runId);
    await expireOpportunities(env, now);
    log('info', 'ingestion.run_finished', { runId, status, done, dead });
  }
  return true;
}

/* ======================= Upsert / dedupe ======================= */
/** New listings stored per source and run; the rest follow on the next runs, so one large source cannot
 * exhaust a run's database budget. */
const MAX_NEW_PER_RUN = 150;

type UpsertStats = { seen: number; created: number; updated: number; invalid: number; changedIds: string[] };

export async function upsertItems(
  env: Env,
  source: SourceRow,
  items: NormalizedItem[],
  runId: string | null,
  now = new Date(),
  stillListed: string[] = [],
): Promise<UpsertStats> {
  const ts = nowIso(now);
  const stats: UpsertStats = { seen: 0, created: 0, updated: 0, invalid: 0, changedIds: [] };
  const existing = new Map<string, { opportunity_id: string; content_hash: string }>();
  const recs = await env.DB.prepare(
    'SELECT external_id, opportunity_id, content_hash FROM source_records WHERE source_id = ?',
  )
    .bind(source.id)
    .all<{ external_id: string; opportunity_id: string; content_hash: string }>();
  for (const r of recs.results) existing.set(r.external_id, r);

  // Known identities for everything new, looked up once instead of once per listing.
  const fresh = items.filter((i) => !validItem(i) && !existing.has(i.external_id));
  const keys = new Map<string, string>();
  for (const i of fresh) keys.set(i.external_id, await canonicalKey(i));
  const byKey = new Map(
    (
      await env.DB.prepare(
        'SELECT canonical_key, id FROM opportunities WHERE canonical_key IN (SELECT value FROM json_each(?))',
      )
        .bind(JSON.stringify([...keys.values()]))
        .all<{ canonical_key: string; id: string }>()
    ).results.map((r) => [r.canonical_key, r.id]),
  );
  // Same organisation and title from a different source. Within one source, separate ids are separate posts.
  const twins = new Map<string, any[]>();
  for (const r of (
    await env.DB.prepare(
      `SELECT o.id, lower(o.organization) || '|' || lower(o.title) AS k, o.country, o.location, o.deadline_at, o.reference_no FROM opportunities o
       WHERE lower(o.organization) || '|' || lower(o.title) IN (SELECT value FROM json_each(?1))
         AND NOT EXISTS (SELECT 1 FROM source_records sr WHERE sr.opportunity_id = o.id AND sr.source_id = ?2)`,
    )
      .bind(
        JSON.stringify([
          ...new Set(fresh.map((i) => `${i.organization.toLowerCase()}|${i.title.toLowerCase()}`)),
        ]),
        source.id,
      )
      .all<any>()
  ).results)
    twins.set(r.k, [...(twins.get(r.k) ?? []), r]);

  const unchanged: string[] = [];
  const unchangedOpp: string[] = [];
  const seenInBatch = new Set<string>();
  for (const item of items) {
    const bad = validItem(item);
    if (bad || seenInBatch.has(item.external_id)) {
      stats.invalid++;
      continue;
    }
    seenInBatch.add(item.external_id);
    stats.seen++;
    const hash = await contentHash(item);
    const rec = existing.get(item.external_id);
    if (rec && rec.content_hash === hash) {
      unchanged.push(item.external_id);
      unchangedOpp.push(rec.opportunity_id);
      continue;
    }
    if (rec) {
      const record = env.DB.prepare(
        'UPDATE source_records SET content_hash = ?, url = ?, last_seen_at = ?, last_run_id = ?, missing_count = 0 WHERE source_id = ? AND external_id = ?',
      ).bind(hash, item.source_url, ts, runId, source.id, item.external_id);
      if (await applyUpdate(env, rec.opportunity_id, source.id, item, hash, now, record)) {
        stats.updated++;
        stats.changedIds.push(rec.opportunity_id);
      }
      continue;
    }
    // A notice first seen after its published deadline has no value to users: record nothing.
    if (item.deadline_at && Date.parse(item.deadline_at) < now.getTime()) {
      stats.seen--;
      stats.invalid++;
      continue;
    }
    // New source record: find an existing canonical opportunity (cross-source dedupe) or create one.
    const key = keys.get(item.external_id)!;
    let oppId = byKey.get(key) ?? findTwin(twins, item);
    // The first we hear of it is that it ended: nothing to show.
    if (!oppId && (item.status_hint === 'cancelled' || item.status_hint === 'closed')) {
      stats.seen--;
      stats.invalid++;
      continue;
    }
    if (oppId) {
      const record = env.DB.prepare(
        `INSERT INTO source_records (id, source_id, external_id, opportunity_id, url, content_hash, first_seen_at, last_seen_at, last_run_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(newId('srec'), source.id, item.external_id, oppId, item.source_url, hash, ts, ts, runId);
      if (await applyUpdate(env, oppId, source.id, item, hash, now, record)) stats.updated++;
      continue;
    }
    if (stats.created >= MAX_NEW_PER_RUN) {
      stats.seen--;
      continue;
    }
    oppId = newId('opp');
    byKey.set(key, oppId);
    const req = requirementsSchema.parse(item.requirements ?? {});
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO opportunities (id, canonical_key, category, title, organization, description, summary, country, countries, location, remote,
           source_id, source_url, application_url, official_url, reference_no, published_at, deadline_at, deadline_tz, deadline_note, status,
           verification, moderation, meta, requirements, requirements_source, content_hash, is_demo, first_seen_at, last_seen_at, last_checked_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      ).bind(
        oppId,
        key,
        item.category,
        item.title,
        item.organization,
        item.description,
        summarize(item.description),
        item.country,
        JSON.stringify(item.countries),
        item.location,
        item.remote,
        source.id,
        item.source_url,
        item.application_url,
        item.official_url,
        item.reference_no,
        item.published_at,
        item.deadline_at,
        item.deadline_tz,
        item.deadline_note,
        'open',
        item.verification,
        JSON.stringify({ ...item.meta, source_version: item.version ?? undefined }),
        JSON.stringify(req),
        item.requirements_source,
        hash,
        ts,
        ts,
        ts,
        ts,
        ts,
      ),
      env.DB.prepare(
        `INSERT INTO source_records (id, source_id, external_id, opportunity_id, url, content_hash, first_seen_at, last_seen_at, last_run_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(newId('srec'), source.id, item.external_id, oppId, item.source_url, hash, ts, ts, runId),
      env.DB.prepare(
        "INSERT INTO opportunity_events (id, opportunity_id, kind, detail, created_at) VALUES (?, ?, 'created', ?, ?)",
      ).bind(
        newId('oev'),
        oppId,
        JSON.stringify({ source: source.slug, verification: item.verification }),
        ts,
      ),
    ]);
    stats.created++;
    stats.changedIds.push(oppId);
  }
  for (const id of new Set(stillListed)) {
    const rec = existing.get(id);
    if (!rec || seenInBatch.has(id)) continue;
    unchanged.push(id);
    unchangedOpp.push(rec.opportunity_id);
  }
  // Bulk-touch unchanged records (bounded parameter lists).
  for (let i = 0; i < unchanged.length; i += 80) {
    const marks = unchanged.slice(i, i + 80).map(() => '?');
    // Seen again and open again belong together.
    await env.DB.batch([
      env.DB.prepare(
        `UPDATE source_records SET last_seen_at = ?, last_run_id = ?, missing_count = 0 WHERE source_id = ? AND external_id IN (${marks.join(',')})`,
      ).bind(ts, runId, source.id, ...unchanged.slice(i, i + 80)),
      env.DB.prepare(
        `UPDATE opportunities SET last_seen_at = ?, last_checked_at = ?,
           status = CASE WHEN status = 'status_uncertain' THEN 'open' ELSE status END
         WHERE id IN (${marks.join(',')})`,
      ).bind(ts, ts, ...unchangedOpp.slice(i, i + 80)),
    ]);
  }
  return stats;
}

/**
 * "Kampala" and "Kampala, Uganda" are one place; "Portland" and "South Portland" are not. The town (what stands before
 * the first comma) has to be the same, and one text may add a district or state. A country alone says nothing.
 */
function samePlace(a: string | null, b: string | null, country: string | null) {
  const land = norm(country);
  const parts = (s: string | null) =>
    (s ?? '')
      .split(/[,;/|()]/)
      .map((p) => norm(p))
      .map((p) => (land && p.endsWith(` ${land}`) ? p.slice(0, -land.length).trim() : p))
      .filter((p) => p && p !== land);
  const [x, y] = [parts(a), parts(b)];
  if (!x.length || !y.length) return true;
  const [small, big] = x.length <= y.length ? [x, y] : [y, x];
  return x[0] === y[0] && small.every((p) => big.includes(p));
}

/** Same organisation, title, country, place and deadline day from another source, with no conflicting reference. */
function findTwin(twins: Map<string, any[]>, item: NormalizedItem): string | undefined {
  return (twins.get(`${item.organization.toLowerCase()}|${item.title.toLowerCase()}`) ?? []).find(
    (r) =>
      norm(r.country) === norm(item.country) &&
      samePlace(r.location, item.location, item.country) &&
      (r.deadline_at ?? '').slice(0, 10) === (item.deadline_at ?? '').slice(0, 10) &&
      !(r.reference_no && item.reference_no && norm(r.reference_no) !== norm(item.reference_no)),
  )?.id;
}

async function applyUpdate(
  env: Env,
  oppId: string,
  sourceId: string,
  item: NormalizedItem,
  hash: string,
  now: Date,
  /** What this source said, written together with its effect so that neither can exist without the other. */
  record: D1PreparedStatement,
): Promise<boolean> {
  const cur = await env.DB.prepare(
    `SELECT o.*, EXISTS (SELECT 1 FROM source_records sr JOIN sources s ON s.id = sr.source_id
       WHERE sr.opportunity_id = o.id AND sr.source_id = o.source_id AND sr.missing_count = 0 AND s.enabled = 1) AS led
     FROM opportunities o WHERE o.id = ?`,
  )
    .bind(oppId)
    .first<any>();
  if (!cur) {
    await record.run();
    return false;
  }
  const ts = nowIso(now);
  const held = parseJson<Record<string, unknown>>(cur.meta, {});
  // An older version read again must not undo a newer one.
  if (cur.source_id === sourceId && item.version && String(held.source_version ?? '') > item.version) {
    await record.run();
    return false;
  }
  const events: Array<[string, Record<string, unknown>]> = [];
  const set: Record<string, unknown> = { last_seen_at: ts, last_checked_at: ts };
  /** Something changed that could make this right for people who were not told before. */
  let news = false;
  let valueChange: [string, string] | null = null;

  // Verification/URLs: only ever upgrade trust; never replace an official URL with an aggregator URL.
  const curRank = VERIFICATION_RANK[cur.verification] ?? 0;
  const newRank = VERIFICATION_RANK[item.verification] ?? 0;
  // One source leads each listing and decides its text, dates and rules. A better one takes over, and so does an
  // equal one when the leader no longer lists it. Anything else only confirms that the listing exists.
  const takesOver = cur.source_id !== sourceId && (newRank > curRank || (newRank === curRank && !cur.led));
  const leads = cur.source_id === sourceId || takesOver;
  if (takesOver) set.source_id = sourceId;
  if (newRank > curRank) {
    set.verification = item.verification;
    events.push(['verified', { from: cur.verification, to: item.verification }]);
  }
  // Addresses follow the leading source. A notice that only says it ended may carry a general one, so it does not
  // replace the addresses of a source that already leads.
  const over = item.status_hint === 'cancelled' || item.status_hint === 'closed';
  if (takesOver || (leads && !over))
    for (const link of ['application_url', 'official_url', 'source_url'] as const)
      if (item[link] && item[link] !== cur[link]) {
        set[link] = item[link];
        if (link !== 'source_url') events.push(['url_changed', { link, from: cur[link], to: item[link] }]);
      }
  // The end of a tender or grant, from its own source or another at least as good. The notice may hold hardly any
  // text, so only the status is taken from it.
  const ended = item.status_hint === 'cancelled' || item.status_hint === 'closed' ? item.status_hint : null;
  if (ended) {
    if (!leads && newRank < curRank) {
      await record.run();
      return false;
    }
    if (
      cur.status !== ended &&
      (ended === 'cancelled' || ['open', 'status_uncertain'].includes(cur.status))
    ) {
      set.status = ended;
      events.push([
        'status_changed',
        { from: cur.status, to: ended, evidence: ended === 'cancelled' ? 'source notice' : 'source status' },
      ]);
    }
    if (leads) {
      set.content_hash = hash;
      set.meta = JSON.stringify({ ...held, source_version: item.version ?? undefined });
    }
  } else if (leads) {
    set.deadline_note = item.deadline_note;
    if ((cur.deadline_at ?? null) !== (item.deadline_at ?? null)) {
      set.deadline_at = item.deadline_at;
      set.deadline_tz = item.deadline_tz;
      events.push(['deadline_changed', { from: cur.deadline_at, to: item.deadline_at }]);
      if (
        (cur.status === 'expired' || cur.status === 'closed') &&
        item.deadline_at &&
        Date.parse(item.deadline_at) > now.getTime()
      ) {
        set.status = 'open';
        events.push(['status_changed', { from: cur.status, to: 'open', reason: 'deadline extended' }]);
        news = true;
      }
    }
    if (cur.status === 'status_uncertain' && !set.status) set.status = 'open';
    if (item.title !== cur.title || item.description !== cur.description) {
      set.title = item.title;
      set.description = item.description;
      set.summary = summarize(item.description);
      if (cur.title !== item.title || cur.content_hash)
        events.push(['amended', { title_changed: cur.title !== item.title }]);
    }
    if (held.opp_status === 'forecasted' && item.meta.opp_status !== 'forecasted') news = true;
    set.meta = JSON.stringify({ ...held, ...item.meta, source_version: item.version ?? undefined });
    if (held.value && item.meta.value && held.value !== item.meta.value) {
      // It may now suit other companies, and no longer suit those who saved it.
      news = true;
      valueChange = [String(held.value), String(item.meta.value)];
      events.push(['amended', { value_from: valueChange[0], value_to: valueChange[1] }]);
    }
    // Where the work is, and who may do it, can change without the text changing. Hand-checked listings are
    // never overwritten; the change is recorded so an administrator can review it.
    const next = JSON.stringify(requirementsSchema.parse(item.requirements ?? {}));
    const rulesChanged = next !== JSON.stringify(requirementsSchema.parse(parseJson(cur.requirements, {})));
    const moved =
      (item.location ?? null) !== (cur.location ?? null) ||
      item.remote !== cur.remote ||
      (item.country ?? null) !== (cur.country ?? null);
    if (cur.requirements_source === 'admin') {
      if (moved || item.description !== cur.description) {
        events.push(['amended', { needs_review: true, moved, rules_changed: rulesChanged }]);
        // Checked against a text that has since changed: no longer a reason to say "you qualify".
        set.meta = JSON.stringify({ ...JSON.parse(String(set.meta)), review_needed: true });
      }
    } else {
      set.requirements = next;
      set.requirements_source = item.requirements_source;
      set.country = item.country;
      set.countries = JSON.stringify(item.countries);
      set.location = item.location;
      set.remote = item.remote;
      // Rules read from unchanged text only differ because our reader improved: not news.
      const textChanged = item.title !== cur.title || item.description !== cur.description;
      if (moved || (rulesChanged && textChanged)) {
        news = true;
        events.push(['amended', { moved, rules_changed: rulesChanged }]);
      }
    }
    set.content_hash = hash;
  }
  if (news) set.alert_at = ts;
  const keys = Object.keys(set);
  const stmts = [
    record,
    env.DB.prepare(
      `UPDATE opportunities SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    ).bind(...keys.map((k) => set[k] as any), ts, oppId),
    ...events.map(([kind, detail]) =>
      env.DB.prepare(
        'INSERT INTO opportunity_events (id, opportunity_id, kind, detail, created_at) VALUES (?, ?, ?, ?, ?)',
      ).bind(newId('oev'), oppId, kind, JSON.stringify(detail), ts),
    ),
  ];
  const statusChange = events.find(([k]) => k === 'status_changed');
  if (statusChange) {
    const to = String(statusChange[1].to);
    if (to === 'cancelled' || to === 'closed') stmts.push(statusNotice(env, oppId, cur.title, to, ts));
  }
  if (valueChange)
    stmts.push(
      tellFollowers(
        env,
        oppId,
        `Contract value changed: ${cur.title.slice(0, 120)}`,
        `The published value moved from ${valueChange[0]} to ${valueChange[1]}.`,
        `value:${oppId}:${valueChange[1]}`,
        ts,
      ),
    );
  if (set.deadline_at !== undefined)
    stmts.push(
      ...deadlineChanged(
        env,
        oppId,
        cur.title,
        { at: cur.deadline_at, tz: cur.deadline_tz },
        { at: item.deadline_at, tz: item.deadline_tz },
        ts,
      ),
    );
  await env.DB.batch(stmts);
  return events.length > 0 || leads;
}

/** One notice to everyone who saved this or is still preparing an application for it. */
function tellFollowers(env: Env, oppId: string, title: string, body: string, key: string, ts: string) {
  return env.DB.prepare(
    `INSERT OR IGNORE INTO notifications (id, user_id, kind, title, body, link, opportunity_id, dedupe_key, created_at)
     SELECT 'ntf_' || lower(hex(randomblob(10))), who.user_id, 'status_change', ?1, ?2, ?3, ?4, ?5, ?6
     FROM (SELECT user_id FROM user_opportunity WHERE opportunity_id = ?4 AND state = 'saved'
           UNION SELECT user_id FROM applications WHERE opportunity_id = ?4 AND deleted_at IS NULL
             AND status IN ('interested','preparing')) who
     LEFT JOIN notification_prefs np ON np.user_id = who.user_id
     WHERE ${WANTS('status_change')} AND ${MEMBER('who.user_id', '?6')}`,
  ).bind(title, body, `/app/opportunities/${oppId}`, oppId, key, ts);
}

type ClosingDate = { at: string | null; tz: string | null };

/**
 * A closing date appeared, moved or went away, whether a source or an administrator changed it. Tells people who saved
 * or track the listing, and moves tracker entries that still use the published date.
 */
export function deadlineChanged(
  env: Env,
  oppId: string,
  title: string,
  before: ClosingDate,
  after: ClosingDate,
  ts: string,
): D1PreparedStatement[] {
  const [from, to] = [before.at ?? null, after.at ?? null];
  if (from === to) return [];
  const t = title.slice(0, 120);
  // The day as the listing page shows it, in the listing's own time zone.
  const local = (d: ClosingDate) => toZonedInput(d.at, d.tz || 'UTC');
  const day = (d: ClosingDate) => local(d).slice(0, 10);
  const time = (d: ClosingDate) => `${local(d).slice(11)} (${d.tz || 'UTC'})`;
  const [head, text] = !to
    ? [
        `Closing date removed: ${t}`,
        `The source no longer gives a closing date (it was ${day(before)}). Check the official notice; your tracker keeps the old date.`,
      ]
    : !from
      ? [`Closing date announced: ${t}`, `This now closes on ${day(after)}.`]
      : [
          `Deadline ${Date.parse(to) > Date.parse(from) ? 'extended' : 'brought forward'}: ${t}`,
          day(before) === day(after)
            ? `The closing time on ${day(after)} moved from ${time(before)} to ${time(after)}.`
            : `The closing date moved from ${day(before)} to ${day(after)}.`,
        ];
  const told = tellFollowers(
    env,
    oppId,
    head,
    text,
    `deadline-moved:${oppId}:${from ?? ''}>${to ?? ''}:${ts.slice(0, 10)}`,
    ts,
  );
  if (!to) return [told];
  return [
    told,
    // A date the person chose themselves (for example an earlier target) is left alone.
    env.DB.prepare(
      'UPDATE applications SET deadline_at = ?1, updated_at = ?2 WHERE opportunity_id = ?3 AND deadline_at IS ?4 AND deleted_at IS NULL',
    ).bind(to, ts, oppId, from),
  ];
}

export function statusNotice(env: Env, oppId: string, title: string, status: string, ts: string) {
  return tellFollowers(
    env,
    oppId,
    `Status update: ${title.slice(0, 120)}`,
    `The source now shows this opportunity as ${status}.`,
    `status:${oppId}:${status}:${ts.slice(0, 10)}`,
    ts,
  );
}

/** Where this source led a listing that another still carries, that one is read afresh next time and takes over. */
export const handOver = (env: Env, sourceId: string, missedRuns = 0) =>
  env.DB.prepare(
    `UPDATE source_records SET content_hash = '' WHERE missing_count = 0 AND source_id != ?1 AND opportunity_id IN (
       SELECT sr.opportunity_id FROM source_records sr JOIN opportunities o ON o.id = sr.opportunity_id
       WHERE sr.source_id = ?1 AND o.source_id = ?1 AND sr.missing_count >= ?2)`,
  ).bind(sourceId, missedRuns);

/** Records not seen in a complete listing for N consecutive runs become "status uncertain" (never closed on one miss). */
export async function markMissing(env: Env, sourceId: string, runId: string, now = new Date()) {
  const threshold = Math.max(
    1,
    Number(await getConfig(env, 'ingestion.missing_runs_before_uncertain', 3)) || 3,
  );
  const ts = nowIso(now);
  await env.DB.batch([
    env.DB.prepare(
      'UPDATE source_records SET missing_count = missing_count + 1 WHERE source_id = ? AND (last_run_id IS NULL OR last_run_id != ?)',
    ).bind(sourceId, runId),
    env.DB.prepare(
      `INSERT INTO opportunity_events (id, opportunity_id, kind, detail, created_at)
       SELECT 'oev_' || lower(hex(randomblob(10))), o.id, 'status_changed', '{"from":"open","to":"status_uncertain","evidence":"missing from complete source listing"}', ?
       FROM opportunities o WHERE o.status = 'open' AND o.id IN (
         SELECT sr.opportunity_id FROM source_records sr WHERE sr.source_id = ? AND sr.missing_count >= ?
       ) AND NOT EXISTS (
         SELECT 1 FROM source_records s2 WHERE s2.opportunity_id = o.id AND s2.missing_count = 0
       )`,
    ).bind(ts, sourceId, threshold),
    env.DB.prepare(
      `UPDATE opportunities SET status = 'status_uncertain', updated_at = ?
       WHERE status = 'open' AND id IN (SELECT opportunity_id FROM source_records WHERE source_id = ? AND missing_count >= ?)
       AND NOT EXISTS (SELECT 1 FROM source_records s2 WHERE s2.opportunity_id = opportunities.id AND s2.missing_count = 0)`,
    ).bind(ts, sourceId, threshold),
    handOver(env, sourceId, threshold),
  ]);
}

/** Deadline-based expiry is evidence-backed (the published deadline), so it is applied directly. */
export async function expireOpportunities(env: Env, now = new Date()) {
  const ts = nowIso(now);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO opportunity_events (id, opportunity_id, kind, detail, created_at)
       SELECT 'oev_' || lower(hex(randomblob(10))), id, 'status_changed', '{"to":"expired","evidence":"published deadline passed"}', ?
       FROM opportunities WHERE status IN ('open','status_uncertain') AND deadline_at IS NOT NULL AND deadline_at < ?`,
    ).bind(ts, ts),
    env.DB.prepare(
      `UPDATE opportunities SET status = 'expired', updated_at = ? WHERE status IN ('open','status_uncertain') AND deadline_at IS NOT NULL AND deadline_at < ?`,
    ).bind(ts, ts),
  ]);
}

/** Recover tasks/runs abandoned by a crashed invocation. */
export async function recoverStaleRuns(env: Env, now = new Date()) {
  const cutoff = new Date(now.getTime() - LOCK_HOURS * 3600_000).toISOString();
  const stale = (
    await env.DB.prepare("SELECT id FROM ingestion_runs WHERE status = 'running' AND started_at < ?")
      .bind(cutoff)
      .all<{ id: string }>()
  ).results;
  for (const r of stale) {
    await env.DB.prepare(
      "UPDATE ingestion_tasks SET status = 'dead', last_error = COALESCE(last_error, 'abandoned: run exceeded time limit'), updated_at = ? WHERE run_id = ? AND status IN ('pending','running')",
    )
      .bind(nowIso(now), r.id)
      .run();
    await finalizeRunIfDone(env, r.id, now);
    await env.DB.prepare('DELETE FROM scheduler_locks WHERE name = ? AND holder = ?').bind(LOCK, r.id).run();
  }
}
