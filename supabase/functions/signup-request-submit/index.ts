/**
 * signup-request-submit — public (verify_jwt=false).
 * POST { full_name, email, phone_country_code, phone_number, address, city, title, organization?, notes? }
 *
 * Writes a row to public.signup_requests. If feature flag
 * `notify_admins_on_signup_request` is on, also notifies admins + sends
 * one queued email per admin via send-transactional-email.
 */
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { z } from 'https://esm.sh/zod@3.23.8';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

async function sha256(s: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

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

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const raw = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(raw);
    if (!parsed.success) {
      return json({ error: 'Invalid input', detail: parsed.error.flatten().fieldErrors }, 400);
    }
    const p = parsed.data;
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);

    // Public flag gate
    const { data: flag } = await admin
      .from('app_feature_flags')
      .select('enabled')
      .eq('name', 'external_signup_requests_enabled')
      .maybeSingle();
    if (flag && flag.enabled === false) {
      return json({ error: 'Signup requests are currently disabled. Please contact your administrator.' }, 403);
    }

    // Already a user? Politely refuse so we don't reveal account existence sharply.
    const { data: existingProfile } = await admin
      .from('profiles')
      .select('user_id')
      .ilike('email', p.email)
      .maybeSingle();
    if (existingProfile) {
      return json({ ok: true, deduped: true }); // pretend success
    }

    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const ip_hash = await sha256(ip);
    const user_agent = (req.headers.get('user-agent') || '').slice(0, 400);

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
        // active request already exists for this email
        return json({ ok: true, deduped: true });
      }
      return json({ error: error.message }, 400);
    }

    // Optional admin pings (only when the toggle is on)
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
        // Find admin email
        const { data: prof } = await admin.from('profiles').select('email, display_name').eq('user_id', a.user_id).maybeSingle();
        if (prof?.email) {
          await admin.functions.invoke('send-transactional-email', {
            body: {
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
            },
          }).catch(() => { /* best-effort */ });
        }
      }
    }

    return json({ ok: true, id: row.id });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});