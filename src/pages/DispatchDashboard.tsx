import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
import RoleDashboardOverview from '@/components/dashboard/RoleDashboardOverview';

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

export default function DispatchDashboard() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { can } = usePermissions();
  const canDispatch = can('dispatch', 'create') || can('dispatch', 'edit') || can('production', 'edit', 'dispatch');
  const [searchParams] = useSearchParams();
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [readyJobs, setReadyJobs] = useState<ReadyJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'all');
  useEffect(() => { setStatusFilter(searchParams.get('status') || 'all'); }, [searchParams]);
  const [createOpen, setCreateOpen] = useState(false);

  // New shipment form
  const [newShipment, setNewShipment] = useState({
    courier_name: '',
    tracking_number: '',
    destination_address: '',
    recipient_name: '',
    recipient_phone: '',
    notes: '',
    selected_jobs: [] as string[],
  });

  const fetchData = async () => {
    const [{ data: shipmentsData }, { data: readyData }] = await Promise.all([
      supabase
        .from('shipments')
        .select('*')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('production_jobs')
        .select('id, display_id, job_type, arch, priority, case_requests(patient_name)')
        .eq('current_stage', 'ready_dispatch')
        .eq('is_deleted', false)
        .eq('status', 'in_progress'),
    ]);
    setShipments((shipmentsData as any) || []);
    setReadyJobs((readyData as any) || []);
    setLoading(false);
  };

  useEffect(() => { fetchData(); }, []);

  const createShipment = async () => {
    if (newShipment.selected_jobs.length === 0) {
      toast.error('Select at least one job');
      return;
    }
    const { createShipment: svcCreateShipment, updateProductionJob } = await import('@/services/production');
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
    });

    if (!res.saved) {
      toast.error('Failed to create shipment');
      return;
    }

    // Mark jobs as dispatched
    for (const jobId of newShipment.selected_jobs) {
      await updateProductionJob(jobId, {
        current_stage: 'dispatched',
        status: 'completed',
        actual_ship_date: new Date().toISOString().split('T')[0],
        updated_at: new Date().toISOString(),
      }, { eventType: 'job.stage_changed' });
    }
    if (user) await logAction({ action: 'Shipment Created', target_type: 'shipment', target_id: '', target_name: newShipment.recipient_name || 'Shipment', user_id: user.id, user_name: user.email || '', details: `Created shipment for ${newShipment.selected_jobs.length} jobs to ${newShipment.recipient_name}` });
    toast.success('Shipment created');
    setCreateOpen(false);
    setNewShipment({ courier_name: '', tracking_number: '', destination_address: '', recipient_name: '', recipient_phone: '', notes: '', selected_jobs: [] });
    fetchData();
  };

  const markDelivered = async (shipmentId: string) => {
    const { data: ship } = await supabase
      .from('shipments')
      .select('patient_id, tracking_number, courier_name')
      .eq('id', shipmentId)
      .maybeSingle();

    const { updateShipment } = await import('@/services/production');
    await updateShipment(shipmentId, {
      status: 'delivered',
      delivery_date: new Date().toISOString().split('T')[0],
      updated_at: new Date().toISOString(),
    }, { eventType: 'shipment.delivered', patientId: (ship as any)?.patient_id ?? null });

    if (user) await logAction({ action: 'Shipment Delivered', target_type: 'shipment', target_id: shipmentId, target_name: 'Shipment', user_id: user.id, user_name: user.email || '', details: 'Marked shipment as delivered' });

    // Patient timeline integration — emit a `shipment.delivered` event so it
    // shows on the patient journey + portal "Next steps" card.
    try {
      const { logStateChange } = await import('@/lib/state-change');
      await logStateChange({
        entity_type: 'asset',
        entity_id: shipmentId,
        patient_id: ship?.patient_id ?? null,
        action: 'shipment.delivered',
        reason: ship?.tracking_number
          ? `${ship.courier_name || 'Courier'} · #${ship.tracking_number}`
          : 'Shipment delivered',
        old_value: 'shipped',
        new_value: 'delivered',
        link: `/dispatch?status=delivered`,
      });
    } catch (e) {
      console.warn('Failed to log shipment delivery', e);
    }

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

  const filteredShipments = shipments.filter(s => {
    if (statusFilter !== 'all' && s.status !== statusFilter) return false;
    if (search && !s.recipient_name?.toLowerCase().includes(search.toLowerCase()) && !s.tracking_number?.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  if (loading) {
    return (
      <div className="p-6 flex items-center justify-center min-h-[50vh]">
        <div className="animate-pulse text-muted-foreground">Loading dispatch data...</div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-6 max-w-7xl mx-auto">
      <RoleDashboardOverview />
      <div className="flex items-center justify-between flex-wrap gap-2">
        <div>
          <h1 className="text-2xl font-bold">Dispatch Dashboard</h1>
          <p className="text-sm text-muted-foreground">{readyJobs.length} jobs ready for dispatch</p>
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
            { key: 'job_ids', label: 'Job IDs', format: (v: string[]) => (Array.isArray(v) ? v.join(', ') : '') },
          ]}
        />
        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button disabled={readyJobs.length === 0 || !canDispatch} title={!canDispatch ? 'You do not have permission to dispatch' : undefined}>
              <Plus className="h-4 w-4 mr-2" /> Create Shipment
            </Button>
          </DialogTrigger>
          <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Create Shipment</DialogTitle>
            </DialogHeader>
            <div className="space-y-4">
              {/* Job selection */}
              <div>
                <label className="text-sm font-medium">Select Jobs to Ship</label>
                <div className="mt-2 space-y-1 max-h-40 overflow-y-auto border rounded-md p-2">
                  {readyJobs.map(job => (
                    <label key={job.id} className="flex items-center gap-2 p-2 rounded hover:bg-muted cursor-pointer text-sm">
                      <input
                        type="checkbox"
                        checked={newShipment.selected_jobs.includes(job.id)}
                        onChange={() => toggleJobSelection(job.id)}
                        className="rounded"
                      />
                      <span className="flex-1 truncate">{(job as any).case_requests?.patient_name || job.display_id || 'Job'}</span>
                      <Badge variant="outline" className="text-[9px]">{job.job_type}</Badge>
                    </label>
                  ))}
                  {readyJobs.length === 0 && <p className="text-xs text-muted-foreground text-center py-2">No jobs ready</p>}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium">Recipient Name</label>
                  <Input className="mt-1" value={newShipment.recipient_name} onChange={e => setNewShipment(p => ({ ...p, recipient_name: e.target.value }))} />
                </div>
                <div>
                  <label className="text-sm font-medium">Phone</label>
                  <Input className="mt-1" value={newShipment.recipient_phone} onChange={e => setNewShipment(p => ({ ...p, recipient_phone: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className="text-sm font-medium">Destination Address</label>
                <Textarea className="mt-1" rows={2} value={newShipment.destination_address} onChange={e => setNewShipment(p => ({ ...p, destination_address: e.target.value }))} />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-sm font-medium">Courier</label>
                  <Input className="mt-1" placeholder="e.g. BlueDart, DTDC" value={newShipment.courier_name} onChange={e => setNewShipment(p => ({ ...p, courier_name: e.target.value }))} />
                </div>
                <div>
                  <label className="text-sm font-medium">Tracking #</label>
                  <Input className="mt-1" value={newShipment.tracking_number} onChange={e => setNewShipment(p => ({ ...p, tracking_number: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className="text-sm font-medium">Notes</label>
                <Textarea className="mt-1" rows={2} value={newShipment.notes} onChange={e => setNewShipment(p => ({ ...p, notes: e.target.value }))} />
              </div>
              <Button className="w-full" onClick={createShipment}>
                <Truck className="h-4 w-4 mr-2" /> Create & Ship
              </Button>
            </div>
          </DialogContent>
        </Dialog>
        </div>
      </div>

      {/* Ready for Dispatch */}
      {readyJobs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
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
                  <Badge className={`text-[9px] ${job.priority === 'urgent' ? 'bg-destructive/10 text-destructive' : job.priority === 'rush' ? 'bg-orange-100 text-orange-700' : ''}`}>
                    {job.priority}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Shipments */}
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input placeholder="Search shipments..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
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
            <CardContent className="p-4 flex items-center gap-4">
              <div className={`p-2 rounded-lg ${shipment.status === 'delivered' ? 'bg-green-100 dark:bg-green-900/20' : 'bg-blue-100 dark:bg-blue-900/20'}`}>
                {shipment.status === 'delivered' ? <CheckCircle className="h-5 w-5 text-green-600" /> : <Truck className="h-5 w-5 text-blue-600" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{shipment.recipient_name || 'Unknown'}</span>
                  <Badge variant={shipment.status === 'delivered' ? 'default' : 'secondary'} className="text-[10px]">{shipment.status}</Badge>
                  <Badge variant="outline" className="text-[10px]">{shipment.job_ids.length} jobs</Badge>
                </div>
                <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
                  {shipment.courier_name && <span>{shipment.courier_name}</span>}
                  {shipment.tracking_number && <span>#{shipment.tracking_number}</span>}
                  {shipment.destination_address && (
                    <span className="flex items-center gap-1 truncate"><MapPin className="h-3 w-3" />{shipment.destination_address}</span>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0 space-y-1">
                {shipment.ship_date && <p className="text-xs text-muted-foreground">Shipped: {format(new Date(shipment.ship_date), 'dd/MM/yyyy')}</p>}
                {shipment.status === 'shipped' && canDispatch && (
                  <Button variant="outline" size="sm" className="text-xs h-7" onClick={() => markDelivered(shipment.id)}>
                    Mark Delivered
                  </Button>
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
