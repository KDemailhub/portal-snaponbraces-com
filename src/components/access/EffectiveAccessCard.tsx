/**
 * EffectiveAccessCard — every app area and what this person can actually do
 * there, read from the live database decision (public.effective_module_access,
 * which calls has_permission and the organisation switch). Nothing here is
 * re-derived in the browser, so it can never disagree with what is enforced.
 * Shows every module, so none is silently left out.
 */
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { ReadFailure } from '@/components/ui/read-failure';

type Row = {
  module: string; org_enabled: boolean; can_view: boolean; can_create: boolean; can_edit: boolean;
  can_approve: boolean; can_delete: boolean; can_manage: boolean; resource_rows: number;
};

const LABELS: Record<string, string> = {
  aligner_manufacturing: 'Aligner manufacturing', aligner_tracking: 'Aligner tracking', analytics: 'Analytics',
  appointments: 'Appointments', assets: 'Files & assets', audit: 'Audit log', case_planning: 'Case planning',
  clinical: 'Clinical records', communications: 'Messages', critical_transitions: 'Critical steps', crm: 'CRM',
  delegation: 'Hand-over', design: 'Design', dispatch: 'Dispatch', finance: 'Finance', inventory: 'Inventory',
  invoicing: 'Billing & invoices', kanban: 'Board', kiosk: 'Kiosk', knowledge: 'Knowledge base', presets: 'Presets',
  production: 'Production', settings: 'Settings', sharing: 'Share links', storefront: 'Shop', terminology: 'Terminology',
  tools: 'Tools', vendor: 'Vendors',
};

type Level = 'off' | 'none' | 'view' | 'partial' | 'full' | 'switch';
const LEVEL: Record<Level, { label: string; variant: 'default' | 'secondary' | 'outline' | 'destructive' }> = {
  full: { label: 'Full', variant: 'default' },
  partial: { label: 'Can work', variant: 'default' },
  view: { label: 'View only', variant: 'secondary' },
  switch: { label: 'On for organisation', variant: 'secondary' },
  none: { label: 'No access', variant: 'outline' },
  off: { label: 'Switched off for organisation', variant: 'outline' },
};

function levelOf(r: Row, hasGrid: boolean): Level {
  if (!r.org_enabled) return 'off';
  if (!hasGrid) return 'switch';
  const writes = [r.can_create, r.can_edit, r.can_approve, r.can_delete].filter(Boolean).length;
  if (r.can_manage && writes >= 2) return 'full';
  if (writes > 0 || r.can_manage) return 'partial';
  if (r.can_view) return 'view';
  return 'none';
}

export default function EffectiveAccessCard({ userId }: { userId: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [gridModules, setGridModules] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [key, setKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setRows(null); setError(null);
    void Promise.all([
      supabase.rpc('effective_module_access' as never, { _user: userId } as never),
      supabase.from('permissions').select('module').limit(2000),
    ]).then(([a, p]) => {
      if (cancelled) return;
      if (a.error || p.error) { setError((a.error ?? p.error)?.message ?? 'Could not read access'); return; }
      setGridModules(new Set(((p.data ?? []) as { module: string }[]).map((x) => x.module)));
      setRows((a.data ?? []) as unknown as Row[]);
    });
    return () => { cancelled = true; };
  }, [userId, key]);

  const grouped = useMemo(() => {
    const order: Level[] = ['full', 'partial', 'switch', 'view', 'none', 'off'];
    return (rows ?? [])
      .map((r) => ({ r, level: levelOf(r, gridModules.has(r.module)) }))
      .sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level) || a.r.module.localeCompare(b.r.module));
  }, [rows, gridModules]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">What they can use</CardTitle>
        <p className="text-xs text-muted-foreground">
          Every area, as the system enforces it right now: organisation switch first, then all their roles together, then any exceptions. Tap an area for detail.
        </p>
      </CardHeader>
      <CardContent>
        {error ? <ReadFailure what="effective access" detail={error} onRetry={() => setKey((k) => k + 1)} />
          : !rows ? <Skeleton className="h-24 w-full" />
          : (
            <div className="flex flex-wrap gap-1.5">
              {grouped.map(({ r, level }) => (
                <button key={r.module} type="button" onClick={() => setOpen(open === r.module ? null : r.module)}
                  className="text-left" aria-expanded={open === r.module}>
                  <Badge variant={LEVEL[level].variant} className={level === 'off' || level === 'none' ? 'opacity-60' : ''}>
                    {LABELS[r.module] ?? r.module} · {LEVEL[level].label}
                  </Badge>
                </button>
              ))}
            </div>
          )}
        {open && rows && (() => {
          const r = rows.find((x) => x.module === open);
          if (!r) return null;
          const hasGrid = gridModules.has(r.module);
          const acts: [string, boolean][] = [['View', r.can_view], ['Create', r.can_create], ['Edit', r.can_edit], ['Approve', r.can_approve], ['Delete', r.can_delete], ['Manage', r.can_manage]];
          return (
            <div className="mt-3 rounded-md border p-3 text-sm space-y-2">
              <div className="font-medium">{LABELS[r.module] ?? r.module}</div>
              {!r.org_enabled ? (
                <p className="text-xs text-muted-foreground">Their organisation has this area switched off, so no role or exception can open it. Turn it on in the organisation's Modules tab.</p>
              ) : !hasGrid ? (
                <p className="text-xs text-muted-foreground">This is a service switch: it is on for their organisation, and what they can do inside it follows the related areas (for example Case planning follows Projects and Shop).</p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {acts.map(([l, v]) => <Badge key={l} variant={v ? 'default' : 'outline'} className={v ? '' : 'opacity-50'}>{v ? '✓' : '—'} {l}</Badge>)}
                  </div>
                  {r.resource_rows > 0 && <p className="text-xs text-muted-foreground">{r.resource_rows} finer switches exist inside this area; adjust them under “View or adjust exceptions”.</p>}
                </>
              )}
            </div>
          );
        })()}
      </CardContent>
    </Card>
  );
}
