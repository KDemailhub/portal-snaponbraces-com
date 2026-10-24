/**
 * Create (or re-send) a project's patient portal login.
 *
 * Who may do this: an administrator, or organisation staff who hold clinical
 * edit permission AND can already see this project. Both checks run as the
 * caller (RLS-aware) before the privileged client is touched.
 *
 * The login only ever holds the `patient` role and a single assignment to
 * this project, so it can reach nothing else. An address that already belongs
 * to a staff/other account is refused rather than mixed with a patient role.
 * The patient gets in with an emailed sign-in link — no password is shared.
 */
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SITE_URL } from '@/lib/email-templates/brand';

const Schema = z.object({
  patientId: z.string().uuid(),
  email: z.string().trim().toLowerCase().email().max(254),
});
export type PatientLoginInput = z.infer<typeof Schema>;
export function validatePatientLogin(d: unknown): PatientLoginInput {
  const p = Schema.safeParse(d);
  if (!p.success) throw new Error('A valid email address is required');
  return p.data;
}

export async function assertCanCreatePatientLogin(
  supabase: SupabaseClient, userId: string, patientId: string,
): Promise<void> {
  const [perm, access] = await Promise.all([
    supabase.rpc('has_permission', { _user: userId, _module: 'clinical', _action: 'edit' } as never),
    supabase.rpc('can_access_patient', { _user_id: userId, _patient_id: patientId } as never),
  ]);
  const { data: isAdmin } = await supabase.rpc('has_role', { _user_id: userId, _role: 'admin' } as never);
  if (isAdmin === true) return;
  if (perm.error || access.error) throw new Error('Could not confirm your access');
  if (perm.data !== true || access.data !== true) {
    throw new Error('You need clinical access to this project to create its patient login');
  }
}

export async function handleCreatePatientLogin(
  input: PatientLoginInput,
  ctx: { supabase: SupabaseClient; userId: string },
) {
  await assertCanCreatePatientLogin(ctx.supabase, ctx.userId, input.patientId);
  const { supabaseAdmin: admin } = await import('@/integrations/supabase/client.server');

  const { data: patient } = await admin.from('patients')
    .select('id, patient_name, contact_email').eq('id', input.patientId).maybeSingle();
  if (!patient) throw new Error('Project not found');

  const { data: existing } = await admin.from('profiles')
    .select('user_id').ilike('email', input.email).maybeSingle();

  let userId = existing?.user_id as string | undefined;
  let created = false;
  if (userId) {
    const { data: roles } = await admin.from('user_roles').select('role').eq('user_id', userId).limit(100);
    const r = (roles ?? []).map((x) => String(x.role));
    if (r.some((x) => x !== 'patient')) {
      throw new Error('This email belongs to a staff account. Use a different email for the patient.');
    }
    if (!r.includes('patient')) {
      await admin.from('user_roles').insert({ user_id: userId, role: 'patient' } as never);
    }
  } else {
    const { data: u, error } = await admin.auth.admin.createUser({
      email: input.email, email_confirm: true,
      user_metadata: { display_name: patient.patient_name },
    });
    if (error || !u.user) throw new Error(error?.message || 'Could not create the login');
    userId = u.user.id;
    created = true;
    try {
      const { error: rErr } = await admin.from('user_roles').insert({ user_id: userId, role: 'patient' } as never);
      if (rErr) throw rErr;
      const { error: pErr } = await admin.from('profiles').upsert(
        { user_id: userId, email: input.email, display_name: patient.patient_name } as never,
        { onConflict: 'user_id' });
      if (pErr) throw pErr;
    } catch (e) {
      await admin.from('user_roles').delete().eq('user_id', userId);
      await admin.auth.admin.deleteUser(userId).catch(() => {});
      throw new Error('Could not create the login');
    }
  }

  const { data: link } = await admin.from('user_assignments').select('id')
    .eq('user_id', userId).eq('assignment_type', 'patient').eq('assignment_value', patient.id).maybeSingle();
  if (!link) {
    const { error: aErr } = await admin.from('user_assignments').insert({
      user_id: userId, assignment_type: 'patient', assignment_value: patient.id,
      assigned_by: ctx.userId, is_primary: true,
    } as never);
    if (aErr) {
      if (created) {
        await admin.from('user_roles').delete().eq('user_id', userId);
        await admin.auth.admin.deleteUser(userId).catch(() => {});
      }
      throw new Error('Could not link the login to this project');
    }
  }
  if (!patient.contact_email) {
    await admin.from('patients').update({ contact_email: input.email } as never).eq('id', patient.id);
  }

  // Emailed sign-in link through the normal branded auth email.
  const { createClient } = await import('@supabase/supabase-js');
  const anon = createClient(process.env['SUPABASE_URL']!, process.env['SUPABASE_PUBLISHABLE_KEY']!,
    { auth: { persistSession: false, autoRefreshToken: false } });
  const { error: otpErr } = await anon.auth.signInWithOtp({
    email: input.email,
    options: { shouldCreateUser: false, emailRedirectTo: SITE_URL.replace(/\/$/, '') + '/' },
  });

  await admin.from('audit_logs').insert({
    action: created ? 'Create Patient Login' : 'Resend Patient Login', target_type: 'patient',
    target_id: patient.id, target_name: patient.patient_name, user_id: ctx.userId,
    details: `Portal login for ${input.email}`,
  } as never);

  return { created, linkSent: !otpErr, userId };
}
