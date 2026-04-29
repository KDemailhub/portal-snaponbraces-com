/**
 * LotsTracker — unified, read-mostly view of every lot for a patient
 * (aligner_lots + device_lots via v_all_lots view). Per row:
 *   - status badge
 *   - VendorTrackingPanel inline if outsourced
 *   - Outsource / In-house buttons for device lots when status = planned/awaiting_approval
 * Aligner-specific actions (approve/acknowledge/handover) remain in AlignerLotsTracker
 * to avoid disturbing the working flow.
 */
import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Factory, Package } from 'lucide-react';
import { format } from 'date-fns';
import { supabase } from '@/integrations/supabase/client';
import { listAllLotsForPatient, approveDeviceLotProduction, type UnifiedLot } from '@/services/device-lots';
import VendorTrackingPanel from './VendorTrackingPanel';
import OutsourceDialog from './OutsourceDialog';
import LotFinancialsBadge from './LotFinancialsBadge';
import { useRole } from '@/hooks/useRole';
import { toast } from '@/hooks/use-toast';

const STATUS_TONE: Record<string, string> = {
  planned: 'bg-muted text-muted-foreground',
  awaiting_approval: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  approved: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  in_production: 'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  ready_dispatch: 'bg-purple-500/15 text-purple-700 dark:text-purple-300',
  shipped: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  delivered: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  acknowledged: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  handed_over: 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300',
  completed: 'bg-emerald-600/20 text-emerald-700 dark:text-emerald-300',
  cancelled: 'bg-destructive/15 text-destructive',
};

interface Props {
  patientId: string;
}

export default function LotsTracker({ patientId }: Props) {
  const { isAdmin, role } = useRole();
  const canManage = isAdmin || ['coordinator', 'production', 'doctor'].includes(role || '');
  const [lots, setLots] = useState<UnifiedLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [outsourceLot, setOutsourceLot] = useState<UnifiedLot | null>(null);

  const refresh = useCallback(async () => {
    try { setLots(await listAllLotsForPatient(patientId)); }
    catch { /* RLS or empty */ }
    finally { setLoading(false); }
  }, [patientId]);

  useEffect(() => {
    refresh();
    const ch = supabase
      .channel(`all-lots-${patientId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'device_lots', filter: `patient_id=eq.${patientId}` },
        () => refresh())
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'aligner_lots', filter: `patient_id=eq.${patientId}` },
        () => refresh())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [patientId, refresh]);

  const handleInHouse = async (lot: UnifiedLot) => {
    if (lot.kind !== 'device_lot') return;
    try {
      await approveDeviceLotProduction({ lot_id: lot.id });
      toast({ title: 'Approved for in-house production' });
    } catch (e: any) {
      toast({ title: 'Failed', description: e.message, variant: 'destructive' });
    }
  };

  if (loading) return <div className="text-xs text-muted-foreground p-3">Loading lots…</div>;
  if (lots.length === 0) {
    return <div className="text-xs text-muted-foreground p-3">No production lots yet.</div>;
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <Factory className="h-4 w-4" /> Production lots
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {lots.map((lot) => (
          <div key={`${lot.kind}-${lot.id}`} className="rounded-md border p-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Package className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-sm font-medium capitalize">{lot.device_type}</span>
                  {lot.device_subtype && (
                    <span className="text-xs text-muted-foreground">{lot.device_subtype}</span>
                  )}
                  {lot.quantity > 1 && (
                    <Badge variant="outline" className="text-[10px]">×{lot.quantity}</Badge>
                  )}
                  <Badge variant="outline" className="text-[10px] uppercase">{lot.kind.replace('_lot', '')}</Badge>
                </div>
                <div className="text-[11px] text-muted-foreground mt-0.5">
                  Created {format(new Date(lot.created_at), 'dd/MM/yyyy HH:mm')}
                  {lot.eta_delivery_date && ` · ETA ${format(new Date(lot.eta_delivery_date), 'dd/MM/yyyy')}`}
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <LotFinancialsBadge lotId={lot.id} lotKind={lot.kind} patientId={patientId} />
                <Badge className={`${STATUS_TONE[lot.status] || ''} text-[10px]`} variant="outline">
                  {lot.status.replace(/_/g, ' ')}
                </Badge>
              </div>
            </div>

            {canManage && lot.kind === 'device_lot'
              && (lot.status === 'planned' || lot.status === 'awaiting_approval' || lot.status === 'approved') && (
              <div className="flex gap-2 pt-1">
                <Button size="sm" variant="outline" className="h-7 text-xs"
                        onClick={() => handleInHouse(lot)}>
                  Produce in-house
                </Button>
                <Button size="sm" className="h-7 text-xs"
                        onClick={() => setOutsourceLot(lot)}>
                  Outsource
                </Button>
              </div>
            )}

            <VendorTrackingPanel lotKind={lot.kind} lotId={lot.id} />
          </div>
        ))}
      </CardContent>

      {outsourceLot && (
        <OutsourceDialog
          open={!!outsourceLot}
          onOpenChange={(v) => !v && setOutsourceLot(null)}
          lotId={outsourceLot.id}
          deviceLabel={outsourceLot.device_type}
          onSuccess={refresh}
        />
      )}
    </Card>
  );
}
