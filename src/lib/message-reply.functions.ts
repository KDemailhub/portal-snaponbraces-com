/**
 * Public entry points for the private reply link carried by message emails.
 * Both are unauthenticated by design — the code in the link IS the credential,
 * and it only ever grants read+append on the one thread it was issued for.
 */
import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';

export const resolveMessageReplyThread = createServerFn({ method: 'POST' })
  .inputValidator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    const token = typeof d.token === 'string' ? d.token : '';
    if (!token) throw new Error('token is required');
    return { token };
  })
  .handler(async ({ data }) => {
    const { resolveReplyThread } = await import('@/lib/message-reply.server');
    return resolveReplyThread(data.token);
  });

export const submitMessageReply = createServerFn({ method: 'POST' })
  .inputValidator(async (data: unknown) => {
    const { validateSubmitReply } = await import('@/lib/message-reply.server');
    return validateSubmitReply(data);
  })
  .handler(async ({ data }) => {
    const { handleSubmitReply } = await import('@/lib/message-reply.server');
    return handleSubmitReply(data);
  });

/** Kill every reply link on a thread. Admins, or the person who started it. */
export const revokeMessageReplyLinks = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: unknown) => {
    const d = (data ?? {}) as Record<string, unknown>;
    return {
      subject: typeof d.subject === 'string' ? d.subject : null,
      communicationId: typeof d.communicationId === 'string' ? d.communicationId : '',
    };
  })
  .handler(async ({ data, context }) => {
    const { data: isAdmin } = await context.supabase.rpc('has_role', {
      _user_id: context.userId,
      _role: 'admin',
    });
    if (!isAdmin) {
      // Otherwise only the person who started the thread may revoke its links.
      let q = context.supabase
        .from('communications')
        .select('sender_id')
        .eq('related_type', 'direct')
        .order('created_at', { ascending: true })
        .limit(1);
      q = data.subject ? q.eq('subject', data.subject) : q.eq('id', data.communicationId);
      const { data: first } = await q.maybeSingle();
      if ((first as { sender_id: string | null } | null)?.sender_id !== context.userId) {
        throw new Error('Forbidden');
      }
    }
    const { revokeThreadReplyLinks } = await import('@/lib/message-reply.server');
    return revokeThreadReplyLinks(data.subject, data.communicationId);
  });
