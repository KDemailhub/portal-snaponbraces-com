import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import { CheckCircle2, ClipboardCheck, PackageCheck, Plus, Send, ShoppingCart, XCircle } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { EmptyState } from '@/components/ui/empty-state';
import { SubmitButton } from '@/components/ui/submit-button';
import { useSubmitGuard } from '@/lib/submit-guard';
import { CURRENCY_LIST, formatMoney, getPreferredCurrency } from '@/lib/money';
import { toast } from 'sonner';
import {
  PURCHASE_STATUS_LABEL,
  createRequest,
  decideRequest,
  lineTotal,
  listLines,
  listRequests,
  markOrdered,
  receiveRequest,
  requestTotal,
  submitForApproval,
  type PurchaseLine,
  type PurchaseRequest,
} from '@/services/purchase-requests';

interface Item { id: string; name: string; category: string; unit: string; cost_per_unit: number; supplier: string | null; }

const blankLine = (): PurchaseLine => ({
  item_id: null, item_name: '', category: 'consumable', unit: 'pcs', qty: 1, unit_cost: 0, line_total: 0,
});

const tone: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  pending_approval: 'default', approved: 'secondary', rejected: 'destructive', received: 'outline',
};

export default function PurchaseRequestsPanel({ items, onReceived }: { items: Item[]; onReceived: () => void }) {
  const { user } = useAuth();
  const { isAdmin, isReceptionist } = useRole();
  const { can } = usePermissions();
  const canApprove = isAdmin || can('inventory', 'approve', 'purchase_requests');
  const canReceive = canApprove || isReceptionist || can('inventory', 'receive', 'purchase_requests');
  const canCreate = canApprove || can('inventory', 'create', 'purchase_requests');
  const actorName = user?.user_metadata?.full_name || user?.user_metadata?.name || user?.email || 'Team member';
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [detail, setDetail] = useState<PurchaseRequest | null>(null);
  const [detailLines, setDetailLines] = useState<PurchaseLine[]>([]);
  const [decision, setDecision] = useState<'approved' | 'rejected' | 'changes_requested' | null>(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [receiveNote, setReceiveNote] = useState('');
  const [form, setForm] = useState({ supplier: '', purpose: '', note: '', urgency: 'normal', currency: 'USD', manualFxRate: '' });
  const [lines, setLines] = useState<PurchaseLine[]>([blankLine()]);
  const createGuard = useSubmitGuard();
  const actionGuard = useSubmitGuard();

  const load = async () => {
    try { setRequests(await listRequests()); }
    catch (error) { toast.error(`Could not load purchase requests: ${(error as Error).message}`); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  useEffect(() => {
    getPreferredCurrency([]).then(currency => setForm(f => ({ ...f, currency }))).catch(() => undefined);
  }, []);

  const pending = requests.filter(r => r.status === 'pending_approval').length;
  const total = useMemo(() => requestTotal(lines), [lines]);

  const chooseItem = (index: number, itemId: string) => {
    const item = items.find(i => i.id === itemId);
    if (!item) return;
    setLines(prev => prev.map((line, i) => i === index ? {
      ...line, item_id: item.id, item_name: item.name, category: item.category,
      unit: item.unit, unit_cost: Number(item.cost_per_unit || 0),
      line_total: lineTotal({ qty: line.qty, unit_cost: Number(item.cost_per_unit || 0) }),
    } : line));
    if (!form.supplier && item.supplier) setForm(f => ({ ...f, supplier: item.supplier || '' }));
  };

  const updateLine = (index: number, patch: Partial<PurchaseLine>) => {
    setLines(prev => prev.map((line, i) => {
      if (i !== index) return line;
      const next = { ...line, ...patch };
      return { ...next, line_total: lineTotal(next) };
    }));
  };

  const save = async (submit: boolean) => {
    if (!user) return;
    const valid = lines.filter(l => l.item_name.trim() && l.qty > 0);
    if (!valid.length) { toast.error('Add at least one item and quantity'); return; }
    await createRequest({
      lines: valid, supplier: form.supplier, purpose: form.purpose, requester_note: form.note,
      urgency: form.urgency as PurchaseRequest['urgency'], currency: form.currency,
      manualFxRate: form.manualFxRate ? Number(form.manualFxRate) : null,
      submit, userId: user.id, requesterName: actorName,
    });
    toast.success(submit ? 'Sent to the head of department for approval' : 'Draft saved');
    setCreateOpen(false); setLines([blankLine()]);
    setForm(f => ({ ...f, supplier: '', purpose: '', note: '', urgency: 'normal', manualFxRate: '' }));
    await load();
  };

  const openDetail = async (req: PurchaseRequest) => {
    try { setDetailLines(await listLines(req.id)); setDetail(req); }
    catch (error) { toast.error(`Could not open request: ${(error as Error).message}`); }
  };

  const runDecision = async () => {
    if (!detail || !decision || !user) return;
    await decideRequest(detail, decision, decisionNote, user.id, actorName);
    toast.success(PURCHASE_STATUS_LABEL[decision]);
    setDecision(null); setDecisionNote(''); setDetail(null); await load();
  };

  const submitDraft = async () => {
    if (!detail || !user) return;
    await submitForApproval(detail, user.id, actorName);
    toast.success('Sent for approval'); setDetail(null); await load();
  };

  const order = async () => {
    if (!detail || !user) return;
    await markOrdered(detail, user.id, actorName);
    toast.success('Marked as ordered'); setDetail(null); await load();
  };

  const receive = async () => {
    if (!detail || !user) return;
    const result = await receiveRequest(detail, receiveNote, user.id, actorName);
    toast.success(`Received; ${result.lines_stocked} stock item${result.lines_stocked === 1 ? '' : 's'} updated`);
    setReceiveNote(''); setDetail(null); await load(); onReceived();
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium">Materials, consumables and other purchases</p>
          <p className="text-xs text-muted-foreground">Requires head or admin approval. Patient lab work remains pre-approved and goes directly to the lab.</p>
        </div>
        {canCreate && <Button size="sm" onClick={() => setCreateOpen(true)}><Plus className="mr-1 h-4 w-4" />New request</Button>}
      </div>

      {canApprove && pending > 0 && (
        <div className="flex items-center gap-2 border border-warning/40 bg-warning/10 p-3 text-sm">
          <ClipboardCheck className="h-4 w-4 text-warning" />
          <span className="font-medium">{pending} awaiting your approval</span>
        </div>
      )}

      <div className="space-y-2">
        {requests.map(req => (
          <Card key={req.id} className="cursor-pointer transition-colors hover:bg-muted/30" onClick={() => openDetail(req)}>
            <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <ShoppingCart className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{req.request_no || `PR-${req.id.slice(0, 8)}`}</span>
                  <Badge variant={tone[req.status] || 'outline'}>{PURCHASE_STATUS_LABEL[req.status]}</Badge>
                  {req.urgency !== 'normal' && <Badge variant="destructive">{req.urgency}</Badge>}
                </div>
                <p className="truncate text-sm text-muted-foreground">{req.purpose || req.supplier || 'Purchase request'}</p>
              </div>
              <div className="shrink-0 text-left sm:text-right">
                <p className="font-medium">{formatMoney(req.estimated_total, req.currency)}</p>
                <p className="text-xs text-muted-foreground">{format(new Date(req.created_at), 'dd/MM/yyyy HH:mm')}</p>
              </div>
            </CardContent>
          </Card>
        ))}
        {!loading && requests.length === 0 && (
          <EmptyState icon={ShoppingCart} title="No purchase requests" description="Material and consumable requests will appear here." />
        )}
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] max-w-2xl flex-col overflow-hidden">
          <DialogHeader><DialogTitle>New purchase request</DialogTitle></DialogHeader>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Purpose</Label><Input value={form.purpose} onChange={e => setForm(f => ({ ...f, purpose: e.target.value }))} placeholder="Restock clinic consumables" /></div>
              <div><Label>Preferred supplier</Label><Input value={form.supplier} onChange={e => setForm(f => ({ ...f, supplier: e.target.value }))} /></div>
              <div><Label>Urgency</Label><Select value={form.urgency} onValueChange={urgency => setForm(f => ({ ...f, urgency }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{['low','normal','high','urgent'].map(v => <SelectItem key={v} value={v} className="capitalize">{v}</SelectItem>)}</SelectContent></Select></div>
              <div><Label>Currency</Label><Select value={form.currency} onValueChange={currency => setForm(f => ({ ...f, currency, manualFxRate: '' }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{CURRENCY_LIST.map(c => <SelectItem key={c.code} value={c.code}>{c.code} — {c.name}</SelectItem>)}</SelectContent></Select></div>
            </div>
            {form.currency !== 'USD' && <div><Label>Custom FX rate (optional)</Label><Input type="number" min="0" step="0.000001" value={form.manualFxRate} onChange={e => setForm(f => ({ ...f, manualFxRate: e.target.value }))} placeholder="Live rate will be fetched and saved" /><p className="mt-1 text-xs text-muted-foreground">Leave blank to fetch and save the live rate.</p></div>}
            <div className="space-y-3">
              {lines.map((line, index) => (
                <div key={index} className="grid gap-2 border p-3 sm:grid-cols-12">
                  <div className="sm:col-span-5"><Label>Item</Label><Select value={line.item_id || 'custom'} onValueChange={v => v === 'custom' ? updateLine(index, { item_id: null, item_name: '' }) : chooseItem(index, v)}><SelectTrigger><SelectValue placeholder="Select stock item" /></SelectTrigger><SelectContent><SelectItem value="custom">Custom item</SelectItem>{items.map(i => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent></Select>{!line.item_id && <Input className="mt-2" value={line.item_name} onChange={e => updateLine(index, { item_name: e.target.value })} placeholder="Item name" />}</div>
                  <div className="sm:col-span-2"><Label>Quantity</Label><Input type="number" min="0.01" step="0.01" value={line.qty} onChange={e => updateLine(index, { qty: Number(e.target.value) })} /></div>
                  <div className="sm:col-span-2"><Label>Unit</Label><Input value={line.unit} onChange={e => updateLine(index, { unit: e.target.value })} /></div>
                  <div className="sm:col-span-2"><Label>Unit cost</Label><Input type="number" min="0" step="0.01" value={line.unit_cost} onChange={e => updateLine(index, { unit_cost: Number(e.target.value) })} /></div>
                  <div className="flex items-end sm:col-span-1"><Button type="button" variant="ghost" size="icon" disabled={lines.length === 1} onClick={() => setLines(p => p.filter((_, i) => i !== index))} aria-label="Remove item"><XCircle className="h-4 w-4" /></Button></div>
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setLines(p => [...p, blankLine()])}><Plus className="mr-1 h-4 w-4" />Add item</Button>
            </div>
            <div><Label>Internal note</Label><Textarea value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} placeholder="Why this is needed or any supplier instructions" /></div>
            <div className="flex justify-between border-t pt-3 text-sm"><span>Estimated total</span><strong>{formatMoney(total, form.currency)}</strong></div>
          </div>
          <DialogFooter className="gap-2"><SubmitButton variant="outline" busy={createGuard.busy} stage={createGuard.stage} onClick={() => createGuard.run(() => save(false))}>Save draft</SubmitButton><SubmitButton busy={createGuard.busy} stage={createGuard.stage} onClick={() => createGuard.run(() => save(true))}><Send className="mr-1 h-4 w-4" />Send for approval</SubmitButton></DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!detail} onOpenChange={open => { if (!open) { setDetail(null); setDecision(null); setDecisionNote(''); } }}>
        <DialogContent className="flex max-h-[calc(100dvh-1rem)] max-w-xl flex-col overflow-hidden">
          {detail && <>
            <DialogHeader><DialogTitle>{detail.request_no || `PR-${detail.id.slice(0, 8)}`}</DialogTitle></DialogHeader>
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
              <div className="flex flex-wrap gap-2"><Badge variant={tone[detail.status] || 'outline'}>{PURCHASE_STATUS_LABEL[detail.status]}</Badge>{detail.urgency !== 'normal' && <Badge variant="destructive">{detail.urgency}</Badge>}</div>
              <div className="grid grid-cols-2 gap-3 text-sm"><div><p className="text-muted-foreground">Purpose</p><p>{detail.purpose || '—'}</p></div><div><p className="text-muted-foreground">Supplier</p><p>{detail.supplier || '—'}</p></div></div>
              <div className="divide-y border">{detailLines.map((line, i) => <div key={line.id || i} className="flex justify-between gap-3 p-3 text-sm"><div><p className="font-medium">{line.item_name}</p><p className="text-muted-foreground">{line.qty} {line.unit} × {formatMoney(line.unit_cost, detail.currency)}</p>{!line.item_id && <Badge variant="outline" className="mt-1">Not linked to stock</Badge>}</div><strong>{formatMoney(lineTotal(line), detail.currency)}</strong></div>)}</div>
              <div className="flex justify-between text-sm"><span>Estimated total</span><strong>{formatMoney(detail.estimated_total, detail.currency)}</strong></div>
              {detail.fx_rate && detail.currency !== 'USD' && <p className="text-xs text-muted-foreground">Saved FX rate: {Number(detail.fx_rate).toFixed(6)} {detail.currency} per USD</p>}
              {detail.requester_note && <div><p className="text-xs text-muted-foreground">Request note</p><p className="text-sm">{detail.requester_note}</p></div>}
              {detail.decision_note && <div className="border-l-2 border-muted-foreground/40 pl-3"><p className="text-xs text-muted-foreground">Internal decision note</p><p className="text-sm">{detail.decision_note}</p></div>}
              {decision && <div className="space-y-2"><Label>{decision === 'approved' ? 'Approval note (optional)' : 'Internal reason'}</Label><Textarea value={decisionNote} onChange={e => setDecisionNote(e.target.value)} placeholder={decision === 'changes_requested' ? 'What should be changed?' : decision === 'rejected' ? 'Why is this declined?' : 'Optional purchase instructions'} /><SubmitButton busy={actionGuard.busy} stage={actionGuard.stage} onClick={() => actionGuard.run(runDecision)}>{decision === 'approved' ? 'Confirm approval' : decision === 'rejected' ? 'Confirm rejection' : 'Send back'}</SubmitButton></div>}
              {(detail.status === 'approved' || detail.status === 'ordered') && canReceive && <div className="space-y-2 border-t pt-3"><Label>Receiving note (optional)</Label><Textarea value={receiveNote} onChange={e => setReceiveNote(e.target.value)} placeholder="Delivery reference, damaged items, or quantity note" /></div>}
            </div>
            <DialogFooter className="flex-wrap gap-2">
              {(detail.status === 'draft' || detail.status === 'changes_requested') && detail.requested_by === user?.id && <SubmitButton busy={actionGuard.busy} stage={actionGuard.stage} onClick={() => actionGuard.run(submitDraft)}><Send className="mr-1 h-4 w-4" />Send for approval</SubmitButton>}
              {detail.status === 'pending_approval' && canApprove && !decision && <><Button variant="outline" onClick={() => setDecision('changes_requested')}>Request changes</Button><Button variant="destructive" onClick={() => setDecision('rejected')}>Reject</Button><Button onClick={() => setDecision('approved')}><CheckCircle2 className="mr-1 h-4 w-4" />Approve</Button></>}
              {detail.status === 'approved' && canApprove && <SubmitButton variant="outline" busy={actionGuard.busy} stage={actionGuard.stage} onClick={() => actionGuard.run(order)}><ShoppingCart className="mr-1 h-4 w-4" />Mark ordered</SubmitButton>}
              {(detail.status === 'approved' || detail.status === 'ordered') && canReceive && <SubmitButton busy={actionGuard.busy} stage={actionGuard.stage} onClick={() => actionGuard.run(receive)}><PackageCheck className="mr-1 h-4 w-4" />Receive into stock</SubmitButton>}
            </DialogFooter>
          </>}
        </DialogContent>
      </Dialog>
    </div>
  );
}