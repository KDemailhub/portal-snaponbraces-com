import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';
import { handleSendTransactionalEmail } from '@/lib/send-transactional-email.server';

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

const BodySchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(160),
  phone_country_code: z.string().trim().regex(/^\+?\d{1,5}$/, 'Invalid country code').max(6),
  phone_number: z.string().trim().min(4).max(24),
  address: z.string().trim().min(3).max(500),
  city: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(60),
  organization: z.string().trim().max(160).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export type SignupRequestSubmitInput = z.infer<typeof BodySchema>;

export function validateSignupRequestSubmit(data: unknown): SignupRequestSubmitInput {
  const parsed = BodySchema.safeParse(data);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  return parsed.data;
}

export async function handleSignupRequestSubmit(p: SignupRequestSubmitInput) {
  const admin = supabaseAdmin;

  const { data: flag } = await admin
    .from('app_feature_flags')
    .select('enabled')
    .eq('name', 'external_signup_requests_enabled')
    .maybeSingle();
  if (flag && flag.enabled === false) {
    throw new Error('Signup requests are currently disabled. Please contact your administrator.');
  }

  const { data: existingProfile } = await admin
    .from('profiles')
    .select('user_id')
    .ilike('email', p.email)
    .maybeSingle();
  if (existingProfile) {
    return { ok: true, deduped: true };
  }

  // Note: request IP/user-agent hashing was based on Deno request headers, which
  // are not directly available inside this server-fn handler context.
  const ip_hash = await sha256('unknown');
  const user_agent = '';

  const cc = p.phone_country_code.startsWith('+') ? p.phone_country_code : `+${p.phone_country_code}`;

  const { data: row, error } = await admin
    .from('signup_requests')
    .insert({
      full_name: p.full_name,
      email: p.email.toLowerCase(),
      phone_country_code: cc,
      phone_number: p.phone_number,
      address: p.address,
      city: p.city,
      title: p.title,
      organization: p.organization || null,
      notes: p.notes || null,
      ip_hash,
      user_agent,
    })
    .select('id')
    .single();

  if (error) {
    if (error.code === '23505') {
      return { ok: true, deduped: true };
    }
    throw new Error(error.message);
  }

  const { data: notifyFlag } = await admin
    .from('app_feature_flags')
    .select('enabled')
    .eq('name', 'notify_admins_on_signup_request')
    .maybeSingle();

  if (notifyFlag?.enabled) {
    const { data: admins } = await admin.from('user_roles').select('user_id').eq('role', 'admin');
    for (const a of (admins || [])) {
      await admin.from('notifications').insert({
        user_id: a.user_id,
        title: 'New signup request',
        body: `${p.full_name} (${p.email}) requested access.`,
        link: '/admin/signup-requests',
        is_read: false,
      });
      const { data: prof } = await admin.from('profiles').select('email, display_name').eq('user_id', a.user_id).maybeSingle();
      if (prof?.email) {
        await handleSendTransactionalEmail({
          templateName: 'signup-request-received',
          recipientEmail: prof.email,
          idempotencyKey: `signup-req-recv-${row.id}-${a.user_id}`,
          templateData: {
            admin_name: prof.display_name || 'Admin',
            applicant_name: p.full_name,
            applicant_email: p.email,
            applicant_phone: `${cc} ${p.phone_number}`,
            applicant_city: p.city,
            applicant_title: p.title,
            applicant_organization: p.organization || '',
          },
        }).catch(() => { /* best-effort */ });
      }
    }
  }

  return { ok: true, id: row.id };
}
