import { createFileRoute } from '@tanstack/react-router';

/**
 * Connection probe target (Tier C step 3).
 *
 * Deliberately under /api/public/* so it needs no session, and deliberately the
 * ONLY path registered with the service worker's NetworkOnly strategy: a probe
 * that could be answered from a cache measures nothing. Returns no body and
 * forbids every layer of caching.
 */
const NO_STORE = {
  'cache-control': 'no-store, no-cache, must-revalidate, max-age=0',
  'content-length': '0',
} as const;

export const Route = createFileRoute('/api/public/ping')({
  server: {
    handlers: {
      GET: () => new Response(null, { status: 204, headers: NO_STORE }),
      HEAD: () => new Response(null, { status: 204, headers: NO_STORE }),
    },
  },
});
