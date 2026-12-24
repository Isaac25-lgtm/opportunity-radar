import { Hono } from 'hono';
import type { AppEnv, Env } from '../env';
import { MAX_UPLOAD_BYTES } from '../../shared/constants';
import { documentKindSchema } from '../../shared/schemas';
import { requireUser } from '../lib/auth';
import { sha256Hex, randomToken } from '../lib/crypto';
import { safeFilename, sniffFile } from '../lib/filetype';
import { HttpError, badRequest, conflict, notFound } from '../lib/http';
import { markFiles, removeFiles } from '../lib/files';
import { documentStore } from '../lib/providers';
import { rateLimit } from '../lib/security';
import { insertWithin, userPlan } from '../lib/store';
import { newId, nowIso } from '../lib/util';

export const documentRoutes = new Hono<AppEnv>();

/** The record, its place on tracked applications and the file, in an order that never leaves a file unaccounted for. */
async function removeDocument(env: Env, userId: string, id: string, key: string) {
  await env.DB.batch([
    markFiles(env, 'SELECT storage_key FROM documents WHERE id = ? AND user_id = ?', id, userId),
    env.DB.prepare(
      `UPDATE applications SET document_ids = (SELECT json_group_array(value) FROM json_each(applications.document_ids) WHERE value != ?1)
       WHERE user_id = ?2 AND EXISTS (SELECT 1 FROM json_each(applications.document_ids) WHERE value = ?1)`,
    ).bind(id, userId),
    env.DB.prepare('DELETE FROM documents WHERE id = ? AND user_id = ?').bind(id, userId),
  ]);
  await removeFiles(env, [key]);
}

documentRoutes.get('/', async (c) => {
  const u = requireUser(c);
  const rows = (
    await c.env.DB.prepare(
      'SELECT id, kind, filename, mime, size, profile_id, created_at FROM documents WHERE user_id = ? AND deleted_at IS NULL ORDER BY created_at DESC',
    )
      .bind(u.id)
      .all()
  ).results;
  return c.json({ documents: rows });
});

documentRoutes.post('/', async (c) => {
  const u = requireUser(c);
  await rateLimit(c, 'upload', 30, 3600, u.id);
  const len = Number(c.req.header('content-length') ?? '0');
  if (len > MAX_UPLOAD_BYTES + 64 * 1024)
    throw new HttpError(413, 'too_large', 'Files must be 5 MB or smaller.');
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw badRequest('Upload must be multipart/form-data.');
  }
  const file = form.get('file');
  if (!file || typeof file === 'string') throw badRequest('Choose a file to upload.');
  const kind = documentKindSchema.safeParse(form.get('kind') ?? 'other');
  if (!kind.success) throw badRequest('Unknown document type.');
  if (file.size === 0) throw badRequest('The file is empty.');
  if (file.size > MAX_UPLOAD_BYTES) throw new HttpError(413, 'too_large', 'Files must be 5 MB or smaller.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const name = safeFilename(file.name || 'document');
  const type = sniffFile(bytes, name);
  if (!type)
    throw new HttpError(
      415,
      'unsupported_type',
      'Only PDF, Word (.docx), PNG and JPG files are accepted, and the file contents must match the extension.',
    );

  const plan = await userPlan(c.env, u.id);
  const profileId = form.get('profile_id');
  let pid: string | null = null;
  if (typeof profileId === 'string' && profileId) {
    const own = await c.env.DB.prepare(
      'SELECT id FROM profiles WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
    )
      .bind(profileId, u.id)
      .first();
    if (!own) throw notFound('Profile not found.');
    pid = profileId;
  }
  const id = newId('doc');
  const key = `u/${u.id}/${randomToken(18)}`; // random key; never derived from the filename
  // The record first: a file without one could never be found again, not even when the account is deleted.
  await insertWithin(c.env, plan, 'max_documents', 'stored document(s)', 'documents', {
    id,
    user_id: u.id,
    profile_id: pid,
    kind: kind.data,
    filename: name,
    mime: type.mime,
    size: bytes.byteLength,
    sha256: await sha256Hex(bytes),
    storage_key: key,
    created_at: nowIso(),
  });
  try {
    await documentStore(c.env).put(key, bytes.buffer as ArrayBuffer, { mime: type.mime });
  } catch (e) {
    // The write may have gone through all the same.
    await removeDocument(c.env, u.id, id, key);
    throw e;
  }
  // Deleted (or the whole account was) while the file was on its way: the file must go too.
  if (!(await c.env.DB.prepare('SELECT 1 FROM documents WHERE id = ?').bind(id).first())) {
    await removeFiles(c.env, [key]);
    throw conflict('This document was deleted while it was being uploaded.');
  }
  return c.json(
    { document: { id, kind: kind.data, filename: name, mime: type.mime, size: bytes.byteLength } },
    201,
  );
});

documentRoutes.get('/:id/download', async (c) => {
  const u = requireUser(c);
  const d = await c.env.DB.prepare(
    'SELECT filename, mime, storage_key FROM documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
  )
    .bind(c.req.param('id'), u.id)
    .first<any>();
  if (!d) throw notFound('Document not found.');
  const buf = await documentStore(c.env).get(d.storage_key);
  if (!buf) throw notFound('Document content is no longer available.');
  return new Response(buf, {
    headers: {
      'Content-Type': d.mime,
      'Content-Disposition': `attachment; filename="${d.filename.replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
});

documentRoutes.delete('/:id', async (c) => {
  const u = requireUser(c);
  const d = await c.env.DB.prepare(
    'SELECT storage_key FROM documents WHERE id = ? AND user_id = ? AND deleted_at IS NULL',
  )
    .bind(c.req.param('id'), u.id)
    .first<any>();
  if (!d) throw notFound('Document not found.');
  await removeDocument(c.env, u.id, c.req.param('id'), d.storage_key);
  return c.json({ ok: true });
});
