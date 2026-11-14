import { useState, useEffect, useMemo } from 'react';
import { EXCLUDE_ESTIMATES } from '@/lib/invoice-scope';
import { ReadFailureChip } from '@/components/ui/read-failure';
import { firstReadError } from '@/lib/read-error';
import { useNavigate, useLocation } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { manageUser } from '@/lib/manage-user.functions';
import { seedDemoUsers } from '@/lib/seed-demo-users.functions';
import { useAuth } from '@/hooks/useAuth';
import { formatDate } from '@/lib/utils';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { toast } from 'sonner';
import {
  Search, Users, Building2, FlaskConical, Briefcase, User, Edit2, Save, X, Trash2,
  FolderOpen, FileText, CreditCard, Receipt, DollarSign, MessageSquare, History, Link2, Plus, ChevronRight, TrendingUp,
  Truck,
} from 'lucide-react';
import { ExportMenu } from '@/components/ExportMenu';
import { EmptyState } from '@/components/ui/empty-state';
import { EntityAvatar } from '@/components/ui/entity-avatar';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import InquiryFunnel from '@/components/crm/InquiryFunnel';
import PageQuickFab from '@/components/PageQuickFab';
import { Users as UsersIcon } from 'lucide-react';
import ThumbnailPickerSheet from '@/components/ThumbnailPickerSheet';
import { ImagePlus } from 'lucide-react';

// Unified entity type for both users and settings_entities
interface CRMEntity {
  kind: 'user' | 'clinic' | 'lab' | 'company' | 'doctor' | 'vendor';
  id: string; // user_id for users, entity id for settings_entities
  name: string;
  email?: string;
  phone?: string;
  role?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
  gst_number?: string;
  contact_person?: string;
  notes?: string;
  clinic_name?: string; // for user profiles
}

// initialTypeFilter lets deep links (e.g. /crm?kind=vendor from the sidebar's
// "Vendors" entry) open the hub with a type chip already selected.
export default function CRMHub({ initialTypeFilter }: { initialTypeFilter?: string }) {
  const { user } = useAuth();
  const { isAdmin, isAccounts } = useRole();
  const { can } = usePermissions();
  const canEditCrm = isAdmin || can('crm', 'edit');
  const canDeleteCrm = isAdmin || can('crm', 'delete');
  const navigate = useNavigate();
  const [entities, setEntities] = useState<CRMEntity[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>(
    initialTypeFilter && ['all', 'user', 'clinic', 'lab', 'company', 'doctor', 'vendor'].includes(initialTypeFilter)
      ? initialTypeFilter
      : 'all'
  );
  const [selected, setSelected] = useState<CRMEntity | null>(null);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<Partial<CRMEntity>>({});
  const [deleteTarget, setDeleteTarget] = useState<CRMEntity | null>(null);
  const [thumbPickerOpen, setThumbPickerOpen] = useState(false);
  const [entityThumbs, setEntityThumbs] = useState<Record<string, string | null>>({});

  // Linked data for selected entity
  const [linkedProjects, setLinkedProjects] = useState<any[]>([]);
  const [linkedInvoices, setLinkedInvoices] = useState<any[]>([]);
  const [linkedAssignments, setLinkedAssignments] = useState<any[]>([]);
  const [linkedActivity, setLinkedActivity] = useState<any[]>([]);
  const [linkedExpenses, setLinkedExpenses] = useState<any[]>([]);
  const [linkedReceipts, setLinkedReceipts] = useState<any[]>([]);
  const [linkedComms, setLinkedComms] = useState<any[]>([]);
  const [linkedAssets, setLinkedAssets] = useState<any[]>([]);
  const [detailTab, setDetailTab] = useState('profile');
  const [linkedError, setLinkedError] = useState<string | null>(null);

  useEffect(() => {
    fetchEntities();
  }, []);

  // Deep link: /crm?entity=<id> opens that record straight away, so chips
  // elsewhere in the app can point at a clinic / doctor / lab / company.
  // Read the param reactively: switching from ?entity=A to ?entity=B (or
  // arriving from another deep link while a record is open) must follow.
  const location = useLocation();
  const wantedEntity = useMemo(
    () => new URLSearchParams(location.search).get('entity'),
    [location.search],
  );
  useEffect(() => {
    if (loading || entities.length === 0 || !wantedEntity) return;
    if (selected?.id === wantedEntity) return;
    const match = entities.find(e => e.id === wantedEntity);
    if (match) void selectEntity(match);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, entities, wantedEntity]);

  const fetchEntities = async () => {
    const allEntities: CRMEntity[] = [];

    // Fetch user profiles + roles
    const { data: profiles } = await supabase.from('profiles').select('*');
    const { data: roles } = await supabase.from('user_roles').select('*');
    const roleMap: Record<string, string> = {};
    (roles || []).forEach(r => { roleMap[r.user_id] = r.role; });

    (profiles || []).forEach(p => {
      allEntities.push({
        kind: 'user',
        id: p.user_id,
        name: p.display_name || p.email || 'Unknown',
        email: p.email || undefined,
        role: roleMap[p.user_id] || 'user',
        clinic_name: p.clinic_name || undefined,
      });
    });

    // Fetch settings_entities
    const { data: settingsEntities } = await supabase.from('settings_entities').select('*').eq('is_deleted', false);
    const thumbs: Record<string, string | null> = {};
    (profiles || []).forEach((p: any) => { if (p.thumbnail_url) thumbs[p.user_id] = p.thumbnail_url; });
    (settingsEntities || []).forEach((e: any) => { if (e.thumbnail_url) thumbs[e.id] = e.thumbnail_url; });
    setEntityThumbs(thumbs);
    (settingsEntities || []).forEach(e => {
      allEntities.push({
        kind: e.entity_type as any,
        id: e.id,
        name: e.entity_name,
        email: e.email || undefined,
        phone: e.phone || undefined,
        address: e.address || undefined,
        city: e.city || undefined,
        state: e.state || undefined,
        country: e.country || undefined,
        gst_number: e.gst_number || undefined,
        contact_person: e.contact_person || undefined,
        notes: e.notes || undefined,
      });
    });

    setEntities(allEntities);
    setLoading(false);
  };

  const filtered = useMemo(() => {
    let result = entities;
    if (typeFilter !== 'all') result = result.filter(e => e.kind === typeFilter);
    if (search) {
      const q = search.toLowerCase();
      result = result.filter(e =>
        e.name.toLowerCase().includes(q) ||
        (e.email || '').toLowerCase().includes(q) ||
        (e.contact_person || '').toLowerCase().includes(q)
      );
    }
    return result.sort((a, b) => a.name.localeCompare(b.name));
  }, [entities, typeFilter, search]);

  const selectEntity = async (entity: CRMEntity) => {
    setSelected(entity);
    setEditing(false);
    setDetailTab('profile');
    // Fetch all linked data in parallel
    await fetchLinkedData(entity);
  };

  const fetchLinkedData = async (entity: CRMEntity) => {
    if (entity.kind === 'user') {
      const [projects, invoices, assignments, activity, expenses, comms, assets] = await Promise.all([
        supabase.from('patients').select('id, patient_name, created_at, clinic_name, lab_name, company_name')
          .or(`primary_user_id.eq.${entity.id},secondary_user_id.eq.${entity.id},user_id.eq.${entity.id}`)
          .order('created_at', { ascending: false }).limit(50),
        supabase.from('invoices').select('id, patient_name, amount_usd, balance_due, status, created_at, invoice_number')
          .eq('is_deleted', false).or(EXCLUDE_ESTIMATES).or(`user_id.eq.${entity.id},primary_user_id.eq.${entity.id}`)
          .order('created_at', { ascending: false }).limit(50),
        supabase.from('user_assignments').select('*').eq('user_id', entity.id),
        supabase.from('audit_logs').select('*').eq('user_id', entity.id).order('created_at', { ascending: false }).limit(30),
        supabase.from('expenses').select('*').eq('user_id', entity.id).eq('is_deleted', false).order('created_at', { ascending: false }).limit(30),
        supabase.from('communications').select('*').eq('sender_id', entity.id).order('created_at', { ascending: false }).limit(30),
        supabase.from('assets').select('id, original_name, file_url, file_type, created_at, case_id').eq('is_deleted', false).limit(100),
      ]);
      // Linked money/projects: a failed read here would show "nothing linked".
      const failure = firstReadError(projects, invoices, assignments, activity, expenses, comms, assets);
      setLinkedError(failure);
      if (failure) return;
      setLinkedProjects(projects.data || []);
      setLinkedInvoices(invoices.data || []);
      setLinkedAssignments(assignments.data || []);
      setLinkedActivity(activity.data || []);
      setLinkedExpenses(expenses.data || []);
      setLinkedComms(comms.data || []);
      // Filter assets by linked project IDs
      const projectIds = new Set((projects.data || []).map((p: any) => p.id));
      setLinkedAssets((assets.data || []).filter((a: any) => a.case_id && projectIds.has(a.case_id)));

      // Fetch receipts from linked invoices
      const invIds = (invoices.data || []).map((i: any) => i.id);
      if (invIds.length > 0) {
        const { data: receipts } = await supabase.from('receipts').select('*').eq('is_deleted', false).in('invoice_id', invIds);
        setLinkedReceipts(receipts || []);
      } else {
        setLinkedReceipts([]);
      }
    } else {
      // For clinic/lab/company/doctor: match on the real link first, then fall
      // back to the legacy typed name so nothing disappears mid-migration.
      const entityName = entity.name;
      const nameFieldMap: Record<string, string> = { clinic: 'clinic_name', lab: 'lab_name', company: 'company_name', doctor: 'doctor_name' };
      const idFieldMap: Record<string, string> = { clinic: 'clinic_id', lab: 'lab_id', company: 'company_id', doctor: 'doctor_id' };
      const nameField = nameFieldMap[entity.kind] || 'company_name';
      const idField = idFieldMap[entity.kind] || 'company_id';
      const projectCols = 'id, patient_name, created_at, clinic_name, lab_name, company_name, primary_user_id, secondary_user_id';

      const [byId, byName, assignById, assignByName] = await Promise.all([
        (supabase.from('patients').select(projectCols) as any).eq(idField, entity.id).order('created_at', { ascending: false }).limit(50),
        (supabase.from('patients').select(projectCols) as any).eq(nameField, entityName).order('created_at', { ascending: false }).limit(50),
        (supabase.from('user_assignments').select('*') as any).eq('assignment_entity_id', entity.id),
        (supabase.from('user_assignments').select('*') as any).eq('assignment_type', entity.kind).eq('assignment_value', entityName),
      ]);

      const dedupe = <T extends { id: string }>(...lists: (T[] | null | undefined)[]) => {
        const map = new Map<string, T>();
        lists.forEach(list => (list || []).forEach(row => { if (row?.id) map.set(row.id, row); }));
        return Array.from(map.values());
      };

      const projectRows = dedupe<any>(byId.data, byName.data);
      setLinkedProjects(projectRows);
      setLinkedAssignments(dedupe<any>(assignById.data, assignByName.data));

      // Invoices from linked projects
      const projectIds = projectRows.map((p: any) => p.id);
      if (projectIds.length > 0) {
        const { data: invoices } = await supabase.from('invoices').select('id, patient_name, amount_usd, balance_due, status, created_at, invoice_number')
          .eq('is_deleted', false).or(EXCLUDE_ESTIMATES).in('patient_id', projectIds).order('created_at', { ascending: false });
        setLinkedInvoices(invoices || []);
        const invIds = (invoices || []).map((i: any) => i.id);
        if (invIds.length > 0) {
          const { data: receipts } = await supabase.from('receipts').select('*').eq('is_deleted', false).in('invoice_id', invIds);
          setLinkedReceipts(receipts || []);
        } else setLinkedReceipts([]);

        const { data: assets } = await supabase.from('assets').select('id, original_name, file_url, file_type, created_at, case_id')
          .eq('is_deleted', false).in('case_id', projectIds);
        setLinkedAssets(assets || []);
      } else {
        setLinkedInvoices([]);
        setLinkedReceipts([]);
        setLinkedAssets([]);
      }

      // Activity by entity name in target_name
      const { data: activity } = await supabase.from('audit_logs').select('*')
        .eq('target_name', entityName).order('created_at', { ascending: false }).limit(30);
      setLinkedActivity(activity || []);
      setLinkedExpenses([]);
      setLinkedComms([]);
    }
  };

  const startEdit = () => {
    if (!selected) return;
    setEditForm({ ...selected });
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!selected || !editForm) return;
    if (selected.kind === 'user') {
      await supabase.from('profiles').update({
        display_name: editForm.name,
        email: editForm.email,
        clinic_name: editForm.clinic_name,
      }).eq('user_id', selected.id);
      toast.success('Profile updated');
    } else {
      await supabase.from('settings_entities').update({
        entity_name: editForm.name,
        email: editForm.email,
        phone: editForm.phone,
        address: editForm.address,
        city: editForm.city,
        state: editForm.state,
        country: editForm.country,
        gst_number: editForm.gst_number,
        contact_person: editForm.contact_person,
        notes: editForm.notes,
      }).eq('id', selected.id);
      toast.success('Entity updated');
    }
    setEditing(false);
    setEntities(prev => prev.map(e => e.id === selected.id ? { ...e, ...editForm } as CRMEntity : e));
    setSelected(prev => prev ? { ...prev, ...editForm } as CRMEntity : null);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.kind === 'user') {
      try {
        await manageUser({ data: { action: 'delete_user', user_id: deleteTarget.id } });
        toast.success('User deleted');
      } catch {
        toast.error('Failed to delete user');
        setDeleteTarget(null);
        return;
      }
    } else {
      await supabase.from('settings_entities').update({ is_deleted: true }).eq('id', deleteTarget.id);
      toast.success('Entity deleted (soft-delete)');
    }
    setEntities(prev => prev.filter(e => e.id !== deleteTarget.id));
    if (selected?.id === deleteTarget.id) setSelected(null);
    setDeleteTarget(null);
  };

  // Ledger summary
  const ledger = useMemo(() => {
    const totalBilled = linkedInvoices.reduce((s: number, i: any) => s + (i.amount_usd || 0), 0);
    const totalPaid = linkedInvoices.filter((i: any) => i.status === 'paid').reduce((s: number, i: any) => s + (i.amount_usd || 0), 0);
    const totalReceipts = linkedReceipts.reduce((s: number, r: any) => s + (r.amount || 0), 0);
    const totalExpenses = linkedExpenses.reduce((s: number, e: any) => s + (e.amount || 0), 0);
    const outstanding = linkedInvoices.reduce((s: number, i: any) => s + (i.balance_due || 0), 0);
    return { totalBilled, totalPaid, totalReceipts, totalExpenses, outstanding };
  }, [linkedInvoices, linkedReceipts, linkedExpenses]);

  const kindIcon = (kind: string) => {
    switch (kind) {
      case 'user': return <User className="w-3.5 h-3.5" />;
      case 'clinic': return <Building2 className="w-3.5 h-3.5" />;
      case 'lab': return <FlaskConical className="w-3.5 h-3.5" />;
      case 'company': return <Briefcase className="w-3.5 h-3.5" />;
      case 'vendor': return <Truck className="w-3.5 h-3.5" />;
      default: return <Users className="w-3.5 h-3.5" />;
    }
  };

  const kindColor = (kind: string) => {
    switch (kind) {
      case 'user': return 'bg-info/10 text-info';
      case 'clinic': return 'bg-success/10 text-success';
      case 'lab': return 'bg-primary/10 text-primary';
      case 'company': return 'bg-warning/10 text-warning';
      case 'vendor': return 'bg-accent text-accent-foreground';
      default: return 'bg-muted text-muted-foreground';
    }
  };

  return (
    <div className="min-h-screen bg-background">
      <main className="container mx-auto px-4 py-6">
        <PageHeader
          title="Contacts"
          description="Manage contacts, clinics, labs, companies, vendors, and users."
          breadcrumbs={[{ label: 'Home', to: '/' }, { label: 'Operations' }, { label: 'Contacts' }]}
          actions={
            <>
              {(isAdmin || isAccounts) && (
                <Button size="sm" variant="outline" onClick={() => navigate('/analytics/vendors')}>
                  <TrendingUp className="h-3.5 w-3.5 mr-1.5" /> Vendor performance
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={async () => {
                try {
                  const data = await seedDemoUsers();
                  const created = (data?.results ?? []).filter((r: { status: string }) => r.status !== 'error').length;
                  toast.success(`Demo users ready (${created}/9)`, {
                    description: `Password for all: ${data?.password ?? 'Demo@2024!'} · emails: *.demo@kdx.test`,
                    duration: 12000,
                  });
                  fetchEntities();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Seed failed');
                }
              }}>
                <Users className="h-3.5 w-3.5 mr-1.5" /> Seed demo users (all roles)
              </Button>
            </>
          }
        />
        <div className="mb-4">
          <InquiryFunnel />
        </div>
        <div className="flex gap-4 h-[calc(100vh-140px)]">
          {/* Left panel: Entity list */}
          <div className="w-80 shrink-0 flex flex-col border rounded-lg bg-card">
            <div className="p-3 border-b space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input placeholder="Search entities..." className="pl-9 h-9" value={search} onChange={e => setSearch(e.target.value)} />
              </div>
              <div className="flex gap-1 flex-wrap">
                {['all', 'user', 'clinic', 'lab', 'company', 'doctor', 'vendor'].map(t => (
                  <Button key={t} variant={typeFilter === t ? 'default' : 'outline'} size="sm" className="h-6 text-[10px] px-2"
                    onClick={() => setTypeFilter(t)}>
                    {t === 'all' ? 'All' : t.charAt(0).toUpperCase() + t.slice(1)}s
                  </Button>
                ))}
              </div>
              <p className="text-[10px] text-muted-foreground">{filtered.length} entities</p>
            </div>
            <ScrollArea className="flex-1">
              <div className="p-2 space-y-0.5">
                {loading ? (
                  <p className="text-sm text-muted-foreground text-center py-6">Loading...</p>
                ) : filtered.length === 0 && typeFilter === 'vendor' ? (
                  <EmptyState icon={Users} title="No vendors yet" description={isAdmin ? 'Add vendors under Settings → Records → Vendors.' : 'Ask an administrator to add vendors under Settings → Vendors.'} className="py-6" />
                ) : filtered.length === 0 ? (
                  <EmptyState icon={Users} title="No entities found" description="Try a different filter or add a new contact." className="py-6" />
                ) : filtered.map(entity => (
                  <div
                    key={`${entity.kind}-${entity.id}`}
                    onClick={() => selectEntity(entity)}
                    className={`flex items-center gap-2 p-2 rounded-md cursor-pointer transition-colors text-sm ${selected?.id === entity.id && selected?.kind === entity.kind ? 'bg-accent text-accent-foreground' : 'hover:bg-muted'}`}
                  >
                    <div className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${kindColor(entity.kind)}`}>
                      {kindIcon(entity.kind)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium truncate">{entity.name}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{entity.email || entity.contact_person || entity.kind}</p>
                    </div>
                    <Badge variant="outline" className="text-[9px] shrink-0 capitalize">{entity.role || entity.kind}</Badge>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </div>

          {/* Right panel: Detail view */}
          <div className="flex-1 border rounded-lg bg-card overflow-hidden">
            {!selected ? (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                <div className="text-center">
                  <Users className="w-12 h-12 mx-auto mb-3 opacity-30" />
                  <p className="text-sm">Select an entity to view details</p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col h-full">
                {/* Header */}
                <div className="p-4 border-b flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="relative group">
                      {entityThumbs[selected.id] ? (
                        <img src={entityThumbs[selected.id]!} alt="" className="w-10 h-10 rounded-full object-cover" />
                      ) : (
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center ${kindColor(selected.kind)}`}>
                          {kindIcon(selected.kind)}
                        </div>
                      )}
                      {canEditCrm && (
                        <button
                          type="button"
                          onClick={() => setThumbPickerOpen(true)}
                          className="absolute inset-0 flex items-center justify-center rounded-full bg-black/40 opacity-0 group-hover:opacity-100 transition"
                          title="Change thumbnail"
                        >
                          <ImagePlus className="w-4 h-4 text-white" />
                        </button>
                      )}
                    </div>
                    <div>
                      <h2 className="font-semibold text-lg">{selected.name}</h2>
                      <p className="text-xs text-muted-foreground capitalize">{selected.role || selected.kind}{selected.email ? ` • ${selected.email}` : ''}</p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {!editing ? (
                      canEditCrm && <Button variant="outline" size="sm" onClick={startEdit}><Edit2 className="w-3 h-3 mr-1" /> Edit</Button>
                    ) : (
                      <>
                        <Button variant="default" size="sm" onClick={saveEdit}><Save className="w-3 h-3 mr-1" /> Save</Button>
                        <Button variant="ghost" size="sm" onClick={() => setEditing(false)}><X className="w-3 h-3" /></Button>
                      </>
                    )}
                    {canDeleteCrm && (
                      <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => setDeleteTarget(selected)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    )}
                  </div>
                </div>

                {linkedError && (
                  <div className="px-4 pt-2">
                    <ReadFailureChip what="Linked records" detail={linkedError} onRetry={() => selected && fetchLinkedData(selected)} />
                  </div>
                )}

                {/* Tabs */}
                <Tabs value={detailTab} onValueChange={setDetailTab} className="flex-1 flex flex-col overflow-hidden">
                  <div className="px-4 pt-2 border-b overflow-x-auto">
                    <TabsList className="h-8 overflow-x-auto max-w-full">
                      <TabsTrigger value="profile" className="text-xs h-7" title="Profile">Profile</TabsTrigger>
                      <TabsTrigger value="projects" className="text-xs h-7" title={`Projects (${linkedProjects.length})`}>Projects<span className="hidden min-[420px]:inline"> ({linkedProjects.length})</span></TabsTrigger>
                      <TabsTrigger value="billing" className="text-xs h-7" title={`Billing (${linkedInvoices.length})`}>Billing<span className="hidden min-[420px]:inline"> ({linkedInvoices.length})</span></TabsTrigger>
                      <TabsTrigger value="ledger" className="text-xs h-7" title="Account">Account</TabsTrigger>
                      <TabsTrigger value="assignments" className="text-xs h-7" title={`Links (${linkedAssignments.length})`}>Links<span className="hidden min-[420px]:inline"> ({linkedAssignments.length})</span></TabsTrigger>
                      <TabsTrigger value="assets" className="text-xs h-7" title={`Assets (${linkedAssets.length})`}>Assets<span className="hidden min-[420px]:inline"> ({linkedAssets.length})</span></TabsTrigger>
                      <TabsTrigger value="activity" className="text-xs h-7" title="Activity">Activity</TabsTrigger>
                      {selected.kind === 'user' && <TabsTrigger value="comms" className="text-xs h-7" title={`Chat (${linkedComms.length})`}>Chat<span className="hidden min-[420px]:inline"> ({linkedComms.length})</span></TabsTrigger>}
                    </TabsList>
                  </div>

                  <ScrollArea className="flex-1">
                    <div className="p-4">
                      <TabsContent value="profile" className="mt-0">
                        {editing ? (
                          <div className="grid grid-cols-2 gap-3 max-w-lg">
                            <div><Label className="text-xs">Name</Label><Input value={editForm.name || ''} onChange={e => setEditForm(p => ({ ...p, name: e.target.value }))} className="h-8 text-xs" /></div>
                            <div><Label className="text-xs">Email</Label><Input value={editForm.email || ''} onChange={e => setEditForm(p => ({ ...p, email: e.target.value }))} className="h-8 text-xs" /></div>
                            {selected.kind !== 'user' && (
                              <>
                                <div><Label className="text-xs">Phone</Label><Input value={editForm.phone || ''} onChange={e => setEditForm(p => ({ ...p, phone: e.target.value }))} className="h-8 text-xs" /></div>
                                <div><Label className="text-xs">Contact Person</Label><Input value={editForm.contact_person || ''} onChange={e => setEditForm(p => ({ ...p, contact_person: e.target.value }))} className="h-8 text-xs" /></div>
                                <div><Label className="text-xs">Address</Label><Input value={editForm.address || ''} onChange={e => setEditForm(p => ({ ...p, address: e.target.value }))} className="h-8 text-xs" /></div>
                                <div><Label className="text-xs">City</Label><Input value={editForm.city || ''} onChange={e => setEditForm(p => ({ ...p, city: e.target.value }))} className="h-8 text-xs" /></div>
                                <div><Label className="text-xs">State</Label><Input value={editForm.state || ''} onChange={e => setEditForm(p => ({ ...p, state: e.target.value }))} className="h-8 text-xs" /></div>
                                <div><Label className="text-xs">Country</Label><Input value={editForm.country || ''} onChange={e => setEditForm(p => ({ ...p, country: e.target.value }))} className="h-8 text-xs" /></div>
                                <div><Label className="text-xs">GST Number</Label><Input value={editForm.gst_number || ''} onChange={e => setEditForm(p => ({ ...p, gst_number: e.target.value }))} className="h-8 text-xs" /></div>
                                <div className="col-span-2"><Label className="text-xs">Notes</Label><Input value={editForm.notes || ''} onChange={e => setEditForm(p => ({ ...p, notes: e.target.value }))} className="h-8 text-xs" /></div>
                              </>
                            )}
                            {selected.kind === 'user' && (
                              <div><Label className="text-xs">Clinic Name</Label><Input value={editForm.clinic_name || ''} onChange={e => setEditForm(p => ({ ...p, clinic_name: e.target.value }))} className="h-8 text-xs" /></div>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-3 max-w-lg">
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div><span className="text-muted-foreground">Name:</span> <span className="font-medium">{selected.name}</span></div>
                              {selected.email && <div><span className="text-muted-foreground">Email:</span> <span className="font-medium">{selected.email}</span></div>}
                              {selected.phone && <div><span className="text-muted-foreground">Phone:</span> <span className="font-medium">{selected.phone}</span></div>}
                              {selected.contact_person && <div><span className="text-muted-foreground">Contact:</span> <span className="font-medium">{selected.contact_person}</span></div>}
                              {selected.address && <div className="col-span-2"><span className="text-muted-foreground">Address:</span> <span className="font-medium">{selected.address}{selected.city ? `, ${selected.city}` : ''}{selected.state ? `, ${selected.state}` : ''}{selected.country ? `, ${selected.country}` : ''}</span></div>}
                              {selected.gst_number && <div><span className="text-muted-foreground">GST:</span> <span className="font-medium">{selected.gst_number}</span></div>}
                              {selected.role && <div><span className="text-muted-foreground">Role:</span> <Badge variant="outline" className="text-[10px] capitalize">{selected.role}</Badge></div>}
                              {selected.clinic_name && <div><span className="text-muted-foreground">Clinic:</span> <span className="font-medium">{selected.clinic_name}</span></div>}
                              {selected.notes && <div className="col-span-2"><span className="text-muted-foreground">Notes:</span> <span className="font-medium italic">{selected.notes}</span></div>}
                            </div>
                          </div>
                        )}
                      </TabsContent>

                      <TabsContent value="projects" className="mt-0 space-y-2">
                        {linkedProjects.length > 0 && (
                          <div className="flex justify-end">
                            <ExportMenu
                              title={`${selected.name}-projects`}
                              rows={linkedProjects}
                              columns={[
                                { key: 'patient_name', label: 'Patient' },
                                { key: 'clinic_name', label: 'Clinic' },
                                { key: 'lab_name', label: 'Lab' },
                                { key: 'company_name', label: 'Company' },
                                { key: 'created_at', label: 'Created', format: (v) => v ? formatDate(v as string) : '' },
                              ]}
                            />
                          </div>
                        )}
                        {linkedProjects.length === 0 ? <p className="text-sm text-muted-foreground">No linked projects</p> : linkedProjects.map((p: any) => (
                          <Card key={p.id} className="cursor-pointer hover:shadow-xs" onClick={() => navigate(`/patient/${p.id}`)}>
                            <CardContent className="p-3 flex items-center justify-between gap-3">
                              <EntityAvatar patientId={p.id} name={p.patient_name} size={36} />
                              <div className="flex-1 min-w-0">
                                <p className="text-xs font-medium">{p.patient_name}</p>
                                <p className="text-[10px] text-muted-foreground">{formatDate(p.created_at)}{p.clinic_name ? ` • ${p.clinic_name}` : ''}</p>
                              </div>
                              <ChevronRight className="w-4 h-4 text-muted-foreground" />
                            </CardContent>
                          </Card>
                        ))}
                      </TabsContent>

                      <TabsContent value="billing" className="mt-0 space-y-2">
                        {linkedInvoices.length === 0 ? <p className="text-sm text-muted-foreground">No invoices</p> : linkedInvoices.map((i: any) => (
                          <Card key={i.id} className="cursor-pointer hover:shadow-xs" onClick={() => navigate(`/billing/${i.id}`)}>
                            <CardContent className="p-3 flex items-center justify-between">
                              <div>
                                <p className="text-xs font-medium">{i.patient_name} {i.invoice_number && <span className="font-mono text-muted-foreground">#{i.invoice_number}</span>}</p>
                                <p className="text-[10px] text-muted-foreground">${(i.amount_usd || 0).toLocaleString()} • {formatDate(i.created_at)}</p>
                              </div>
                              <Badge variant="outline" className="text-[9px] capitalize">{i.status}</Badge>
                            </CardContent>
                          </Card>
                        ))}
                      </TabsContent>

                      <TabsContent value="ledger" className="mt-0">
                        <div className="max-w-sm space-y-3">
                          <div className="space-y-2 text-sm">
                            <div className="flex justify-between p-2 bg-muted/30 rounded"><span className="text-muted-foreground">Total Billed</span><span className="font-bold">${ledger.totalBilled.toLocaleString()}</span></div>
                            <div className="flex justify-between p-2 bg-muted/30 rounded"><span className="text-muted-foreground">Total Paid (Invoices)</span><span className="font-bold text-success">${ledger.totalPaid.toLocaleString()}</span></div>
                            <div className="flex justify-between p-2 bg-muted/30 rounded"><span className="text-muted-foreground">Receipts Total</span><span className="font-bold text-success">${ledger.totalReceipts.toLocaleString()}</span></div>
                            {selected.kind === 'user' && (
                              <div className="flex justify-between p-2 bg-muted/30 rounded"><span className="text-muted-foreground">Expenses Total</span><span className="font-bold text-warning">${ledger.totalExpenses.toLocaleString()}</span></div>
                            )}
                            <Separator />
                            <div className="flex justify-between p-2 bg-destructive/5 rounded font-bold"><span>Outstanding</span><span className="text-destructive">${ledger.outstanding.toLocaleString()}</span></div>
                          </div>
                        </div>
                      </TabsContent>

                      <TabsContent value="assignments" className="mt-0 space-y-2">
                        {linkedAssignments.length === 0 ? <p className="text-sm text-muted-foreground">No linked entities</p> : linkedAssignments.map((a: any) => (
                          <div key={a.id} className="flex items-center justify-between p-2 border rounded-md text-xs">
                            <div>
                              <span className="font-medium capitalize">{a.assignment_type}</span>: <span>{a.assignment_value}</span>
                              {a.is_primary && <Badge className="ml-1 text-[9px]">Primary</Badge>}
                            </div>
                            <span className="text-[10px] text-muted-foreground">{a.expires_at ? `Expires: ${formatDate(a.expires_at)}` : 'No expiry'}</span>
                          </div>
                        ))}
                      </TabsContent>

                      <TabsContent value="assets" className="mt-0 space-y-2">
                        {linkedAssets.length === 0 ? <p className="text-sm text-muted-foreground">No linked assets</p> : linkedAssets.map((a: any) => (
                          <div key={a.id} className="flex items-center gap-2 p-2 border rounded-md text-xs">
                            <FileText className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                            <span className="font-medium truncate flex-1">{a.original_name || 'File'}</span>
                            <span className="text-[10px] text-muted-foreground shrink-0">{formatDate(a.created_at)}</span>
                          </div>
                        ))}
                      </TabsContent>

                      <TabsContent value="activity" className="mt-0 space-y-2">
                        {linkedActivity.length === 0 ? <p className="text-sm text-muted-foreground">No activity</p> : linkedActivity.map((a: any) => (
                          <div key={a.id} className="flex items-start gap-2 p-2 border-l-2 border-primary/20 text-xs">
                            <History className="w-3 h-3 text-muted-foreground mt-0.5 shrink-0" />
                            <div>
                              <span className="font-medium">{a.action}</span> on <span className="text-muted-foreground">{a.target_type}: {a.target_name}</span>
                              {a.details && <p className="text-[10px] text-muted-foreground mt-0.5">{a.details}</p>}
                              <p className="text-[10px] text-muted-foreground">{formatDate(a.created_at)}</p>
                            </div>
                          </div>
                        ))}
                      </TabsContent>

                      {selected.kind === 'user' && (
                        <TabsContent value="comms" className="mt-0 space-y-2">
                          {linkedComms.length === 0 ? <p className="text-sm text-muted-foreground">No messages</p> : linkedComms.map((c: any) => (
                            <div key={c.id} className="p-2 border rounded-md text-xs">
                              <p className="font-medium">{c.sender_name || 'Unknown'}</p>
                              <p className="text-muted-foreground mt-0.5">{c.message || c.content}</p>
                              <p className="text-[10px] text-muted-foreground mt-1">{formatDate(c.created_at)}</p>
                            </div>
                          ))}
                        </TabsContent>
                      )}
                    </div>
                  </ScrollArea>
                </Tabs>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => { if (!open) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.kind === 'user' ? 'User' : 'Entity'}?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget?.kind === 'user'
                ? `This will permanently delete "${deleteTarget?.name}" and their authentication credentials. Their linked projects, invoices, and data will remain but will show as unassigned.`
                : `This will remove "${deleteTarget?.name}" from the system. Linked projects (${linkedProjects.length}) and invoices (${linkedInvoices.length}) will remain but the entity reference will be inactive.`}
              {' '}This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <PageQuickFab id="crm-new-team-member" label="Add Team Member" icon={UsersIcon} onClick={() => navigate('/team')} disabled={!isAdmin} />
      {selected && (
        <ThumbnailPickerSheet
          open={thumbPickerOpen}
          onOpenChange={setThumbPickerOpen}
          entityId={selected.id}
          table={selected.kind === 'user' ? 'profiles' : 'settings_entities'}
          idColumn={selected.kind === 'user' ? 'user_id' : 'id'}
          currentUrl={entityThumbs[selected.id] ?? null}
          onSaved={(url) => setEntityThumbs((prev) => ({ ...prev, [selected.id]: url }))}
        />
      )}
    </div>
  );
}
