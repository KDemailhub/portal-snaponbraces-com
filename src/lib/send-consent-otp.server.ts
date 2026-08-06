/**
 * send-consent-otp — issues a 6-digit OTP for Tier-1 e-signature flow.
 * Public token-flow analogue but requires clinic staff JWT (auth middleware).
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';

export interface SendConsentOtpInput {
  patientId: string;
  channel: 'email' | 'sms';
  destination: string;
  signerName?: string;
}

export function validateSendConsentOtp(data: unknown): SendConsentOtpInput {
  const d = (data ?? {}) as Partial<SendConsentOtpInput>;
  if (!d.patientId || !d.channel || !d.destination) throw new Error('missing_fields');
  if (d.channel !== 'email' && d.channel !== 'sms') throw new Error('bad_channel');
  return { patientId: d.patientId, channel: d.channel, destination: d.destination, signerName: d.signerName };
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function handleSendConsentOtp(input: SendConsentOtpInput) {
  const supabase = supabaseAdmin;
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const hash = await sha256(code);

  const { data: row, error } = await supabase
    .from('consent_otps')
    .insert({ patient_id: input.patientId, channel: input.channel, destination: input.destination, code_hash: hash })
    .select('id')
    .single();
  if (error) throw new Error(error.message);

  if (input.channel === 'email') {
    try {
      await handleSendTransactionalEmail({
        templateName: 'consent-otp',
        recipientEmail: input.destination,
        idempotencyKey: `consent-otp-${row.id}`,
        templateData: { code, signerName: input.signerName || 'there' },
      });
    } catch (e) {
      console.warn('[send-consent-otp] email send failed', e);
    }
  }

  return { ok: true, otpId: row.id };
}
