/**
 * ZeroAccessGate — shows ZeroAccessPanel instead of an empty dashboard.
 *
 * Read-only by construction: it counts the projects the signed-in person can
 * already see (the row-level rules do the filtering, exactly as they do
 * everywhere else) and swaps the panel in when that count is zero. It never
 * grants, changes or hides anything a person could otherwise reach.
 *
 * Skipped for platform admins (they see everything by definition) and while a
 * view-as session is open (the database session is still the admin's, so the
 * count would describe the wrong identity).
 */
import { ReactNode, useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { useImpersonation } from '@/hooks/useImpersonation';
import ZeroAccessPanel from './ZeroAccessPanel';

type Contact = { email?: string | null; phone?: string | null; brand_name?: string | null };
type LinkRow = { kind: string; name: string };

export default function ZeroAccessGate({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { role, isAdmin, isPatient } = useRole();
  const { isImpersonating } = useImpersonation();
  const skip = !user || isAdmin || isPatient || isImpersonating;

  const [count, setCount] = useState<number | null>(null);
  const [name, setName] = useState<string>('');
  const [contact, setContact] = useState<Contact>({});
  const [admins, setAdmins] = useState(0);
  /** What the account IS linked to. Empty = nothing linked; non-empty = linked but idle. */
  const [links, setLinks] = useState<LinkRow[]>([]);

  const check = useCallback(async () => {
    if (skip) { setCount(null); return; }
    const [projects, profile, settings, adminCount, linkRows] = await Promise.all([
      supabase.rpc('user_visible_project_count', { _user: user!.id } as never),
      supabase.from('profiles').select('display_name').eq('user_id', user!.id).maybeSingle(),
      supabase.from('app_settings').select('value').eq('key', 'org_profile').maybeSingle(),
      supabase.rpc('reachable_admin_count' as never),
      supabase.rpc('user_access_links' as never, { _user: user!.id } as never),
    ]);
    // One shared definition (Circle access included). A failed read must never lock the page.
    setCount(projects.error ? 1 : ((projects.data as number | null) ?? 0));
    setName((profile.data?.display_name as string | null) || user!.email || 'your account');
    setContact(((settings.data?.value as Contact | null) ?? {}) as Contact);
    setAdmins(adminCount.error ? 0 : ((adminCount.data as number | null) ?? 0));
    // A failed read must not claim "nothing is linked" — that is the wrong message,
    // and the wrong message sends someone to an administrator with nothing to fix.
    setLinks(linkRows.error ? [{ kind: 'unknown', name: '' }] : ((linkRows.data as LinkRow[] | null) ?? []));
  }, [skip, user]);

  useEffect(() => { void check(); }, [check]);

  if (skip || count === null || count > 0) return <>{children}</>;

  // One record can be reached two ways (a clinic assignment AND that clinic's
  // auto-Circle). Name the record once — "X and X" reads as a bug.
  const named = [...new Set(links.map(l => (l.name ?? '').trim()).filter(Boolean))];

  return (
    <ZeroAccessPanel
      personName={name}
      role={role}
      linkedNames={named}
      adminEmail={contact.email ?? null}
      adminPhone={contact.phone ?? null}
      reachableAdmins={admins}
      onRecheck={() => void check()}
    />
  );
}