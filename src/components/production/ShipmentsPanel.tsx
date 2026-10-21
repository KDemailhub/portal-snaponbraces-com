/**
 * ShipmentsPanel — extracted body of the legacy DispatchDashboard.
 * Rendered inline by /production?tab=shipments and by /dispatch (alias).
 * Keeps a single source of truth for shipment list + create flow.
 */
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { useEffect, useState, useCallback, useMemo } from 'react';
import { useSearchParams } from '@/lib/router-compat';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { usePermissions } from '@/hooks/usePermissions';
import { format } from 'date-fns';
import { Truck, Package, MapPin, Plus, Search, CheckCircle } from 'lucide-react';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { ExportMenu } from '@/components/ExportMenu';
import { BASE_CURRENCY, CURRENCY_LIST, getCurrencySettings, getDefaultFx, round6, safeNum } from '@/lib/money';

interface Shipment {
  id: string;
  job_ids: string[];
  courier_name: string | null;
  tracking_number: string | null;
  ship_date: string | null;
  delivery_date: string | null;
  destination_address: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  status: string;
  notes: string | null;
  created_at: string;
}

interface ReadyJob {
  id: string;
  display_id: string | null;
  job_type: string;
  arch: string;
  priority: string;
  case_requests?: { patient_name: string } | null;
}

export default function ShipmentsPanel({ showHeader = true }: { showHeader?: boolean }) {
  const { user } = useAuth();
  const { can } = usePermissions();
  const canDispatch = can('dispatch', 'create') || can('dispatch', 'edit') || can('production', 'edit', 'dispatch');
  const [searchParams] = useSearchParams();
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const shipGuard = useSubmitGuard();
  const deliverGuard = useSubmitGuard();
  const [readyJobs, setReadyJobs] = useState<ReadyJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'all');
  useEffect(() => { setStatusFilter(searchParams.get('status') || 'all'); }, [searchParams]);
  const [createOpen, setCreateOpen] = useState(false);

  const [newShipment, setNewShipment] = useState({
    courier_name: '', tracking_number: '', destination_address: '',
    recipient_name: '', recipient_phone: '', notes: '', selected_jobs: [] as string[],
    shipping_cost: '', cost_currency: BASE_CURRENCY,
  });

  const fetchData = useCallback(async () => {
    const [{ data: shipmentsData }, { data: readyData }] = await Promise.all([
      supabase.from('shipments').select('*').eq('is_deleted', false).order('created_at', { ascending: false }).limit(100),
      supabase.from('production_jobs')
        .select('id, display_id, job_type, arch, priority, case_requests(patient_name)')
        .eq('current_stage', 'ready_dispatch').eq('is_deleted', false).eq('status', 'in_progress'),
    ]);
    setShipments((shipmentsData as any) || []);
    setReadyJobs((readyData as any) || []);
    setLoading(false);
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Realtime — refresh on shipment changes so /production and /dispatch stay in sync.
  useEffect(() => {
    const ch = supabase
      .channel(`shipments-panel-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shipments' }, () => fetchData())
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [fetchData]);

  const createShipment = async () => {
    if (newShipment.selected_jobs.length === 0) { toast.error('Select at least one job'); return; }
    const { createShipment: svcCreateShipment, updateProductionJob } = await import('@/services/production');
    // Shipping cost: freeze the exchange rate at save time, exactly like vendor costs.
    const cost = safeNum(newShipment.shipping_cost, 0);
    const cur = newShipment.cost_currency || BASE_CURRENCY;
    let fx = 1;
    if (cost > 0 && cur !== BASE_CURRENCY) {
      try {
        const { resolveFxAtSave } = await import('@/lib/money');
        const { getLiveFxRates } = await import('@/lib/fx-rates.functions');
        fx = (await resolveFxAtSave(cur, 0, '', getLiveFxRates)).rate;
      } catch (e: any) {
        toast.error(e?.message || `No exchange rate available for ${cur}.`);
        return;
      }
    }
    const res = await svcCreateShipment({
      job_ids: newShipment.selected_jobs,
      courier_name: newShipment.courier_name || null,
      tracking_number: newShipment.tracking_number || null,
      destination_address: newShipment.destination_address || null,
      recipient_name: newShipment.recipient_name || null,
      recipient_phone: newShipment.recipient_phone || null,
      notes: newShipment.notes || null,
      ship_date: new Date().toISOString().split('T')[0],
      status: 'shipped',
      created_by: user?.id,
      shipping_cost: cost,
      cost_currency: cur,
      cost_base_currency: BASE_CURRENCY,
      cost_fx_rate: fx,
    });
    if (!res.saved) { toast.error(res.error || 'Could not create the shipment'); return; }
    const shipmentId = (res.data as { id?: string } | undefined)?.id ?? '';
    // A job that refuses to move must be named, otherwise the shipment exists
    // while the job still sits in "ready to dispatch" and nobody is told.
    const stuck: string[] = [];
    for (const jobId of newShipment.selected_jobs) {
      const upd = await updateProductionJob(jobId, {
        current_stage: 'dispatched', status: 'completed',
        actual_ship_date: new Date().toISOString().split('T')[0],
        updated_at: new Date().toISOString(),
      }, { eventType: 'job.stage_changed' });
      if (!upd.saved) {
        const label = readyJobs.find(j => j.id === jobId)?.display_id || jobId.slice(0, 8);
        stuck.push(label);
      }
    }
    if (user) await logAction({ action: 'Shipment Created', target_type: 'shipment', target_id: shipmentId, target_name: newShipment.recipient_name || 'Shipment', user_id: user.id, user_name: user.email || '', details: `Created shipment for ${newShipment.selected_jobs.length} jobs to ${newShipment.recipient_name}` });
    if (stuck.length > 0) {
      toast.warning('Shipment created, but some jobs did not move', {
        description: `Still waiting to dispatch: ${stuck.join(', ')}. Check them in Production.`,
      });
    } else {
      toast.success('Shipment created');
    }
    setCreateOpen(false);
    setNewShipment({ courier_name: '', tracking_number: '', destination_address: '', recipient_name: '', recipient_phone: '', notes: '', selected_jobs: [], shipping_cost: '', cost_currency: BASE_CURRENCY });
    fetchData();
  };

  const markDelivered = async (shipmentId: string) => {
    const { data: ship } = await supabase.from('shipments').select('patient_id, tracking_number, courier_name').eq('id', shipmentId).maybeSingle();
    const { updateShipment } = await import('@/services/production');
    const upd = await updateShipment(shipmentId, {
      status: 'delivered',
      delivery_date: new Date().toISOString().split('T')[0],
      updated_at: new Date().toISOString(),
    }, { eventType: 'shipment.delivered', patientId: (ship as any)?.patient_id ?? null });
    // Refused or already-delivered: no audit entry, no timeline post, no toast
    // claiming a delivery that was not recorded.
    if (!upd.saved) {
      toast.error(upd.error || 'Could not mark this shipment as delivered');
      fetchData();
      return;
    }
    if (user) await logAction({ action: 'Shipment Delivered', target_type: 'shipment', target_id: shipmentId, target_name: 'Shipment', user_id: user.id, user_name: user.email || '', details: 'Marked shipment as delivered' });
    try {
      const { logStateChange } = await import('@/lib/state-change');
      await logStateChange({
        entity_type: 'asset', entity_id: shipmentId, patient_id: ship?.patient_id ?? null,
        action: 'shipment.delivered',
        reason: ship?.tracking_number ? `${ship.courier_name || 'Courier'} · #${ship.tracking_number}` : 'Shipment delivered',
        old_value: 'shipped', new_value: 'delivered', link: `/production?tab=shipments&status=delivered`,
      });
    } catch (e) { console.warn('Failed to log shipment delivery', e); }
    toast.success('Marked as delivered');
    fetchData();
  };

  const toggleJobSelection = (jobId: string) => {
    setNewShipment(prev => ({
      ...prev,
      selected_jobs: prev.selected_jobs.includes(jobId)
        ? prev.selected_jobs.filter(id => id !== jobId)
        : [...prev.selected_jobs, jobId],
    }));
  };

  const filteredShipments = useMemo(() => shipments.filter(s => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (search && !s.recipient_name?.toLowerCase().includes(search.toLowerCase()) && !s.tracking_number?.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  }), [shipments, statusFilter, search]);

  if (loading) {
    return <div className="p-6 flex items-center justify-center min-h-[20vh]"><div className="animate-pulse text-muted-foreground text-sm">Loading shipments…</div></div>;
  }

  return (
    <div className="space-y-6">
      {showHeader && (
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="text-lg font-semibold">Shipments</h2>
            <p className="text-xs text-muted-foreground">{readyJobs.length} jobs ready for dispatch</p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <ExportMenu
              title="Shipments"
              rows={shipments}
              columns={[
                { key: 'created_at', label: 'Created' },
                { key: 'courier_name', label: 'Courier' },
                { key: 'tracking_number', label: 'Tracking #' },
                { key: 'recipient_name', label: 'Recipient' },
                { key: 'recipient_phone', label: 'Phone' },
                { key: 'destination_address', label: 'Destination' },
                { key: 'ship_date', label: 'Ship Date' },
                { key: 'delivery_date', label: 'Delivery Date' },
                { key: 'status', label: 'Status' },
                { key: 'job_ids', label: 'Job IDs', format: (v: unknown) => (Array.isArray(v) ? v.join(', ') : '') },
              ]}
            />
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogTrigger asChild>
                <Button size="sm" disabled={readyJobs.length === 0 || !canDispatch} title={!canDispatch ? 'You do not have permission to dispatch' : undefined}>
                  <Plus className="h-4 w-4 mr-1 sm:mr-2" /> <span className="hidden sm:inline">Create Shipment</span><span className="sm:hidden">Ship</span>
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
                <DialogHeader><DialogTitle>Create Shipment</DialogTitle></DialogHeader>
                <div className="space-y-4">
                  <div>
                    <label className="text-sm font-medium">Select Jobs to Ship</label>
                    <div className="mt-2 space-y-1 max-h-40 overflow-y-auto border rounded-md p-2">
                      {readyJobs.map(job => (
                        <label key={job.id} className="flex items-center gap-2 p-2 rounded hover:bg-muted cursor-pointer text-sm">
                          <input type="checkbox" checked={newShipment.selected_jobs.includes(job.id)} onChange={() => toggleJobSelection(job.id)} className="rounded" />
                          <span className="flex-1 truncate">{(job as any).case_requests?.patient_name || job.display_id || 'Job'}</span>
                          <Badge variant="outline" className="text-[9px]">{job.job_type}</Badge>
                        </label>
                      ))}
                      {readyJobs.length === 0 && <p className="text-xs text-muted-foreground text-center py-2">No jobs ready</p>}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className="text-sm font-medium">Recipient</label><Input className="mt-1" value={newShipment.recipient_name} onChange={e => setNewShipment(p => ({ ...p, recipient_name: e.target.value }))} /></div>
                    <div><label className="text-sm font-medium">Phone</label><Input className="mt-1" value={newShipment.recipient_phone} onChange={e => setNewShipment(p => ({ ...p, recipient_phone: e.target.value }))} /></div>
                  </div>
                  <div><label className="text-sm font-medium">Destination Address</label><Textarea className="mt-1" rows={2} value={newShipment.destination_address} onChange={e => setNewShipment(p => ({ ...p, destination_address: e.target.value }))} /></div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><label className="text-sm font-medium">Courier</label><Input className="mt-1" placeholder="e.g. BlueDart, DTDC" value={newShipment.courier_name} onChange={e => setNewShipment(p => ({ ...p, courier_name: e.target.value }))} /></div>
                    <div><label className="text-sm font-medium">Tracking #</label><Input className="mt-1" value={newShipment.tracking_number} onChange={e => setNewShipment(p => ({ ...p, tracking_number: e.target.value }))} /></div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-sm font-medium">Shipping Cost</label>
                      <Input className="mt-1" type="number" min="0" step="0.01" placeholder="0.00" value={newShipment.shipping_cost} onChange={e => setNewShipment(p => ({ ...p, shipping_cost: e.target.value }))} />
                    </div>
                    <div>
                      <label className="text-sm font-medium">Currency</label>
                      <Select value={newShipment.cost_currency} onValueChange={v => setNewShipment(p => ({ ...p, cost_currency: v }))}>
                        <SelectTrigger className="mt-1"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {CURRENCY_LIST.map(c => (<SelectItem key={c.code} value={c.code}>{c.code}</SelectItem>))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div><label className="text-sm font-medium">Notes</label><Textarea className="mt-1" rows={2} value={newShipment.notes} onChange={e => setNewShipment(p => ({ ...p, notes: e.target.value }))} /></div>
                  <SubmitButton className="w-full" busy={shipGuard.busy} stage={shipGuard.stage} busyLabel="Dispatching…" onClick={() => shipGuard.run(async () => { await createShipment(); })}><Truck className="h-4 w-4 mr-2" /> Create &amp; Ship</SubmitButton>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>
      )}

      {readyJobs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm flex items-center gap-2">
              <Package className="h-4 w-4" /> Ready for Dispatch
              <Badge variant="destructive" className="text-xs">{readyJobs.length}</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {readyJobs.map(job => (
                <div key={job.id} className="flex items-center gap-2 p-3 border rounded-lg">
                  <Package className="h-4 w-4 text-muted-foreground shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{(job as any).case_requests?.patient_name || job.display_id}</p>
                    <p className="text-[10px] text-muted-foreground">{job.job_type} · {job.arch}</p>
                  </div>
                  <Badge className={`text-[9px] ${job.priority === 'urgent' ? 'bg-destructive/10 text-destructive' : job.priority === 'rush' ? 'bg-warning/10 text-warning' : ''}`}>{job.priority}</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search shipments..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-32 sm:w-36"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="pending">Pending</SelectItem>
            <SelectItem value="shipped">Shipped</SelectItem>
            <SelectItem value="delivered">Delivered</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-3">
        {filteredShipments.map(shipment => (
          <Card key={shipment.id}>
            <CardContent className="p-4 flex items-center gap-4 flex-wrap sm:flex-nowrap">
              <div className={`p-2 rounded-lg ${shipment.status === 'delivered' ? 'bg-success/10' : 'bg-info/10'}`}>
                {shipment.status === 'delivered' ? <CheckCircle className="h-5 w-5 text-success" /> : <Truck className="h-5 w-5 text-info" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium">{shipment.recipient_name || 'Unknown'}</span>
                  <Badge variant={shipment.status === 'delivered' ? 'default' : 'secondary'} className="text-[10px]">{shipment.status}</Badge>
                  <Badge variant="outline" className="text-[10px]">{shipment.job_ids.length} jobs</Badge>
                </div>
                <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
                  {shipment.courier_name && <span>{shipment.courier_name}</span>}
                  {shipment.tracking_number && <span>#{shipment.tracking_number}</span>}
                  {shipment.destination_address && (<span className="flex items-center gap-1 truncate max-w-[200px]"><MapPin className="h-3 w-3" />{shipment.destination_address}</span>)}
                </div>
              </div>
              <div className="text-right shrink-0 space-y-1">
                {shipment.ship_date && <p className="text-xs text-muted-foreground">Shipped: {format(new Date(shipment.ship_date), 'dd/MM/yyyy')}</p>}
                {['shipped', 'delivered'].includes(shipment.status) && canDispatch && (
                  <SubmitButton variant="outline" size="sm" className="text-xs h-7" busy={deliverGuard.busy} stage={deliverGuard.stage} busyLabel="Updating…" onClick={() => deliverGuard.run(async () => { await markDelivered(shipment.id); })}>{shipment.status === 'delivered' ? 'Confirm linked delivery' : 'Mark Delivered'}</SubmitButton>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
        {filteredShipments.length === 0 && (
          <div className="text-center py-12 text-sm text-muted-foreground">No shipments found</div>
        )}
      </div>
    </div>
  );
}
