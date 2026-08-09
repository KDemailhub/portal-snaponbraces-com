import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { signupRequestDecide } from '@/lib/signup-request-decide.functions';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { toast } from 'sonner';
import { CheckCircle2, XCircle, MessageSquareWarning, MapPin, Mail, Phone, Briefcase, Search, Inbox } from 'lucide-react';
import { format } from 'date-fns';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';

interface SignupRequest {
  id: string;
  created_at: string;
  full_name: string;
  email: string;
  phone_country_code: string;
  phone_number: string;
  address: string;
  city: string;
  title: string;
  organization: string | null;
  notes: string | null;
  status: 'pending' | 'info_requested' | 'approved' | 'rejected' | 'cancelled';
  assigned_role: string | null;
  admin_notes: string | null;
  info_request_message: string | null;
  info_request_count: number;
  reviewed_at: string | null;
  created_user_id: string | null;
}

const ROLES = [
  'user', 'doctor', 'clinic', 'lab', 'customer_agent', 'coordinator',
  'accounts', 'sales', 'production', 'dispatch', 'designer',
];

const STATUS_TABS: { value: SignupRequest['status'] | 'all'; label: string }[] = [
  { value: 'pending', label: 'Pending' },
  { value: 'info_requested', label: 'Info Requested' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All' },
];

export default function AdminSignupRequests() {
  useDocumentTitle('Signup Requests');
  const [rows, setRows] = useState<SignupRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<SignupRequest['status'] | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [notifyFlag, setNotifyFlag] = useState(false);

  const [approveOpen, setApproveOpen] = useState<SignupRequest | null>(null);
  const [approveRole, setApproveRole] = useState('user');
  const [approveNote, setApproveNote] = useState('');
  const [approveExtra, setApproveExtra] = useState('');

  const [infoOpen, setInfoOpen] = useState<SignupRequest | null>(null);
  const [infoMessage, setInfoMessage] = useState('');

  const [rejectOpen, setRejectOpen] = useState<SignupRequest | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from('signup_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    setRows((data as any) || []);
    setLoading(false);
  };

  const loadFlag = async () => {
    const { data } = await supabase
      .from('app_feature_flags')
      .select('enabled')
      .eq('name', 'notify_admins_on_signup_request')
      .maybeSingle();
    setNotifyFlag(!!data?.enabled);
  };

  useEffect(() => {
    load();
    loadFlag();
    const channel = supabase
      .channel(`signup-requests-${Math.random().toString(36).slice(2, 8)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'signup_requests' }, () => load())
      .subscribe();
    return () => { supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleNotify = async (v: boolean) => {
    setNotifyFlag(v);
    const { error } = await supabase
      .from('app_feature_flags')
      .update({ enabled: v })
      .eq('name', 'notify_admins_on_signup_request');
    if (error) {
      toast.error('Failed to update setting');
      setNotifyFlag(!v);
    } else {
      toast.success(v ? 'Admins will now be notified of new requests' : 'Admin notifications muted');
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(r => {
      if (tab !== 'all' && r.status !== tab) return false;
      if (!q) return true;
      return r.full_name.toLowerCase().includes(q)
        || r.email.toLowerCase().includes(q)
        || r.city.toLowerCase().includes(q)
        || (r.organization || '').toLowerCase().includes(q);
    });
  }, [rows, tab, search]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { pending: 0, info_requested: 0, approved: 0, rejected: 0, all: rows.length };
    rows.forEach(r => { c[r.status] = (c[r.status] || 0) + 1; });
    return c;
  }, [rows]);

  const openApprove = (r: SignupRequest) => {
    setApproveOpen(r); setApproveRole(r.assigned_role || 'user'); setApproveNote(''); setApproveExtra('');
  };
  const openInfo = (r: SignupRequest) => { setInfoOpen(r); setInfoMessage(''); };
  const openReject = (r: SignupRequest) => { setRejectOpen(r); setRejectReason(''); };

  const submitDecision = async (id: string, body: Record<string, any>, successMsg: string, closer: () => void) => {
    setBusy(true);
    try {
      await signupRequestDecide({ data: { id, ...body } as never });
    } catch (e) {
      setBusy(false);
      toast.error(e instanceof Error ? e.message : 'Action failed');
      return;
    }
    setBusy(false);
    toast.success(successMsg);
    closer();
    load();
  };

  return (
    <div className="p-4 md:p-6 space-y-4 max-w-6xl mx-auto">
      <header className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2"><Inbox className="w-6 h-6" /> Signup Requests</h1>
          <p className="text-sm text-muted-foreground">External users awaiting access. Approving creates the user and sends a password-setup link.</p>
        </div>
        <div className="flex items-center gap-2 border rounded-lg px-3 py-2 bg-card">
          <Switch checked={notifyFlag} onCheckedChange={toggleNotify} id="notify-flag" />
          <Label htmlFor="notify-flag" className="text-xs cursor-pointer">Email/notify admins on new requests</Label>
        </div>
      </header>

      <div className="flex items-center gap-2">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-2 top-2.5 w-4 h-4 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search name, email, city…" className="pl-8" />
        </div>
      </div>

      <Tabs value={tab} onValueChange={v => setTab(v as any)}>
        <TabsList>
          {STATUS_TABS.map(t => (
            <TabsTrigger key={t.value} value={t.value} className="gap-2">
              {t.label}
              <Badge variant="secondary" className="ml-1">{counts[t.value] || 0}</Badge>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value={tab} className="space-y-3 mt-4">
          {loading ? (
            <div className="text-sm text-muted-foreground py-12 text-center">Loading…</div>
          ) : filtered.length === 0 ? (
            <div className="text-sm text-muted-foreground py-12 text-center border rounded-lg">No requests in this view.</div>
          ) : filtered.map(r => (
            <Card key={r.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <CardTitle className="text-base flex items-center gap-2 flex-wrap">
                      {r.title} {r.full_name}
                      <StatusBadge status={r.status} />
                      {r.info_request_count > 0 && (
                        <Badge variant="outline" className="text-[10px]">{r.info_request_count} info request{r.info_request_count > 1 ? 's' : ''}</Badge>
                      )}
                    </CardTitle>
                    <p className="text-xs text-muted-foreground">{format(new Date(r.created_at), 'dd/MM/yyyy HH:mm')}</p>
                  </div>
                  {r.status !== 'approved' && r.status !== 'rejected' && (
                    <div className="flex items-center gap-2 flex-wrap">
                      <Button size="sm" onClick={() => openApprove(r)} className="gap-1"><CheckCircle2 className="w-4 h-4" />Approve</Button>
                      <Button size="sm" variant="secondary" onClick={() => openInfo(r)} className="gap-1"><MessageSquareWarning className="w-4 h-4" />Request info</Button>
                      <Button size="sm" variant="ghost" onClick={() => openReject(r)} className="gap-1 text-destructive"><XCircle className="w-4 h-4" />Reject</Button>
                    </div>
                  )}
                </div>
              </CardHeader>
              <CardContent className="text-sm space-y-1.5">
                <Row icon={<Mail className="w-4 h-4" />}>{r.email}</Row>
                <Row icon={<Phone className="w-4 h-4" />}>{r.phone_country_code} {r.phone_number}</Row>
                <Row icon={<MapPin className="w-4 h-4" />}>{r.address}, {r.city}</Row>
                {r.organization && <Row icon={<Briefcase className="w-4 h-4" />}>{r.organization}</Row>}
                {r.notes && <div className="text-xs text-muted-foreground italic border-l-2 border-muted pl-2 mt-1">{r.notes}</div>}
                {r.assigned_role && <div className="text-xs"><span className="text-muted-foreground">Approved as:</span> <Badge variant="outline">{r.assigned_role}</Badge></div>}
                {r.info_request_message && <div className="text-xs bg-muted/40 rounded p-2 mt-1"><span className="font-medium">Last info request:</span> {r.info_request_message}</div>}
                {r.admin_notes && <div className="text-xs text-muted-foreground"><span className="font-medium">Internal note:</span> {r.admin_notes}</div>}
              </CardContent>
            </Card>
          ))}
        </TabsContent>
      </Tabs>

      {/* Approve dialog */}
      <Dialog open={!!approveOpen} onOpenChange={o => !o && setApproveOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve {approveOpen?.full_name}</DialogTitle>
            <DialogDescription>Creates the user account and sends a password-setup link to {approveOpen?.email}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Assign role *</Label>
              <Select value={approveRole} onValueChange={setApproveRole}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{ROLES.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground">You can fine-tune permissions and assign company/circle from Team Management afterward.</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Extra note in the email (optional)</Label>
              <Textarea value={approveExtra} onChange={e => setApproveExtra(e.target.value)} rows={2} placeholder="A short welcome line, or onboarding tip." />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Internal admin note (optional, not sent)</Label>
              <Textarea value={approveNote} onChange={e => setApproveNote(e.target.value)} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setApproveOpen(null)}>Cancel</Button>
            <Button disabled={busy} onClick={() => approveOpen && submitDecision(approveOpen.id, {
              action: 'approve', role: approveRole, admin_notes: approveNote || null, message: approveExtra || null,
            }, 'Approved — password-setup link sent', () => setApproveOpen(null))}>
              {busy ? 'Approving…' : 'Approve & send link'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Info dialog */}
      <Dialog open={!!infoOpen} onOpenChange={o => !o && setInfoOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Request more info from {infoOpen?.full_name}</DialogTitle>
            <DialogDescription>Sends an email asking for additional details. Replies go to your inbox.</DialogDescription>
          </DialogHeader>
          <Textarea value={infoMessage} onChange={e => setInfoMessage(e.target.value)} rows={5}
            placeholder="e.g. Could you share your clinic registration certificate or a brief description of how you'd use the portal?" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setInfoOpen(null)}>Cancel</Button>
            <Button disabled={busy || infoMessage.trim().length < 5} onClick={() => infoOpen && submitDecision(infoOpen.id, {
              action: 'request_info', message: infoMessage,
            }, 'Email sent to applicant', () => setInfoOpen(null))}>
              {busy ? 'Sending…' : 'Send email'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject dialog */}
      <Dialog open={!!rejectOpen} onOpenChange={o => !o && setRejectOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {rejectOpen?.full_name}'s request</DialogTitle>
            <DialogDescription>Optional reason will be included in the email to the applicant.</DialogDescription>
          </DialogHeader>
          <Textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)} rows={4} placeholder="Reason (optional, polite)…" />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRejectOpen(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy} onClick={() => rejectOpen && submitDecision(rejectOpen.id, {
              action: 'reject', message: rejectReason || null,
            }, 'Request rejected', () => setRejectOpen(null))}>
              {busy ? 'Sending…' : 'Reject & notify'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Row({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return <div className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">{icon}</span>{children}</div>;
}

function StatusBadge({ status }: { status: SignupRequest['status'] }) {
  const map: Record<SignupRequest['status'], { v: any; label: string }> = {
    pending: { v: 'default', label: 'Pending' },
    info_requested: { v: 'secondary', label: 'Info requested' },
    approved: { v: 'outline', label: 'Approved' },
    rejected: { v: 'destructive', label: 'Rejected' },
    cancelled: { v: 'outline', label: 'Cancelled' },
  };
  const m = map[status];
  return <Badge variant={m.v} className="text-[10px]">{m.label}</Badge>;
}