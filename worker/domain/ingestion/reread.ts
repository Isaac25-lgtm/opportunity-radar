import type { Env } from '../../env';
import { requirementsSchema, type Requirements } from '../../../shared/schemas';
import { placesFromField } from '../../../shared/countries';
import { getConfig, setConfig } from '../../lib/store';
import { nowIso, parseJson } from '../../lib/util';
import { extractRequirements } from './extract';

/** Raise this whenever the way notices are read changes, so stored listings are read again. */
export const EXTRACTOR_VERSION = 2;

/**
 * Read stored notices again after the reader improves. Only automatically read, open listings; facts that came
 * from the source's own fields (not its text) are kept. A page per tick, resuming where it stopped.
 */
export async function rereadStored(env: Env, now = new Date(), max = 150) {
  const state = await getConfig(env, 'ingestion.reread', { version: 1, after: '', done: true });
  if (state.version === EXTRACTOR_VERSION && state.done) return { skipped: true };
  const after = state.version === EXTRACTOR_VERSION ? state.after : '';
  const rows = (
    await env.DB.prepare(
      `SELECT id, category, title, description, meta, requirements FROM opportunities
       WHERE id > ? AND requirements_source = 'heuristic' AND status IN ('open','status_uncertain') ORDER BY id LIMIT ?`,
    )
      .bind(after, max)
      .all<any>()
  ).results;
  const ts = nowIso(now);
  const stmts: D1PreparedStatement[] = [];
  for (const r of rows) {
    const old = requirementsSchema.parse(parseJson(r.requirements, {}));
    const read = extractRequirements(r.description, { category: r.category, title: r.title });
    const meta = parseJson<Record<string, any>>(r.meta, {});
    const next: Partial<Requirements> = {
      ...read,
      applicant_type: old.applicant_type,
      procurement_categories: old.procurement_categories,
      places: old.places,
      employment_type: old.employment_type,
      work_countries: read.work_countries?.length
        ? read.work_countries
        : placesFromField(meta.candidate_required_location),
    };
    const json = JSON.stringify(requirementsSchema.parse(next));
    if (json !== r.requirements)
      stmts.push(
        env.DB.prepare('UPDATE opportunities SET requirements = ?, updated_at = ? WHERE id = ?').bind(
          json,
          ts,
          r.id,
        ),
      );
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  await setConfig(
    env,
    'ingestion.reread',
    { version: EXTRACTOR_VERSION, after: rows.at(-1)?.id ?? after, done: rows.length < max },
    null,
  );
  return { read: rows.length, changed: stmts.length };
}
