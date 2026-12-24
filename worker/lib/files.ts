import type { Env } from '../env';
import { documentStore } from './providers';
import { log, nowIso } from './util';

/**
 * Removing stored files. The key is written down in the same transaction that removes the record, so a file can be
 * found and deleted even if storage does not answer now, or an upload finishes after its document was deleted.
 */
export const markFiles = (env: Env, select: string, ...binds: string[]) =>
  env.DB.prepare(
    `INSERT OR IGNORE INTO file_deletions (storage_key, created_at) SELECT storage_key, '${nowIso()}' FROM (${select})`,
  ).bind(...binds);

/** Delete now. What fails is tried again by the schedule. */
export async function removeFiles(env: Env, keys: string[]) {
  const store = documentStore(env);
  for (const k of keys)
    await store
      .delete(k)
      .catch((e) =>
        log('warn', 'files.delete_failed', { error: String((e as Error).message ?? e).slice(0, 120) }),
      );
}

/** Scheduler step: a second delete an hour later, when no upload can still be running. */
export async function sweepFiles(env: Env, now = new Date(), max = 50) {
  const rows = (
    await env.DB.prepare(
      'SELECT storage_key FROM file_deletions WHERE created_at < ? ORDER BY created_at LIMIT ?',
    )
      .bind(new Date(now.getTime() - 3600_000).toISOString(), max)
      .all<{ storage_key: string }>()
  ).results;
  const store = documentStore(env);
  for (const r of rows) {
    await store.delete(r.storage_key);
    await env.DB.prepare('DELETE FROM file_deletions WHERE storage_key = ?').bind(r.storage_key).run();
  }
  return { removed: rows.length };
}
