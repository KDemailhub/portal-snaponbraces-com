/**
 * send-transactional-email — enqueues to Lovable Emails queue.
 * Ported from supabase/functions/send-transactional-email/index.ts.
 * NOTE: the deployed Supabase copy of this function must remain, since
 * server-side callers (e.g. event-dispatcher) still invoke it directly.
 */
import * as React from 'react';
import { renderAsync } from '@react-email/components';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { TEMPLATES } from '@/lib/email-templates/registry';
import { SHARE_BASE_URL } from '@/lib/share-utils';

const SITE_NAME = 'Snap-on Braces Portal';
const SENDER_DOMAIN = 'info.inkd.snaponbraces.com';
const FROM_ADDRESS = `${SITE_NAME} <notify@${SENDER_DOMAIN}>`;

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

function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function appendUnsubscribeFooter(html: string, text: string, token: string, unsubscribeBaseUrl: string): { html: string; text: string } {
  const url = `${unsubscribeBaseUrl}?token=${token}`;
  const footerHtml = `<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5e7eb;font-family:Arial,sans-serif;font-size:12px;color:#6b7280;text-align:center;"><a href="${url}" style="color:#6b7280;text-decoration:underline;">Unsubscribe from these notifications</a></div>`;
  const footerText = `\n\n---\nUnsubscribe: ${url}\n`;
  const injectedHtml = html.includes('</body>')
    ? html.replace('</body>', `${footerHtml}</body>`)
    : html + footerHtml;
  return { html: injectedHtml, text: text + footerText };
}

export async function handleSendTransactionalEmail(input: SendTransactionalEmailInput) {
  const supabaseUrl = process.env['SUPABASE_URL'];
  if (!supabaseUrl) {
    console.error('Missing required environment variables');
    throw new Error('Server configuration error');
  }
  // Branded, same-domain unsubscribe page (the old backend URL no longer exists).
  const unsubscribeBaseUrl = `${SHARE_BASE_URL}/unsubscribe`;

  const { templateName, recipientEmail, templateData = {} } = input;
  const messageId = crypto.randomUUID();
  const idempotencyKey = input.idempotencyKey || messageId;

  const template = TEMPLATES[templateName];
  if (!template) {
    console.error('Template not found in registry', { templateName });
    throw new Error(`Template '${templateName}' not found. Available: ${Object.keys(TEMPLATES).join(', ')}`);
  }

  const effectiveRecipient = template.to || recipientEmail;
  if (!effectiveRecipient) {
    throw new Error('recipientEmail is required (unless the template defines a fixed recipient)');
  }

  const supabase = supabaseAdmin;

  // 2. Check suppression list (fail-closed)
  const { data: suppressed, error: suppressionError } = await supabase
    .from('suppressed_emails')
    .select('id')
    .eq('email', effectiveRecipient.toLowerCase())
    .maybeSingle();

  if (suppressionError) {
    console.error('Suppression check failed — refusing to send', { error: suppressionError, effectiveRecipient });
    throw new Error('Failed to verify suppression status');
  }

  if (suppressed) {
    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: templateName,
      recipient_email: effectiveRecipient,
      status: 'suppressed',
    });
    console.log('Email suppressed', { effectiveRecipient, templateName });
    return { success: false, reason: 'email_suppressed' };
  }

  // 3. Get or create unsubscribe token
  const normalizedEmail = effectiveRecipient.toLowerCase();
  let unsubscribeToken: string;

  const { data: existingToken, error: tokenLookupError } = await supabase
    .from('email_unsubscribe_tokens')
    .select('token, used_at')
    .eq('email', normalizedEmail)
    .maybeSingle();

  if (tokenLookupError) {
    console.error('Token lookup failed', { error: tokenLookupError, email: normalizedEmail });
    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: templateName,
      recipient_email: effectiveRecipient,
      status: 'failed',
      error_message: 'Failed to look up unsubscribe token',
    });
    throw new Error('Failed to prepare email');
  }

  if (existingToken && !existingToken.used_at) {
    unsubscribeToken = existingToken.token;
  } else if (!existingToken) {
    unsubscribeToken = generateToken();
    const { error: tokenError } = await supabase
      .from('email_unsubscribe_tokens')
      .upsert(
        { token: unsubscribeToken, email: normalizedEmail },
        { onConflict: 'email', ignoreDuplicates: true },
      );

    if (tokenError) {
      console.error('Failed to create unsubscribe token', { error: tokenError });
      await supabase.from('email_send_log').insert({
        message_id: messageId,
        template_name: templateName,
        recipient_email: effectiveRecipient,
        status: 'failed',
        error_message: 'Failed to create unsubscribe token',
      });
      throw new Error('Failed to prepare email');
    }

    const { data: storedToken, error: reReadError } = await supabase
      .from('email_unsubscribe_tokens')
      .select('token')
      .eq('email', normalizedEmail)
      .maybeSingle();

    if (reReadError || !storedToken) {
      console.error('Failed to read back unsubscribe token after upsert', { error: reReadError, email: normalizedEmail });
      await supabase.from('email_send_log').insert({
        message_id: messageId,
        template_name: templateName,
        recipient_email: effectiveRecipient,
        status: 'failed',
        error_message: 'Failed to confirm unsubscribe token storage',
      });
      throw new Error('Failed to prepare email');
    }
    unsubscribeToken = storedToken.token;
  } else {
    console.warn('Unsubscribe token already used but email not suppressed', { email: normalizedEmail });
    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: templateName,
      recipient_email: effectiveRecipient,
      status: 'suppressed',
      error_message: 'Unsubscribe token used but email missing from suppressed list',
    });
    return { success: false, reason: 'email_suppressed' };
  }

  // 4. Render React Email template to HTML and plain text
  const html = await renderAsync(React.createElement(template.component, templateData));
  const plainText = await renderAsync(React.createElement(template.component, templateData), { plainText: true });

  const resolvedSubject = typeof template.subject === 'function' ? template.subject(templateData) : template.subject;

  const { html: finalHtml, text: finalText } = appendUnsubscribeFooter(html, plainText, unsubscribeToken, unsubscribeBaseUrl);

  await supabase.from('email_send_log').insert({
    message_id: messageId,
    template_name: templateName,
    recipient_email: effectiveRecipient,
    status: 'pending',
  });

  const { error: enqueueError } = await supabase.rpc('enqueue_email', {
    queue_name: 'transactional_emails',
    payload: {
      message_id: messageId,
      to: effectiveRecipient,
      from: FROM_ADDRESS,
      sender_domain: SENDER_DOMAIN,
      subject: resolvedSubject,
      html: finalHtml,
      text: finalText,
      purpose: 'transactional',
      label: templateName,
      idempotency_key: idempotencyKey,
      unsubscribe_token: unsubscribeToken,
      queued_at: new Date().toISOString(),
    },
  });

  if (enqueueError) {
    console.error('Enqueue failed', { error: enqueueError, templateName, effectiveRecipient });
    await supabase.from('email_send_log').insert({
      message_id: messageId,
      template_name: templateName,
      recipient_email: effectiveRecipient,
      status: 'failed',
      error_message: `Enqueue: ${enqueueError.message}`.slice(0, 500),
    });
    throw new Error('Failed to queue email');
  }

  console.log('Transactional email queued', { templateName, effectiveRecipient, messageId });

  return { success: true, queued: true, message_id: messageId };
}
