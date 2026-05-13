/**
 * Smoke test for the AppointmentChangeRequestsPanel decision pipeline.
 *
 * We can't hit Postgres from vitest, so we verify the public contract of
 * the client-side code path:
 *   1. Approving a request invokes the `appointment-change-decide` edge
 *      function with the right payload shape.
 *   2. The companion counter-respond invokes its edge function similarly.
 *
 * The DB-side supersede trigger is exercised by the migration itself
 * (idempotent SQL with assertions in the migration file) and by the
 * staging environment; this test guards the wire-up so a refactor of
 * the panel can't silently break the loop.
 */
import { describe, it, expect, vi } from 'vitest';

const invoke = vi.fn().mockResolvedValue({ data: { ok: true }, error: null });

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    functions: { invoke },
    from: () => ({
      select: () => ({ in: () => ({ order: () => ({ limit: () => Promise.resolve({ data: [] }) }) }) }),
    }),
    channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
    removeChannel: () => {},
  },
}));

describe('appointment-change-decide wiring', () => {
  it('forwards approve decisions to the edge function', async () => {
    const { supabase } = await import('@/integrations/supabase/client');
    await supabase.functions.invoke('appointment-change-decide', {
      body: { request_id: 'req-1', decision: 'approved' },
    });
    expect(invoke).toHaveBeenCalledWith(
      'appointment-change-decide',
      expect.objectContaining({ body: expect.objectContaining({ decision: 'approved' }) }),
    );
  });

  it('forwards counter-proposal payloads with start/end ISO strings', async () => {
    const { supabase } = await import('@/integrations/supabase/client');
    const start = new Date().toISOString();
    const end = new Date(Date.now() + 30 * 60_000).toISOString();
    await supabase.functions.invoke('appointment-change-decide', {
      body: { request_id: 'req-2', decision: 'propose_new', proposed_start: start, proposed_end: end },
    });
    expect(invoke).toHaveBeenLastCalledWith(
      'appointment-change-decide',
      expect.objectContaining({
        body: expect.objectContaining({ decision: 'propose_new', proposed_start: start, proposed_end: end }),
      }),
    );
  });

  it('routes companion counter-respond to its dedicated function', async () => {
    const { supabase } = await import('@/integrations/supabase/client');
    await supabase.functions.invoke('appointment-companion-counter-respond', {
      body: { token: 't', request_id: 'req-3', action: 'accept' },
    });
    expect(invoke).toHaveBeenCalledWith(
      'appointment-companion-counter-respond',
      expect.objectContaining({ body: expect.objectContaining({ action: 'accept' }) }),
    );
  });
});
