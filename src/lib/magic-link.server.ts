/**
 * Magic-link sign-in — patients and external doctors ONLY.
 *
 * Staff and admins must keep using a password (plus MFA where enabled), so the
 * eligibility test is deny-by-default and most-restrictive-wins: if the account
 * holds ANY role outside the allow-list, the link is refused even when it also
 * holds an eligible role.
 *
 * The reply is deliberately uniform ("if that address can use a link, one is on
 * its way") so this endpoint cannot be used to enumerate accounts or discover
 * who is staff.
 */
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/integrations/supabase/types';
import { SITE_URL } from '@/lib/email-templates/brand';

/** The only roles that may sign in with an emailed link. */
export const MAGIC_LINK_ROLES = ['patient', 'doctor'] as const;

export interface MagicLinkInput {
  email: string;
  /** Where to land after the link is used. Path or same-site absolute URL. */
  redirectTo?: string;
}

export function validateMagicLinkInput(data: unknown): MagicLinkInput {
  const d = (data ?? {}) as Record<string, unknown>;
  const email = typeof d.email === 'string' ? d.email.trim().toLowerCase() : '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('A valid email address is required');
  }
  const redirectTo = typeof d.redirectTo === 'string' ? d.redirectTo : undefined;
  return { email, redirectTo };
}

/** Only same-site destinations are ever handed to the auth provider. */
function safeRedirect(redirectTo?: string): string {
  const base = SITE_URL.replace(/\/$/, '');
  if (!redirectTo) return base + '/';
  if (redirectTo.startsWith('/')) return base + redirectTo;
  try {
    const url = new URL(redirectTo);
    const allowed =
      url.host === new URL(base).host ||
      url.host.endsWith('.lovable.app') ||
      url.hostname === 'localhost';
    if (allowed) return url.toString();
  } catch {
    /* fall through to the safe default */
  }
  return base + '/';
}

export interface MagicLinkResult {
  /** Always the same shape — never reveals whether the address exists. */
  ok: true;
  message: string;
}

const UNIFORM: MagicLinkResult = {
  ok: true,
  message: 'If that address can sign in with a link, one is on its way. Check your inbox.',
};

export async function handleMagicLinkRequest(input: MagicLinkInput): Promise<MagicLinkResult> {
  const { supabaseAdmin } = await import('@/integrations/supabase/client.server');

  // Resolve the account by email without exposing the lookup to the caller.
  const { data: profile } = await supabaseAdmin
    .from('profiles')
    .select('user_id, email')
    .ilike('email', input.email)
    .maybeSingle();

  if (!profile?.user_id) return UNIFORM;

  const { data: roleRows, error: roleErr } = await supabaseAdmin
    .from('user_roles')
    .select('role')
    .eq('user_id', profile.user_id);

  if (roleErr) return UNIFORM;

  const roles = (roleRows ?? []).map((r) => String(r.role));
  // Deny-by-default: no roles at all, or any role outside the allow-list.
  const eligible =
    roles.length > 0 && roles.every((r) => (MAGIC_LINK_ROLES as readonly string[]).includes(r));
  if (!eligible) return UNIFORM;

  // Sending goes through the publishable-key client so the mail follows the
  // normal auth-email path (branded templates via the auth email webhook).
  const anon = createClient<Database>(
    process.env['SUPABASE_URL']!,
    process.env['SUPABASE_PUBLISHABLE_KEY']!,
    { auth: { storage: undefined, persistSession: false, autoRefreshToken: false } },
  );

  await anon.auth.signInWithOtp({
    email: input.email,
    options: {
      shouldCreateUser: false,
      emailRedirectTo: safeRedirect(input.redirectTo),
    },
  });

  return UNIFORM;
}
