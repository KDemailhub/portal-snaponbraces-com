/**
 * signup-request-decide — admin-only.
 * POST { id, action: 'approve'|'reject'|'request_info', role?, company_id?, message?, admin_notes? }
 *
 * - approve: creates an auth user (no password), inserts profile, grants role,
 *   mints an invite/reset link via generateLink, marks the request approved
 *   and sends signup-approved email with the link. The applicant lands on
 *   /reset-password to set their first password.
 * - reject: marks rejected and sends signup-rejected email (with optional reason).
 * - request_info: marks info_requested and sends signup-info-requested email
 *   with the admin's message. reply-to is the admin's email so the applicant
 *   can respond directly.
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
const PUBLIC_SITE_URL = Deno.env.get('PUBLIC_SITE_URL') || 'https://portal.snaponbraces.in';

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const Body = z.object({
  id: z.string().uuid(),
  action: z.enum(['approve', 'reject', 'request_info']),
  role: z.string().min(1).max(40).optional().nullable(),
  company_id: z.string().uuid().optional().nullable(),
  message: z.string().max(2000).optional().nullable(),
  admin_notes: z.string().max(2000).optional().nullable(),
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const auth = req.headers.get('Authorization');
    if (!auth) return json({ error: 'Missing authorization' }, 401);

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE);
    const userClient = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: auth } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) return json({ error: 'Unauthorized' }, 401);

    const { data: callerRole } = await admin.from('user_roles').select('role').eq('user_id', user.id).maybeSingle();
    if (callerRole?.role !== 'admin') return json({ error: 'Admin only' }, 403);

    const raw = await req.json().catch(() => ({}));
    const parsed = Body.safeParse(raw);
    if (!parsed.success) return json({ error: 'Invalid input', detail: parsed.error.flatten().fieldErrors }, 400);
    const { id, action, role, company_id, message, admin_notes } = parsed.data;

    const { data: reqRow } = await admin.from('signup_requests').select('*').eq('id', id).maybeSingle();
    if (!reqRow) return json({ error: 'Request not found' }, 404);
    if (reqRow.status === 'approved') return json({ error: 'Already approved' }, 400);

    const { data: callerProfile } = await admin.from('profiles').select('email, display_name').eq('user_id', user.id).maybeSingle();

    if (action === 'request_info') {
      if (!message || message.trim().length < 5) {
        return json({ error: 'Please include a message for the applicant.' }, 400);
      }
      const newCount = (reqRow.info_request_count || 0) + 1;
      await admin.from('signup_requests').update({
        status: 'info_requested',
        info_request_message: message,
        info_request_count: newCount,
        admin_notes: admin_notes ?? reqRow.admin_notes,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      }).eq('id', id);

      await admin.functions.invoke('send-transactional-email', {
        body: {
          templateName: 'signup-info-requested',
          recipientEmail: reqRow.email,
          replyTo: callerProfile?.email,
          idempotencyKey: `signup-info-${id}-${newCount}`,
          templateData: {
            applicant_name: reqRow.full_name,
            admin_name: callerProfile?.display_name || 'The admin team',
            admin_email: callerProfile?.email || '',
            message,
          },
        },
      });
      return json({ ok: true, status: 'info_requested' });
    }

    if (action === 'reject') {
      await admin.from('signup_requests').update({
        status: 'rejected',
        admin_notes: admin_notes ?? message ?? reqRow.admin_notes,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
      }).eq('id', id);

      await admin.functions.invoke('send-transactional-email', {
        body: {
          templateName: 'signup-rejected',
          recipientEmail: reqRow.email,
          replyTo: callerProfile?.email,
          idempotencyKey: `signup-rej-${id}`,
          templateData: {
            applicant_name: reqRow.full_name,
            reason: message || '',
          },
        },
      });
      return json({ ok: true, status: 'rejected' });
    }

    // approve
    if (!role) return json({ error: 'Role is required to approve.' }, 400);

    // Create auth user with random password (they'll set their own via recovery link)
    const randomPw = crypto.randomUUID() + crypto.randomUUID();
    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email: reqRow.email,
      password: randomPw,
      email_confirm: true,
      user_metadata: {
        display_name: reqRow.full_name,
        title: reqRow.title,
      },
    });
    if (createErr || !created.user) {
      return json({ error: createErr?.message || 'Failed to create user' }, 400);
    }
    const newUserId = created.user.id;

    // Profile insert/update
    await admin.from('profiles').upsert({
      user_id: newUserId,
      email: reqRow.email,
      display_name: reqRow.full_name,
      phone: `${reqRow.phone_country_code} ${reqRow.phone_number}`,
    }, { onConflict: 'user_id' });

    // Role grant
    await admin.from('user_roles').upsert({
      user_id: newUserId,
      role,
    }, { onConflict: 'user_id' });

    // Mark request approved BEFORE sending the link (idempotency on retries)
    await admin.from('signup_requests').update({
      status: 'approved',
      assigned_role: role,
      assigned_company_id: company_id ?? null,
      admin_notes: admin_notes ?? reqRow.admin_notes,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
      created_user_id: newUserId,
    }).eq('id', id);

    // Mint password-setup link (recovery flow -> /reset-password)
    const { data: linkData } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email: reqRow.email,
      options: { redirectTo: `${PUBLIC_SITE_URL}/reset-password` },
    });
    const action_link = linkData?.properties?.action_link || `${PUBLIC_SITE_URL}/reset-password`;

    await admin.functions.invoke('send-transactional-email', {
      body: {
        templateName: 'signup-approved',
        recipientEmail: reqRow.email,
        idempotencyKey: `signup-approved-${id}`,
        templateData: {
          applicant_name: reqRow.full_name,
          role,
          action_link,
          extra_note: message || '',
        },
      },
    });

    return json({ ok: true, status: 'approved', user_id: newUserId });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});