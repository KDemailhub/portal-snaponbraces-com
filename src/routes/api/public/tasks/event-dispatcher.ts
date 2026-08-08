import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/public/tasks/event-dispatcher')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env['CRON_TASK_KEY'];
        const provided = request.headers.get('x-task-key');
        if (!key || provided !== key) {
          return new Response('Unauthorized', { status: 401 });
        }
        const { handleEventDispatcher } = await import('@/lib/event-dispatcher.server');
        try {
          return Response.json(await handleEventDispatcher());
        } catch (e) {
          console.error('event-dispatcher failed', e);
          return Response.json({ ok: false, error: 'dispatch_failed' }, { status: 500 });
        }
      },
    },
  },
});