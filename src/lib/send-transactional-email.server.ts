/**
 * send-transactional-email — sends app emails through Lovable's managed email API.
 * Delivery, retries, suppression and unsubscribe handling are managed by Lovable;
 * this module keeps the app's own `email_send_log` history for in-app reporting.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { sendTemplateEmail } from '@/lib/email-templates/send-email';

export interface SendTransactionalEmailInput {
  templateName: string;
  recipientEmail?: string;
  idempotencyKey?: string;
  templateData?: Record<string, any>;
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

async function logSend(row: {
  template_name: string;
  recipient_email: string;
  status: 'sent' | 'suppressed' | 'failed';
  error_message?: string;
}) {
  const { error } = await supabaseAdmin.from('email_send_log').insert(row);
  if (error) {
    console.error('Failed to write email_send_log row', { code: error.code, message: error.message });
  }
}

export async function handleSendTransactionalEmail(input: SendTransactionalEmailInput) {
  const { templateName, recipientEmail, templateData = {} } = input;

  try {
    const result = await sendTemplateEmail(templateName, recipientEmail ?? '', {
      templateData,
      idempotencyKey: input.idempotencyKey,
    });

    if (!result.sent) {
      await logSend({
        template_name: templateName,
        recipient_email: recipientEmail ?? '',
        status: 'suppressed',
      });
      console.log('Email suppressed', { templateName });
      return { success: false, reason: 'email_suppressed' };
    }

    await logSend({
      template_name: templateName,
      recipient_email: recipientEmail ?? '',
      status: 'sent',
    });
    console.log('Transactional email sent', { templateName });
    return { success: true, sent: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await logSend({
      template_name: templateName,
      recipient_email: recipientEmail ?? '',
      status: 'failed',
      error_message: message.slice(0, 500),
    });
    console.error('Transactional email send failed', { templateName, error: message });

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
