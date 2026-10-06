/**
 * OrgModulesPanel — switch a module on or off for one organisation.
 *
 * HIGHEST-RISK SURFACE. A disabled module denies BEFORE any permission, role or
 * platform-admin short-circuit is consulted (public.has_permission step 0), so:
 *
 *  - Only a platform admin may switch modules. An organisation owner sees the
 *    state and the reason, never a switch.
 *  - 'settings' is ungateable in public.org_module_enabled and refused by
 *    public.set_org_module, so Workspace Setup always stays reachable and a
 *    module can always be switched back on.
 *  - Disabling states the real number of live records that will disappear from
 *    view, counted by public.org_module_live_count. Nothing is deleted.
 */
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Lock, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';

export type ModuleRow = { module: string; enabled: boolean; updated_at: string | null };

const FRIENDLY: Record<string, string> = {
  case_planning: 'Case planning (send cases, view plans)',
  aligner_manufacturing: 'Aligner manufacturing (orders, production status)',
  aligner_tracking: 'Aligner tracking (wear schedule, patient link)',
  storefront: 'Shop',
  invoicing: 'Billing',
};
const label = (m: string) => FRIENDLY[m] ?? m.replace(/_/g, ' ');

export default function OrgModulesPanel({
  orgId,
  orgName,
  modules,
  canToggle,
  fmt,
  onChanged,
}: {
  orgId: string;
  orgName: string;
  modules: ModuleRow[];
  canToggle: boolean;
  fmt: (ts: string | null) => string;
  onChanged: () => void | Promise<void>;
}) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [pending, setPending] = useState<ModuleRow | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Live counts for the modules that actually hold records, so a disable
  // confirmation can state a number instead of a vague warning.
  const COUNTED = ['production', 'invoicing', 'appointments', 'clinical', 'knowledge', 'tools', 'finance', 'crm'];

  const loadCounts = useCallback(async () => {
    const wanted = modules.filter((m) => COUNTED.includes(m.module));
    const results = await Promise.all(
      wanted.map(async (m) => {
        const { data } = await supabase.rpc('org_module_live_count', { _org: orgId, _module: m.module });
        return [m.module, Number(data ?? 0)] as const;
      }),
    );
    setCounts(Object.fromEntries(results));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orgId, modules.map((m) => m.module).join(',')]);

  useEffect(() => { void loadCounts(); }, [loadCounts]);

  const apply = async (m: ModuleRow, enabled: boolean) => {
    setBusy(m.module);
    const { error } = await supabase.rpc('set_org_module', {
      _org_id: orgId,
      _module: m.module,
      _enabled: enabled,
    });
    setBusy(null);
    setPending(null);
    if (error) { toast.error(error.message); return; }
    toast.success(
      enabled
        ? `${label(m.module)} is on for ${orgName}. Hidden records are visible again.`
        : `${label(m.module)} is off for ${orgName}. Nothing was deleted.`,
    );
    await onChanged();
    await loadCounts();
  };

  const [affected, setAffected] = useState<{ display_name: string; keeps_access: boolean }[] | null>(null);
  const request = (m: ModuleRow, next: boolean) => {
    if (next) { void apply(m, true); return; }
    setPending(m);
    setAffected(null);
    void (async () => {
      const { data } = await supabase.rpc('org_module_off_preview' as never, { _org: orgId, _module: m.module } as never);
      setAffected(((data as unknown) as { display_name: string; keeps_access: boolean }[]) ?? []);
    })();
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Modules</CardTitle>
          <p className="text-sm text-muted-foreground">
            A disabled module denies access before any permission is checked, including by direct URL. Records are hidden, never
            deleted — switching a module back on restores them exactly.{' '}
            {canToggle
              ? 'Settings can never be switched off, so you can always get back here.'
              : 'Only a platform administrator can switch these, because a disabled module also blocks administrators inside this organisation.'}
          </p>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Module</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="text-right">Live records</TableHead>
                <TableHead>Last changed</TableHead>
                <TableHead className="text-right">Switch</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {modules.map((m) => {
                const locked = m.module === 'settings';
                return (
                  <TableRow key={m.module}>
                    <TableCell className="capitalize">{label(m.module)}</TableCell>
                    <TableCell>
                      {locked
                        ? <Badge variant="outline" className="gap-1"><Lock className="h-3 w-3" /> always on</Badge>
                        : m.enabled ? <Badge variant="secondary">enabled</Badge> : <Badge variant="destructive">disabled</Badge>}
                    </TableCell>
                    <TableCell className="text-right text-sm">
                      {COUNTED.includes(m.module) ? (counts[m.module] ?? '…') : '—'}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{fmt(m.updated_at)}</TableCell>
                    <TableCell className="text-right">
                      <Switch
                        checked={locked ? true : m.enabled}
                        disabled={locked || !canToggle || busy === m.module}
                        aria-label={`Switch ${label(m.module)} for ${orgName}`}
                        onCheckedChange={(v) => request(m, v)}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <AlertDialog open={!!pending} onOpenChange={(o) => { if (!o) setPending(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-destructive" />
              Switch {pending ? label(pending.module) : ''} off for {orgName}?
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                {pending && COUNTED.includes(pending.module) && (
                  <p className="font-medium text-foreground capitalize">
                    {label(pending.module)} has {counts[pending.module] ?? 0} live record
                    {(counts[pending.module] ?? 0) === 1 ? '' : 's'}. Disabling hides them from this organisation.
                  </p>
                )}
                <p>
                  Everyone in {orgName} loses access to this area immediately, including its own administrators and by direct
                  URL. Nothing is deleted, and switching it back on restores the same records.
                </p>
                <div className="rounded-md border p-2 text-foreground">
                  {affected === null ? (
                    <p className="text-xs text-muted-foreground">Checking who is affected…</p>
                  ) : affected.length === 0 ? (
                    <p className="text-xs">Nobody in {orgName} currently uses it.</p>
                  ) : (
                    <>
                      <p className="text-xs font-medium">
                        {affected.filter((a) => !a.keeps_access).length} of {affected.length} people lose this area:
                      </p>
                      <ul className="mt-1 max-h-32 overflow-y-auto text-xs">
                        {affected.map((a) => (
                          <li key={a.display_name}>
                            {a.display_name}
                            {a.keeps_access && <span className="text-muted-foreground"> — keeps it through another organisation</span>}
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>
                <p>This change is written to the activity log with your name.</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep it on</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => { if (pending) void apply(pending, false); }}
            >
              Switch off
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}