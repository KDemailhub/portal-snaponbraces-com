import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

const QuerySchema = z.object({
  token: z.string().min(16).max(256),
  messageId: z.string().uuid(),
  index: z.coerce.number().int().min(0).max(100),
});

export const Route = createFileRoute('/api/public/message-reply-attachment')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const parsed = QuerySchema.safeParse({
          token: url.searchParams.get('token'),
          messageId: url.searchParams.get('messageId'),
          index: url.searchParams.get('index'),
        });
        if (!parsed.success) return new Response('File unavailable', { status: 404 });
        try {
          const { handleResolveReplyAttachment } = await import('@/lib/message-reply.server');
          const file = await handleResolveReplyAttachment(parsed.data.token, parsed.data.messageId, parsed.data.index);
          return new Response(null, {
            status: 302,
            headers: { Location: file.url, 'Cache-Control': 'no-store' },
          });
        } catch {
          return new Response('File unavailable', { status: 404, headers: { 'Cache-Control': 'no-store' } });
        }
      },
    },
  },
});
