/**
 * /pv/:token — opaque viewer redirect.
 *
 * The iframe in a plan points here. The server exchanges the short-lived token
 * for the hidden third-party URL and redirects, so the address is never printed
 * into the page markup or a share payload.
 */
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/pv/$token')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const { resolveEmbedToken } = await import('@/lib/plan-embed.server');
        const url = await resolveEmbedToken(String((params as any).token || ''));
        if (!url) {
          return new Response('This viewer link has expired. Reload the plan to continue.', {
            status: 410,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
          });
        }
        return new Response(null, {
          status: 302,
          headers: {
            Location: url,
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'no-store, no-cache, must-revalidate',
          },
        });
      },
    },
  },
});
