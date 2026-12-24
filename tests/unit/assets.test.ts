import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import worker from '../../worker/index';

const ASSETS = {
  fetch: async (r: Request) =>
    new URL(r.url).pathname === '/'
      ? new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } })
      : new Response('unexpected', { status: 500 }),
};
const get = (path: string, method = 'GET') =>
  worker.fetch(
    new Request(`https://x.test${path}`, { method }),
    { ASSETS, ENVIRONMENT: 'production' } as any,
    {} as any,
  );

describe('paths with no file', () => {
  it.each(['/static/Dashboard-abc123.js', '/assets/old-name.js', '/static/index-x.css', '/missing.png'])(
    '%s is a 404 that browsers do not keep, never the home page',
    async (path) => {
      const r = await get(path);
      expect(r.status).toBe(404);
      expect(r.headers.get('Cache-Control')).toBe('no-store');
      expect(r.headers.get('Content-Type')).not.toMatch(/html/);
    },
  );
  it.each(['/app', '/app/cvs/cv_1/edit', '/opportunities/opp_1', '/pricing', '/no-such-page'])(
    '%s serves the app',
    async (path) => {
      const r = await get(path);
      expect(r.status).toBe(200);
      expect(await r.text()).toContain('<!doctype html>');
      expect(r.headers.get('Cache-Control')).toContain('must-revalidate');
      expect(r.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    },
  );
  it('refuses to post to a page', async () => expect((await get('/app', 'POST')).status).toBe(405));
  it('the build folder, cache rule and hosting setting agree', () => {
    expect(readFileSync('vite.config.ts', 'utf8')).toContain("assetsDir: 'static'");
    expect(readFileSync('public/_headers', 'utf8')).toMatch(/^\/static\/\*$/m);
    expect(readFileSync('wrangler.jsonc', 'utf8')).toContain('"not_found_handling": "none"');
  });
});
