/**
 * send-consent-otp — issues a 6-digit OTP for Tier-1 e-signature flow.
 * Public token-flow analogue but requires clinic staff JWT (auth middleware).
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';

export interface SendConsentOtpInput {
  patientId: string;
  channel: 'email';
  destination: string;
  signerName: string;
  renderedHtml: string;
}

export function validateSendConsentOtp(data: unknown): SendConsentOtpInput {
  const d = (data ?? {}) as Partial<SendConsentOtpInput>;
  if (!d.patientId || !d.channel || !d.destination) throw new Error('missing_fields');
  if (d.channel !== 'email') throw new Error('Email verification only');
  if (!d.signerName?.trim() || !d.renderedHtml || d.renderedHtml.length > 1000000) throw new Error('Document and signer are required');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.destination)) throw new Error('Invalid email');
  return { patientId: d.patientId, channel: d.channel, destination: d.destination.trim(), signerName: d.signerName.trim(), renderedHtml: d.renderedHtml };
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleSendConsentOtp(input: SendConsentOtpInput, context: { supabase: SupabaseClient<Database>; userId: string }) {
  const { data: access, error: accessError } = await context.supabase.rpc('can_access_patient', { _user_id: context.userId, _patient_id: input.patientId });
  const results = await Promise.all([
    context.supabase.rpc('has_role', { _user_id: context.userId, _role: 'admin' }),
    context.supabase.rpc('has_permission', { _user_id: context.userId, _module: 'clinical', _action: 'approve' }),
    context.supabase.rpc('has_permission', { _user_id: context.userId, _module: 'clinical', _action: 'edit', _resource: 'consents' }),
    context.supabase.rpc('has_permission', { _user_id: context.userId, _module: 'clinical', _action: 'edit' }),
  ]);
  if (accessError || access !== true || !results.some(r => !r.error && r.data === true)) throw new Error('Consent signing is not permitted');
  // Non-admin mail is restricted to the linked, RLS-readable patient contact.
  const { data: patient, error: patientError } = await context.supabase.from('patients').select('patient_email').eq('id', input.patientId).eq('is_deleted', false).single();
  if (patientError || !patient || (results[0]?.data !== true && patient.patient_email?.toLowerCase() !== input.destination.toLowerCase())) throw new Error('Use the project patient’s saved email');
  const supabase = supabaseAdmin;
  const random = crypto.getRandomValues(new Uint32Array(1));
  const code = String(100000 + (random[0] ?? 0) % 900000);
  const hash = await sha256(code);

  const { data: row, error } = await supabase
    .from('consent_otps')
    .insert({ patient_id: input.patientId, channel: input.channel, destination: input.destination, code_hash: hash, created_by: context.userId, signer_name: input.signerName, content_hash: await sha256(input.renderedHtml) })
    .select('id')
    .single();
  if (error || !row) throw new Error(error?.message || 'Could not create verification code');

  if (input.channel === 'email') {
    try {
      const result = await handleSendTransactionalEmail({
        templateName: 'consent-otp',
        recipientEmail: input.destination,
        idempotencyKey: `consent-otp-${row.id}`,
        templateData: { code, signerName: input.signerName || 'there' },
      });
      if (!result.success) throw new Error('Email verification is unavailable until sender setup is complete');
    } catch (e) {
      await supabase.from('consent_otps').delete().eq('id', row.id);
      throw e;
    }
  }

  return { ok: true, otpId: row.id };
}
