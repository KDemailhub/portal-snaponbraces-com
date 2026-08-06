/** handle-email-unsubscribe — public token-based unsubscribe flow. */
import { supabaseAdmin } from '@/integrations/supabase/client.server';

export interface HandleEmailUnsubscribeInput { token: string; }

export function validateHandleEmailUnsubscribe(data: unknown): HandleEmailUnsubscribeInput {
  const d = (data ?? {}) as Partial<HandleEmailUnsubscribeInput>;
  if (!d.token) throw new Error('Token is required');
  return { token: d.token };
}

export async function handleValidateUnsubscribeToken(input: HandleEmailUnsubscribeInput) {
  const supabase = supabaseAdmin;
  const { data: tokenRecord, error: lookupError } = await supabase
    .from('email_unsubscribe_tokens')
    .select('*')
    .eq('token', input.token)
    .maybeSingle();
  if (lookupError || !tokenRecord) throw new Error('Invalid or expired token');
  if (tokenRecord.used_at) return { valid: false, reason: 'already_unsubscribed' };
  return { valid: true };
}

export async function handleProcessUnsubscribe(input: HandleEmailUnsubscribeInput) {
  const supabase = supabaseAdmin;
  const { data: tokenRecord, error: lookupError } = await supabase
    .from('email_unsubscribe_tokens')
    .select('*')
    .eq('token', input.token)
    .maybeSingle();
  if (lookupError || !tokenRecord) throw new Error('Invalid or expired token');
  if (tokenRecord.used_at) return { valid: false, reason: 'already_unsubscribed' };

  const { data: updated, error: updateError } = await supabase
    .from('email_unsubscribe_tokens')
    .update({ used_at: new Date().toISOString() })
    .eq('token', input.token)
    .is('used_at', null)
    .select()
    .maybeSingle();

  if (updateError) {
    console.error('Failed to mark token as used', { error: updateError, token: input.token });
    throw new Error('Failed to process unsubscribe');
  }
  if (!updated) return { success: false, reason: 'already_unsubscribed' };

  const { error: suppressError } = await supabase
    .from('suppressed_emails')
    .upsert({ email: tokenRecord.email.toLowerCase(), reason: 'unsubscribe' }, { onConflict: 'email' });

  if (suppressError) {
    console.error('Failed to suppress email', { error: suppressError, email: tokenRecord.email });
    throw new Error('Failed to process unsubscribe');
  }

  console.log('Email unsubscribed', { email: tokenRecord.email });
  return { success: true };
}
