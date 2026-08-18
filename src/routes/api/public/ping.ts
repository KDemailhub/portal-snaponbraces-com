import { createFileRoute } from '@tanstack/react-router';

/**
 * Connectivity probe. Deliberately under /api/public/ so the service worker
 * treats it as NetworkOnly: a probe that can be answered from the worker's own
 * cache (as /favicon.ico could) is not a connectivity probe at all — it would
 * report "online" while the network was gone.
 *
 * No auth, no body, no logging: it must be the cheapest request in the app.
 */
export const Route = createFileRoute('/api/public/ping')({
  server: {
    handlers: {
      GET: () =>
        new Response(null, {
          status: 204,
          headers: { 'cache-control': 'no-store, no-cache, must-revalidate' },
        }),
      HEAD: () =>
        new Response(null, {
          status: 204,
          headers: { 'cache-control': 'no-store, no-cache, must-revalidate' },
        }),
    },
  },
});
