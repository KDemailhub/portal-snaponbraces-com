import { useRouteAccess } from '@/hooks/useRouteAccess';
/**
 * EstimatesList — the staff-side register of estimates (`invoices.type = 'estimate'`).
 *
 * Shows the lifecycle stage (draft → sent → approved/rejected) and, once the
 * client approves, the child invoice the estimate converted into. Locked
 * (approved/rejected) estimates can only be viewed or duplicated — the invoice
 * owns the money from that point on, exactly like the rest of Billing.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, Search, Copy, Trash2, ExternalLink, Link2, Loader2, Pencil, Eye } from 'lucide-react';
import SavedViewsBar from '@/components/SavedViewsBar';
import { useSavedViews } from '@/hooks/useSavedViews';
import { toast } from 'sonner';
import BillingTabs from '@/components/billing/BillingTabs';
import UnquotedRegister from '@/components/billing/UnquotedRegister';
import RelationalChip from '@/components/RelationalChip';
import {
  listEstimates, duplicateEstimate, deleteEstimate, estimateStage, isEstimateLocked,
  shareUrlFor, computeTotals, type EstimateRow,
} from '@/services/estimates';
import { supabase } from '@/integrations/supabase/client';
import { formatMoney } from '@/lib/money';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';

const STAGE_VARIANT: Record<string, 'default' | 'secondary' | 'outline' | 'destructive'> = {
  draft: 'outline',
  sent: 'secondary',
  approved: 'default',
  rejected: 'destructive',
  expired: 'outline',
};

export default function EstimatesList() {
  const { canOpen } = useRouteAccess();
  const canEditEstimates = canOpen('/billing/estimate/new');
  const navigate = useNavigate();
  const [rows, setRows] = useState<EstimateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [stage, setStage] = useState<string>('all');
  const [pendingDelete, setPendingDelete] = useState<EstimateRow | null>(null);
  const savedViews = useSavedViews<{ q: string; stage: string }>('estimates');
  const [readError, setReadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    // Money list: a failed read must not read as "No estimates yet".
    try { setRows(await listEstimates()); setReadError(null); }
    catch (e: any) { setReadError(readErrorMessage(e)); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  // Realtime: estimates flip to approved/rejected from the public share page.
  useEffect(() => {
    const ch = supabase
      .channel('estimates-list')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return rows.filter(r => {
      if (stage !== 'all' && estimateStage(r) !== stage) return false;
      if (!s) return true;
      const cd: any = r.client_details || {};
      return [
        r.patient_name, r.invoice_number, r.display_id,
        cd.name, cd.email, cd.doctor_name, cd.clinic_name, cd.company_name, cd.contact_person,
      ].filter(Boolean).some(v => String(v).toLowerCase().includes(s));
    });
  }, [rows, q, stage]);

  const onDuplicate = async (r: EstimateRow) => {
    try {
      const copy = await duplicateEstimate(r.id);
      toast.success('Duplicated as draft');
      navigate(`/billing/estimate/${copy.id}`);
    } catch (e: any) { toast.error(e.message); }
  };

  const onDelete = async () => {
    if (!pendingDelete) return;
    try { await deleteEstimate(pendingDelete.id); toast.success('Estimate deleted'); load(); }
    catch (e: any) { toast.error(e.message); }
    finally { setPendingDelete(null); }
  };

  return (
    <>
      <BillingTabs />
      <div className="container mx-auto px-3 sm:px-4 py-4 space-y-4">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h1 className="text-xl font-semibold">Estimates</h1>
            <p className="text-xs text-muted-foreground">Quotes shared with clients. Approved estimates convert into unpaid invoices automatically.</p>
          </div>
          {canEditEstimates && (
            <Button size="sm" className="gap-1" onClick={() => navigate('/billing/estimate/new')}>
              <Plus className="h-4 w-4" /> New estimate
            </Button>
          )}
        </div>

        {/* Planned but never quoted — the mirror of the unbilled register. */}
        <UnquotedRegister onQuoted={() => void load()} />

        <div className="mb-2">
          <SavedViewsBar
            views={savedViews.views}
            activeView={savedViews.activeView}
            currentFilters={{ q, stage }}
            onApply={(v) => { savedViews.setActive(v.id); setQ(String(v.filters.q ?? '')); setStage(String(v.filters.stage ?? 'all')); }}
            onSave={(name) => savedViews.saveView(name, { q, stage })}
            onDelete={savedViews.deleteView}
            onClear={() => { savedViews.setActive(null); setQ(''); setStage('all'); }}
          />
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search estimate no, client, doctor, clinic, company, email…" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          {['all', 'draft', 'sent', 'approved', 'rejected', 'expired'].map(s => (
            <Button key={s} size="sm" variant={stage === s ? 'default' : 'outline'} className="capitalize" onClick={() => setStage(s)}>{s}</Button>
          ))}
        </div>

        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : readError ? (
          <ReadFailure what="estimates" detail={readError} onRetry={() => { setLoading(true); load(); }} />
        ) : filtered.length === 0 ? (
          <Card className="p-10 text-center text-sm text-muted-foreground">No estimates yet.</Card>
        ) : (
          <div className="grid gap-2">
            {filtered.map(r => {
              const st = estimateStage(r);
              const locked = isEstimateLocked(r.status);
              const cd: any = r.client_details || {};
              const totals = computeTotals((r.items || []).map(l => ({ ...l, selected: l.selected !== false })));
              return (
                <Card key={r.id} className="p-3">
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-sm">{r.invoice_number || r.display_id}</span>
                        <Badge variant={STAGE_VARIANT[st]} className="capitalize">{st}</Badge>
                        {r.is_dynamic && <Badge variant="outline">Dynamic</Badge>}
                        {r.child && (
                          <Badge variant="secondary" className="gap-1">
                            Converted → {r.child.invoice_number} ({String(r.child.status ?? '').replace(/_/g, ' ')})
                          </Badge>
                        )}
                      </div>
                      <div className="text-sm">{cd.name || r.patient_name}</div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {r.patient_id && <RelationalChip type="patient" id={r.patient_id} label={r.patient_name} />}
                        {r.child && <RelationalChip type="invoice" id={r.child.id} label={r.child.invoice_number || 'Invoice'} />}
                        {[cd.doctor_name && `Dr. ${cd.doctor_name}`, cd.clinic_name, cd.company_name].filter(Boolean).map((t: string) => (
                          <Badge key={t} variant="outline" className="text-[10px]">{t}</Badge>
                        ))}
                      </div>
                    </div>
                    <div className="text-right space-y-2">
                      <div className="text-sm font-semibold tabular-nums">{formatMoney(totals.grand_total, r.currency_local || 'USD')}</div>
                      <div className="flex items-center gap-1 justify-end flex-wrap">
                        {r.share_token && (
                          <>
                            <Button size="sm" variant="ghost" title="Copy share link"
                              onClick={() => { navigator.clipboard?.writeText(shareUrlFor(r.share_token!)); toast.success('Share link copied'); }}>
                              <Link2 className="h-3.5 w-3.5" />
                            </Button>
                            <Button size="sm" variant="ghost" title="Open share link"
                              onClick={() => window.open(shareUrlFor(r.share_token!), '_blank')}>
                              <ExternalLink className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                        <Button size="sm" variant="outline" className="gap-1" onClick={() => navigate(`/billing/estimate/${r.id}`)}>
                          {locked || !canEditEstimates ? <><Eye className="h-3.5 w-3.5" /> View</> : <><Pencil className="h-3.5 w-3.5" /> Edit</>}
                        </Button>
                        {canEditEstimates && (
                          <Button size="sm" variant="ghost" title="Duplicate" onClick={() => onDuplicate(r)}>
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                        )}
                        {!locked && canEditEstimates && (
                          <Button size="sm" variant="ghost" title="Delete" onClick={() => setPendingDelete(r)}>
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        )}
                        {r.child && (
                          <Button size="sm" variant="secondary" onClick={() => navigate(`/billing/${r.child!.id}`)}>Open invoice</Button>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <AlertDialog open={!!pendingDelete} onOpenChange={o => !o && setPendingDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete estimate?</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.invoice_number} will be removed from the register. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={onDelete}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
