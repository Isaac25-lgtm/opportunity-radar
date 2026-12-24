import { lazy, type ComponentType } from 'react';

const KEY = 'or_chunk_reload';
const MAX_RELOADS = 3;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function reloads(): number {
  return Number(sessionStorage.getItem(KEY)) || 0;
}

/**
 * React.lazy with resilience for code-split pages: retries a failed chunk once (transient network or edge
 * errors). If it still fails, typically because a new version is being rolled out, it reloads the page,
 * waiting a little longer each time, and only then lets the error page show.
 */
export function lazyPage<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(async () => {
    try {
      const mod = await load().catch(() => wait(800).then(load));
      sessionStorage.removeItem(KEY);
      return mod;
    } catch (err) {
      const n = reloads();
      if (n < MAX_RELOADS) {
        sessionStorage.setItem(KEY, String(n + 1));
        await wait(n * 2000);
        window.location.reload();
        return new Promise<never>(() => {});
      }
      sessionStorage.removeItem(KEY); // the Reload button starts again with fresh attempts
      throw err;
    }
  });
}
