/**
 * Who may be emailed by a signed-in caller.
 *
 * - App administrators may email any address (ad-hoc outreach, new contacts).
 * - Everyone else may only email addresses already tied to records THEY can
 *   see: a profile they may read, a contact on an entity they may read, or a
 *   patient contact on a project they may access. Lookups run as the caller,
 *   so row-level security decides — no arbitrary third-party addresses.
 * Fails closed on any lookup error.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type RecipientDecision = { allowed: true; reason: 'admin' | 'known_contact' } | { allowed: false; reason: string };

export async function decideRecipient(
  supabase: SupabaseClient,
  userId: string,
  recipientEmail: string | undefined,
): Promise<RecipientDecision> {
  const email = (recipientEmail ?? '').trim().toLowerCase();
  if (!email || !email.includes('@')) return { allowed: false, reason: 'recipient_missing' };

  const { data: isAdmin, error: roleErr } = await supabase.rpc('has_role', { _user_id: userId, _role: 'admin' } as never);
  if (roleErr) return { allowed: false, reason: 'role_lookup_failed' };
  if (isAdmin === true) return { allowed: true, reason: 'admin' };

  const checks = await Promise.all([
    supabase.from('profiles').select('user_id').ilike('email', email).limit(1),
    supabase.from('settings_entities').select('id').ilike('email', email).limit(1),
    supabase.from('patients').select('id').ilike('contact_email', email).limit(1),
  ]);
  if (checks.some((c) => c.error)) return { allowed: false, reason: 'recipient_lookup_failed' };
  if (checks.some((c) => (c.data?.length ?? 0) > 0)) return { allowed: true, reason: 'known_contact' };
  return { allowed: false, reason: 'recipient_not_linked' };
}
