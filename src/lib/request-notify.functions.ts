import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

/** Called after a case request is submitted; caller must own the request. */
export const notifyCaseSubmitted = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ caseId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: cr } = await context.supabase
      .from('case_requests')
      .select('id, user_id, request_name, patient_name, patient_id, display_id, is_submitted')
      .eq('id', data.caseId).maybeSingle();
    if (!cr || cr.user_id !== context.userId || !cr.is_submitted) return { ok: false };
    const { data: items } = await context.supabase
      .from('case_request_items').select('qty, rate').eq('case_request_id', cr.id);
    const total = (items ?? []).reduce((s, i: any) => s + Number(i.qty || 0) * Number(i.rate || 0), 0);
    // Linked project: its own name is authoritative (project = patient name).
    let projectName = cr.patient_name || '';
    if ((cr as any).patient_id) {
      const { data: p } = await context.supabase.from('patients').select('patient_name').eq('id', (cr as any).patient_id).maybeSingle();
      if (p?.patient_name) projectName = p.patient_name;
    }
    const requestName = (cr as any).request_name && (cr as any).request_name !== projectName ? (cr as any).request_name : '';
    const { notifyRequestParties } = await import('@/lib/request-notify.server');
    const r = await notifyRequestParties({
      kind: 'case', creatorId: context.userId, aggregateId: cr.id,
      projectName: projectName || undefined,
      isExistingProject: !!(cr as any).patient_id,
      requestName: requestName || (cr as any).patient_id ? (requestName || 'Work request') : (projectName || 'Case request'),
      reference: (cr as any).display_id ?? null,
      summary: `${items?.length ?? 0} service(s) — USD ${total.toFixed(2)}`,
      creatorLink: '/submitted-cases',
      staffLink: `/case-submission/${cr.id}`,
    });
    return { ok: true, ...r };
  });
