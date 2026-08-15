/**
 * useOrgRole — the signed-in person's ORGANISATION roles.
 *
 * Global role (user_roles) says WHAT someone may do; organisation role
 * (entity_users, resolved by public.org_role_of) says WHERE. An organisation
 * owner reaches their own organisation's tabs on a perfectly ordinary global
 * role — that is the whole point of this hook.
 *
 * Reads public.my_org_roles(), which returns one row per organisation the
 * caller belongs to. Removed memberships (entity_users.removed_at) are already
 * excluded inside org_role_of.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export type OrgRole = 'owner' | 'admin' | 'manager' | 'member' | 'viewer';

/** Roles that may administer their own organisation. */
export const ORG_LEAD_ROLES: OrgRole[] = ['owner', 'admin'];

export type OrgMembership = { org_id: string; org_name: string; role: OrgRole };

type Ctx = {
  memberships: OrgMembership[];
  loading: boolean;
  /** Role in one organisation, or null when not a member. */
  roleFor: (orgId: string | null | undefined) => OrgRole | null;
  /** Owner or admin of that organisation. */
  isLeadOf: (orgId: string | null | undefined) => boolean;
  /** Owner or admin of at least one organisation. */
  isAnyOrgLead: boolean;
  reload: () => void;
};

const OrgRoleContext = createContext<Ctx | null>(null);

export function useOrgRole(): Ctx {
  const ctx = useContext(OrgRoleContext);
  if (ctx) return ctx;
  return useOrgRoleQuery();
}

export function useOrgRoleQuery(): Ctx {
  const { user, loading: authLoading } = useAuth();
  const [memberships, setMemberships] = useState<OrgMembership[]>([]);
  const [loading, setLoading] = useState(true);
  const [key, setKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    if (authLoading) return;
    if (!user) { setMemberships([]); setLoading(false); return; }
    (async () => {
      const { data } = await supabase.rpc('my_org_roles');
      if (cancelled) return;
      setMemberships(((data as OrgMembership[]) ?? []).filter((r) => Boolean(r.role)));
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [user, authLoading, key]);

  const roleFor = useCallback(
    (orgId: string | null | undefined) =>
      (orgId ? memberships.find((m) => m.org_id === orgId)?.role ?? null : null),
    [memberships],
  );
  const isLeadOf = useCallback(
    (orgId: string | null | undefined) => {
      const r = roleFor(orgId);
      return r ? ORG_LEAD_ROLES.includes(r) : false;
    },
    [roleFor],
  );
  const isAnyOrgLead = useMemo(
    () => memberships.some((m) => ORG_LEAD_ROLES.includes(m.role)),
    [memberships],
  );

  return { memberships, loading, roleFor, isLeadOf, isAnyOrgLead, reload: () => setKey((k) => k + 1) };
}

export function OrgRoleProvider({ children }: { children: React.ReactNode }) {
  const value = useOrgRoleQuery();
  return <OrgRoleContext.Provider value={value}>{children}</OrgRoleContext.Provider>;
}
