/**
 * validate-license — authenticated user redeems a signed license token to
 * gain the admin role.
 * Ported from supabase/functions/validate-license/index.ts.
 */
import { supabaseAdmin } from '@/integrations/supabase/client.server';

export interface ValidateLicenseInput {
  license_token: string;
}

export function validateValidateLicense(data: unknown): ValidateLicenseInput {
  const d = (data ?? {}) as Partial<ValidateLicenseInput>;
  if (!d.license_token) throw new Error('Please enter your licence code.');
  return { license_token: d.license_token };
}

export async function handleValidateLicense(
  body: ValidateLicenseInput,
  context: { userId: string; claims: { email?: string } },
) {
  const userId = context.userId;
  const userEmail = context.claims?.email;
  if (!userEmail) throw new Error('No email on user');

  const serviceKey = process.env['SUPABASE_SERVICE_ROLE_KEY']!;
  const secret = process.env['ADMIN_LICENSE_SECRET'] || serviceKey;

  let parsed: { email?: string; issued_at?: string; signature?: string };
  try {
    parsed = JSON.parse(Buffer.from(body.license_token.trim(), 'base64').toString('utf-8'));
  } catch {
    throw new Error("We couldn't read this licence code. Please check it and try again.");
  }

  if (!parsed.email || !parsed.issued_at || !parsed.signature) {
    throw new Error('This licence code is incomplete. Please ask for a new code.');
  }

  if (parsed.email.toLowerCase() !== userEmail.toLowerCase()) {
    throw new Error('This licence code is for a different email address. Please sign in with that address.');
  }

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(parsed.email + parsed.issued_at));
  const expectedSig = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  if (parsed.signature.toLowerCase() !== expectedSig.toLowerCase()) {
    throw new Error('This licence code is not valid. Please ask for a new code.');
  }

  const admin = supabaseAdmin;
  await admin.from('user_roles').delete().eq('user_id', userId);
  await admin.from('user_roles').insert({ user_id: userId, role: 'admin' });

  return { success: true, role: 'admin' as const };
}
