import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/public/tasks/agent-pulse')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env['CRON_TASK_KEY'];
        const provided = request.headers.get('x-task-key');
        if (!key || provided !== key) {
          return new Response('Unauthorized', { status: 401 });
        }
        const { handleAgentPulseMonitor } = await import('@/lib/agent-pulse-monitor.server');
        try {
          return Response.json(await handleAgentPulseMonitor());
        } catch (e) {
          console.error('agent-pulse-monitor failed', e);
          return Response.json({ ok: false, error: 'pulse_failed' }, { status: 500 });
        }
      },
    },
  },
});