import { z } from 'zod';
import { supabaseAdmin } from '@/integrations/supabase/client.server';

const Body = z.object({
  id: z.string().uuid(),
  action: z.enum(['approve', 'reject', 'request_info']),
  role: z.string().min(1).max(40).optional().nullable(),
  company_id: z.string().uuid().optional().nullable(),
  message: z.string().max(2000).optional().nullable(),
  admin_notes: z.string().max(2000).optional().nullable(),
});

export type SignupRequestDecideInput = z.infer<typeof Body>;

export function validateSignupRequestDecide(data: unknown): SignupRequestDecideInput {
  const parsed = Body.safeParse(data);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error.flatten().fieldErrors));
  return parsed.data;
}

export async function handleSignupRequestDecide(data: SignupRequestDecideInput, context: { userId: string }) {
  const admin = supabaseAdmin;
  const { id, action, role, company_id, message, admin_notes } = data;

  const { data: callerRole } = await admin.from('user_roles').select('role').eq('user_id', context.userId).maybeSingle();
  if (callerRole?.role !== 'admin') throw new Error('Admin only');

  const { data: reqRow } = await admin.from('signup_requests').select('*').eq('id', id).maybeSingle();
  if (!reqRow) throw new Error('Request not found');
  if (reqRow.status === 'approved') throw new Error('Already approved');

  const { data: callerProfile } = await admin.from('profiles').select('email, display_name').eq('user_id', context.userId).maybeSingle();

  const PUBLIC_SITE_URL = process.env['PUBLIC_SITE_URL'] || 'https://inkd.snaponbraces.com';

  if (action === 'request_info') {
    if (!message || message.trim().length < 5) {
      throw new Error('Please include a message for the applicant.');
    }
    const newCount = (reqRow.info_request_count || 0) + 1;
    await admin.from('signup_requests').update({
      status: 'info_requested',
      info_request_message: message,
      info_request_count: newCount,
      admin_notes: admin_notes ?? reqRow.admin_notes,
      reviewed_by: context.userId,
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
    return { ok: true, status: 'info_requested' };
  }

  if (action === 'reject') {
    await admin.from('signup_requests').update({
      status: 'rejected',
      admin_notes: admin_notes ?? message ?? reqRow.admin_notes,
      reviewed_by: context.userId,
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
    return { ok: true, status: 'rejected' };
  }

  // approve
  if (!role) throw new Error('Role is required to approve.');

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
    throw new Error(createErr?.message || 'Failed to create user');
  }
  const newUserId = created.user.id;

  await admin.from('profiles').upsert({
    user_id: newUserId,
    email: reqRow.email,
    display_name: reqRow.full_name,
    phone: `${reqRow.phone_country_code} ${reqRow.phone_number}`,
  }, { onConflict: 'user_id' });

  await admin.from('user_roles').upsert({
    user_id: newUserId,
    role,
  }, { onConflict: 'user_id' });

  await admin.from('signup_requests').update({
    status: 'approved',
    assigned_role: role,
    assigned_company_id: company_id ?? null,
    admin_notes: admin_notes ?? reqRow.admin_notes,
    reviewed_by: context.userId,
    reviewed_at: new Date().toISOString(),
    created_user_id: newUserId,
  }).eq('id', id);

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

  return { ok: true, status: 'approved', user_id: newUserId };
}
