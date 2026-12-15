/**
 * send-transactional-email — sends app emails through Lovable's managed email API.
 * Delivery, retries, suppression and unsubscribe handling are managed by Lovable;
 * this module keeps the app's own `email_send_log` history for in-app reporting.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { isSafeEmailRejection } from '@/lib/email-recovery';
import { sendTemplateEmail } from '@/lib/email-templates/send-email';

export interface SendTransactionalEmailInput {
  templateName: string;
  recipientEmail?: string;
  idempotencyKey?: string;
  templateData?: Record<string, any>;
  /** Server-derived message binding, never accepted by the generic browser sender. */
  communicationId?: string;
}

export function validateSendTransactionalEmail(data: unknown): SendTransactionalEmailInput {
  const d = (data ?? {}) as any;
  const templateName = d.templateName || d.template_name;
  const recipientEmail = d.recipientEmail || d.recipient_email;
  if (!templateName) throw new Error('templateName is required');
  return {
    templateName,
    recipientEmail,
    idempotencyKey: d.idempotencyKey || d.idempotency_key,
    templateData: (d.templateData && typeof d.templateData === 'object') ? d.templateData : {},
  };
}

export async function handleSendTransactionalEmail(input: SendTransactionalEmailInput) {
  const { templateName, recipientEmail, templateData = {} } = input;
  const key = input.idempotencyKey || crypto.randomUUID();
  const address = (recipientEmail || '').trim().toLowerCase();
  // Existing logs are recovery history, not a queue. Never schedule app-side retries.
  const { data: previous, error: lookupError } = await supabaseAdmin.from('email_send_log')
    .select('id, status, metadata').eq('recipient_email', address)
    .eq('metadata->>key', key).order('created_at', { ascending: false }).limit(1).maybeSingle();
  if (lookupError) throw new Error('Cannot check email sending history safely.');
  if (previous?.status === 'sent') return { success: true, sent: true };
  if (previous?.status === 'suppressed') return { success: false, reason: 'email_suppressed' };
  if (previous) return { success: false, reason: 'email_already_tracked' };
  // Do not store passwords, OTPs or access tokens for later replay.
  const accessEmail = /otp|welcome|signup|contact-verify/.test(templateName);
  const meta = {
    version: 1, key, recoveryState: 'sending', attempts: 1, lastAttemptAt: new Date().toISOString(),
    ...(!accessEmail ? { templateData } : {}),
    ...(input.communicationId ? { communicationId: input.communicationId } : {}),
  };
  const { data: logged, error: logError } = await supabaseAdmin.from('email_send_log').insert({
    template_name: templateName, recipient_email: address, status: 'pending', metadata: meta,
  }).select('id').single();
  if (logError || !logged) throw new Error('Cannot record email sending safely.');
  try {
    const result = await sendTemplateEmail(templateName, address, { templateData, idempotencyKey: key });
    const { error } = await supabaseAdmin.from('email_send_log').update({
      status: result.sent ? 'sent' : 'suppressed',
      metadata: { ...meta, recoveryState: result.sent ? 'sent' : 'suppressed' },
      ...(result.sent && result.messageId ? { message_id: result.messageId } : {}),
    }).eq('id', logged.id);
    if (error) console.error('Cannot record email outcome', { id: logged.id, code: error.code });
    return result.sent ? { success: true, sent: true } : { success: false, reason: 'email_suppressed' };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const seconds = (error as { retryAfterSeconds?: number })?.retryAfterSeconds;
    const { error: updateError } = await supabaseAdmin.from('email_send_log').update({
      status: 'failed', error_message: message.slice(0, 500), metadata: {
        ...meta, recoveryState: 'failed', retrySafe: !accessEmail && isSafeEmailRejection(error),
        ...(typeof seconds === 'number' || (error as { status?: number })?.status === 429
          ? { retryAfter: new Date(Date.now() + (seconds || 60) * 1000).toISOString() } : {}),
      },
    }).eq('id', logged.id);
    if (updateError) console.error('Cannot record email failure', { id: logged.id, code: updateError.code });
    // Sender-configuration states are not application faults: the workspace has
    // no verified sending domain (or it is disabled/unverified). The user's
    // action must still succeed — the attempt is recorded above, and the caller
    // gets a plain reason instead of an exception that blanks the screen.
    const code = (error as { code?: string } | null)?.code;
    if (
      code === 'no_matching_sender' ||
      code === 'domain_not_verified' ||
      code === 'emails_disabled' ||
      /no_matching_sender|domain_not_verified|emails_disabled/.test(message)
    ) {
      return { success: false, reason: 'email_not_configured' as const, detail: message };
    }
    throw error;
  }
}
