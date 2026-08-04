/**
 * lazy-retry — drop-in replacement for React.lazy that survives deploys.
 *
 * After a new build ships, a browser holding the old index still points at
 * chunk filenames that no longer exist, so the next route navigation throws
 * "Failed to fetch dynamically imported module". We retry once (network blip),
 * then force a single hard reload per chunk so the client picks up the new
 * index instead of showing an error card. The reload is guarded in
 * sessionStorage so a genuinely broken chunk can never loop.
 */
import { lazy as reactLazy, type ComponentType } from 'react';

type Importer<T extends ComponentType<any>> = () => Promise<{ default: T }>;

const RELOAD_KEY = 'lazy-chunk-reloaded';

function isChunkLoadError(err: unknown): boolean {
  const msg = String((err as any)?.message ?? err ?? '');
  return (
    /dynamically imported module/i.test(msg) ||
    /Loading chunk/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg)
  );
}

export function lazy<T extends ComponentType<any>>(importer: Importer<T>) {
  return reactLazy(async () => {
    try {
      return await importer();
    } catch (err) {
      if (!isChunkLoadError(err)) throw err;
      // Second chance: transient network failure.
      try {
        return await importer();
      } catch (err2) {
        if (typeof window === 'undefined') throw err2;
        let already = false;
        try {
          already = sessionStorage.getItem(RELOAD_KEY) === '1';
          sessionStorage.setItem(RELOAD_KEY, '1');
        } catch { /* private mode — fall through to throwing */ }
        if (!already) {
          window.location.reload();
          // Keep Suspense pending while the reload happens.
          return await new Promise<{ default: T }>(() => {});
        }
        throw err2;
      }
    }
  });
}

/** Clears the one-shot reload guard once the app has booted successfully. */
export function clearChunkReloadGuard(): void {
  try { sessionStorage.removeItem(RELOAD_KEY); } catch { /* ignore */ }
}

export default lazy;
