import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import {
  validateKbSave, handleKbSave,
  validateKbDecision, handleKbDecision,
  handleKbSourceLink, handleKbDelete,
  validateKbGuidance, handleKbGuidanceSave, handleKbGuidanceState, handleKbGuidanceDelete,
  handleKbOpsSnapshot, handleKbIsolationCheck,
} from '@/lib/kb-admin.server';

export const kbSave = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateKbSave(d))
  .handler(({ data, context }) => handleKbSave(data, context.userId, context.supabase));

export const kbDecide = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateKbDecision(d))
  .handler(({ data, context }) => handleKbDecision(data, context.userId, context.supabase));

export const kbSourceLink = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    const id = (d as { doc_id?: string } | null)?.doc_id;
    if (!id) throw new Error('Missing document.');
    return { doc_id: id };
  })
  .handler(({ data, context }) => handleKbSourceLink(data.doc_id, context.userId, context.supabase));

export const kbDelete = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    const id = (d as { doc_id?: string } | null)?.doc_id;
    if (!id) throw new Error('Missing document.');
    return { doc_id: id };
  })
  .handler(({ data, context }) => handleKbDelete(data.doc_id, context.userId, context.supabase));

export const kbGuidanceSave = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => validateKbGuidance(d))
  .handler(({ data, context }) => handleKbGuidanceSave(data, context.userId, context.supabase));

export const kbGuidanceState = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    const v = (d ?? {}) as { id?: string; status?: string };
    if (!v.id) throw new Error('Missing guidance.');
    if (!['draft', 'active', 'retired'].includes(String(v.status))) throw new Error('Unknown state.');
    return { id: v.id, status: v.status as 'draft' | 'active' | 'retired' };
  })
  .handler(({ data, context }) => handleKbGuidanceState(data, context.userId, context.supabase));

export const kbGuidanceDelete = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    const id = (d as { id?: string } | null)?.id;
    if (!id) throw new Error('Missing guidance.');
    return { id };
  })
  .handler(({ data, context }) => handleKbGuidanceDelete(data.id, context.userId, context.supabase));

export const kbOpsSnapshot = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleKbOpsSnapshot(context.userId, context.supabase));

export const kbIsolationCheck = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => handleKbIsolationCheck(context.userId, context.supabase));
