import type { Database, Json } from '@/integrations/supabase/types';
import type { SupabaseClient } from '@supabase/supabase-js';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { sendTemplateEmail } from '@/lib/email-templates/send-email';
import { canRetryEmail, recoveryMeta, isSafeEmailRejection, emailFailureReason, type EmailRecoveryRow } from './email-recovery';

export async function requireEmailAdmin(client: SupabaseClient, userId: string) {
  const { data, error } = await client.from('user_roles').select('user_id')
    .eq('user_id', userId).eq('role', 'admin').limit(1).maybeSingle();
  if (error || !data) throw new Error('Only administrators can manage notification emails.');
}
const unresolved = ['failed', 'suppressed', 'bounced', 'complained', 'sending', 'retrying'];
export async function listRecovery(page: number) {
  const [{ data, error, count }, summary, latest] = await Promise.all([
    supabaseAdmin.from('email_send_log').select('*', { count: 'exact' }).in('status', unresolved)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).range(page * 50, page * 50 + 49),
    supabaseAdmin.from('email_send_log').select('id', { count: 'exact', head: true }).in('status', unresolved),
    supabaseAdmin.from('email_send_log').select('error_message, created_at').in('status', unresolved)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (error || summary.error || latest.error) throw new Error('Cannot load email failures. Try again.');
  return { rows: (data || []) as EmailRecoveryRow[], count: count || 0, total: summary.count || 0,
    reason: emailFailureReason(latest.data?.error_message || null), latestAt: latest.data?.created_at || null };
}
export async function actOnRecovery(ids: string[], action: 'resend' | 'dismiss', userId: string) {
  const results: Array<{ id: string; outcome: string }> = [];
  for (const id of [...new Set(ids)]) {
    const { data, error } = await supabaseAdmin.from('email_send_log').select('*').eq('id', id).maybeSingle();
    if (error) throw new Error('Cannot load the selected email.');
    const row = data as EmailRecoveryRow | null;
    if (!row || !unresolved.includes(row.status)) { results.push({ id, outcome: 'skipped' }); continue; }
    const meta = recoveryMeta(row.metadata);
    if (action === 'dismiss') {
      // Never cancel or race an in-flight send; dismiss only reviewable outcomes.
      if (['sending', 'retrying'].includes(row.status)) { results.push({ id, outcome: 'in progress' }); continue; }
      const { data: updated, error: dismissError } = await supabaseAdmin.from('email_send_log').update({
        status: 'dismissed', metadata: { ...(row.metadata as object || {}), dismissedBy: userId, dismissedAt: new Date().toISOString(), previousStatus: row.status },
      }).eq('id', id).eq('status', row.status).select('id').maybeSingle();
      if (dismissError) throw new Error('Could not dismiss this email.');
      results.push({ id, outcome: updated ? 'dismissed' : 'skipped' }); continue;
    }
    if (!canRetryEmail(row) || !meta?.templateData) { results.push({ id, outcome: 'review required' }); continue; }
    const { data: accepted, error: checkError } = await supabaseAdmin.from('email_send_log')
      .select('id').eq('recipient_email', row.recipient_email).eq('metadata->>key', meta.key).eq('status', 'sent').limit(1).maybeSingle();
    if (checkError) throw new Error('Cannot verify whether this email was already sent.');
    if (accepted) {
      await supabaseAdmin.from('email_send_log').update({ status: 'sent', error_message: null }).eq('id', id).eq('status', 'failed');
      results.push({ id, outcome: 'already sent' }); continue;
    }
    const nextMeta = { ...meta, attempts: (meta.attempts || 1) + 1, lastAttemptAt: new Date().toISOString(), retrySafe: false };
    // Compare-and-set prevents simultaneous clicks/admins from replaying the same record.
    const { data: claimed, error: claimError } = await supabaseAdmin.from('email_send_log').update({ status: 'retrying', metadata: nextMeta as unknown as Json })
      .eq('id', id).eq('status', 'failed').select('id').maybeSingle();
    if (claimError) throw new Error('Cannot safely start the resend.');
    if (!claimed) { results.push({ id, outcome: 'in progress' }); continue; }
    let patch: Database['public']['Tables']['email_send_log']['Update'];
    try {
      const sent = await sendTemplateEmail(row.template_name, row.recipient_email, { templateData: meta.templateData, idempotencyKey: meta.key });
      patch = { status: sent.sent ? 'sent' : 'suppressed', error_message: sent.sent ? null : 'Address blocked by the email service', metadata: nextMeta as unknown as Json };
    } catch (e) {
      const err = e as { status?: number; retryAfterSeconds?: number };
      patch = { status: 'failed', error_message: (e instanceof Error ? e.message : String(e)).slice(0, 500), metadata: {
        ...nextMeta, retrySafe: isSafeEmailRejection(e),
        ...(err.status === 429 ? { retryAfter: new Date(Date.now() + (err.retryAfterSeconds || 60) * 1000).toISOString() } : {}),
      } as unknown as Json };
    }
    const { error: saveError } = await supabaseAdmin.from('email_send_log').update(patch).eq('id', id).eq('status', 'retrying');
    if (saveError) throw new Error('Sending was attempted but its outcome could not be saved. Do not resend; check email settings.');
    results.push({ id, outcome: String(patch.status) });
  }
  return results;
}
export async function messageEmailStatus(id: string) {
  const { data, error } = await supabaseAdmin.from('email_send_log').select('status, metadata')
    .eq('metadata->>communicationId', id).order('created_at', { ascending: false }).limit(1000);
  if (error) throw new Error('Email status is unavailable.');
  const unique = new Map<string, string>();
  for (const row of data || []) { const m = recoveryMeta(row.metadata); if (m && !unique.has(m.key)) unique.set(m.key, row.status); }
  const states = [...unique.values()];
  return { total: states.length, accepted: states.filter(s => s === 'sent').length,
    failed: states.filter(s => ['failed','suppressed','bounced','complained'].includes(s)).length,
    dismissed: states.filter(s => s === 'dismissed').length,
    pending: states.filter(s => ['sending','retrying'].includes(s)).length };
}
