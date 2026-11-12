import PageHeader from '@/components/layout/PageHeader';
import WorkspaceSetupBanner from '@/components/WorkspaceSetupBanner';
import { useEffect, useState } from 'react';
import { useNavigate } from '@/lib/router-compat';
import { useAuth } from '@/hooks/useAuth';
import { useRole } from '@/hooks/useRole';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { ArrowLeft, Plus, Trash2, Edit, ChevronDown, Search, Save, X, Building2, User, Phone, Mail, MapPin, Users, KeyRound, Loader2, FolderOpen, Archive, Bell, SlidersHorizontal, Image as ImageIcon, FileDown, Wrench, Activity, HeartPulse, ShieldCheck, BarChart3, Truck } from 'lucide-react';
import { toast } from 'sonner';
import { logAction } from '@/lib/audit';
import SnaponLogo from '@/components/SnaponLogo';
import ThemeToggle from '@/components/ThemeToggle';
import FeatureFlagsCard from '@/components/FeatureFlagsCard';
import BrandingCard from '@/components/admin/BrandingCard';
import { buildAdminHandbook } from '@/lib/build-admin-handbook.functions';
import { seedDemoUsers as seedDemoUsersFn } from '@/lib/seed-demo-users.functions';
import OrgProfileCard from '@/components/admin/OrgProfileCard';
import CurrencySettingsCard from '@/components/admin/CurrencySettingsCard';
import AssetAccessPoliciesCard from '@/components/admin/AssetAccessPoliciesCard';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import EntityAvatar from '@/components/EntityAvatar';
import ThumbnailPickerSheet from '@/components/ThumbnailPickerSheet';
import DeleteImpactDialog, { type DeleteTarget } from '@/components/organisations/DeleteImpactDialog';
import { useNameCollision } from '@/lib/name-collision';
import NameCollisionNotice from '@/components/workspace/NameCollisionNotice';

interface Entity {
  id: string;
  entity_name: string;
  entity_type: string;
  thumbnail_url?: string | null;
  contact_person?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  gst_number?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  notes?: string | null;
}

const emptyForm = (): Omit<Entity, 'id' | 'entity_type'> => ({
  entity_name: '', contact_person: '', email: '', phone: '', address: '', gst_number: '', city: '', state: '', country: '', notes: ''
});

export default function Settings() {
  const { user } = useAuth();
  const { isAdmin, loading: roleLoading } = useRole();
  const navigate = useNavigate();
  const [entities, setEntities] = useState<Entity[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('doctor');
  const [searchQuery, setSearchQuery] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [downloadingHandbook, setDownloadingHandbook] = useState(false);
  const [seedResults, setSeedResults] = useState<{ password: string; results: { email: string; status: string; error?: string }[] } | null>(null);
  const [seedConfirmOpen, setSeedConfirmOpen] = useState(false);
  const [thumbTarget, setThumbTarget] = useState<Entity | null>(null);
  // Deleting a record always shows its consequences first (rate card and
  // settlement terms named explicitly) — see DeleteImpactDialog.
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  const downloadHandbook = async () => {
    setDownloadingHandbook(true);
    try {
      const { base64, filename } = await buildAdminHandbook();
      const byteChars = atob(base64);
      const byteNumbers = new Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) byteNumbers[i] = byteChars.charCodeAt(i);
      const blob = new Blob([new Uint8Array(byteNumbers)], { type: 'application/pdf' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a); a.click(); a.remove();
      toast.success('Handbook downloaded');
    } catch (e: any) {
      toast.error(e?.message || 'Failed to build handbook');
    } finally {
      setDownloadingHandbook(false);
    }
  };

  const seedDemoUsers = () => { setSeedConfirmOpen(true); };
  const doSeedDemoUsers = async () => {
    setSeeding(true);
    try {
      const data = await seedDemoUsersFn();
      setSeedResults(data);
      const created = data?.results?.filter((r: any) => r.status === 'created').length || 0;
      const updated = data?.results?.filter((r: any) => r.status === 'updated').length || 0;
      const errors = data?.results?.filter((r: any) => r.status === 'error').length || 0;
      toast.success(`Demo users ready — ${created} created, ${updated} refreshed${errors ? `, ${errors} errors` : ''}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to seed demo users');
    } finally {
      setSeeding(false);
    }
  };

  // Add/Edit form
  const [formData, setFormData] = useState(emptyForm());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Turn 4 — a new record may also own a Circle. Ticked by default, never forced.
  const [autoCircle, setAutoCircle] = useState(true);
  // Warns when an organisation or another record already carries this name.
  const { matches: nameMatches } = useNameCollision(formData.entity_name, editingId ? [editingId] : []);

  useEffect(() => {
    if (!roleLoading && !isAdmin) navigate('/');
  }, [isAdmin, roleLoading]);

  useEffect(() => { fetchEntities(); }, []);

  const fetchEntities = async () => {
    const { data, error } = await supabase.from('settings_entities').select('*').eq('is_deleted', false).order('entity_name');
    if (error) { toast.error('Failed to load entities'); console.error(error); }
    setEntities(data || []);
    setLoading(false);
  };

  const resetForm = () => {
    setFormData(emptyForm());
    setEditingId(null);
    setShowForm(false);
    setAutoCircle(true);
  };

  const saveEntity = async () => {
    if (!formData.entity_name.trim() || !user) return;
    const payload = {
      entity_name: formData.entity_name.trim(),
      entity_type: activeTab,
      contact_person: formData.contact_person || null,
      email: formData.email || null,
      phone: formData.phone || null,
      address: formData.address || null,
      gst_number: formData.gst_number || null,
      city: formData.city || null,
      state: formData.state || null,
      country: formData.country || null,
      notes: formData.notes || null,
    };

    if (editingId) {
      const { error } = await supabase.from('settings_entities').update(payload).eq('id', editingId);
      if (error) { toast.error('Failed to update'); return; }
      if (user) await logAction({ action: 'Entity Updated', target_type: 'settings_entity', target_id: editingId, target_name: payload.entity_name, user_id: user.id, user_name: user.email || '', details: `Updated ${activeTab}: ${payload.entity_name}` });
      toast.success('Updated');
    } else {
      const { data: created, error } = await supabase.from('settings_entities').insert(payload).select('id').single();
      if (error) { toast.error('Failed to add'); return; }
      if (created?.id) {
        if (autoCircle) {
          const { data: circleId, error: cErr } = await supabase.rpc('ensure_entity_circle', { p_entity_id: created.id });
          if (cErr) toast.error(`Record saved, but its Circle was not created: ${cErr.message}`);
          else if (!circleId) toast.info('Record saved. No Circle was created — this record has no organisation yet.');
          else toast.success('Circle created for this record.');
        } else {
          // Record the refusal in the database so it is never quietly undone later.
          await supabase.rpc('retire_entity_circle', { p_entity_id: created.id, p_reason: 'Declined at creation' });
        }
      }
      if (user) await logAction({ action: 'Entity Created', target_type: 'settings_entity', target_id: '', target_name: payload.entity_name, user_id: user.id, user_name: user.email || '', details: `Added ${activeTab}: ${payload.entity_name}` });
      toast.success('Added');
    }
    resetForm();
    fetchEntities();
  };

  const startEdit = (entity: Entity) => {
    setFormData({
      entity_name: entity.entity_name,
      contact_person: entity.contact_person || '',
      email: entity.email || '',
      phone: entity.phone || '',
      address: entity.address || '',
      gst_number: entity.gst_number || '',
      city: entity.city || '',
      state: entity.state || '',
      country: entity.country || '',
      notes: entity.notes || '',
    });
    setEditingId(entity.id);
    setShowForm(true);
  };

  const deleteEntity = async (id: string) => {
    const entity = entities.find(e => e.id === id);
    const { error } = await supabase.from('settings_entities').update({ is_deleted: true }).eq('id', id);
    if (error) { toast.error('Failed to delete'); return; }
    if (user) await logAction({ action: 'Entity Deleted', target_type: 'settings_entity', target_id: id, target_name: entity?.entity_name || '', user_id: user.id, user_name: user.email || '', details: `Deleted ${entity?.entity_type}: ${entity?.entity_name}`, severity: 'critical' });
    setEntities(prev => prev.filter(e => e.id !== id));
    toast.success('Deleted');
  };

  const filtered = entities.filter(e =>
    e.entity_type === activeTab &&
    (searchQuery === '' || e.entity_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
     (e.contact_person || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
     (e.email || '').toLowerCase().includes(searchQuery.toLowerCase()))
  );

  const renderForm = () => (
    <Card className="p-4 space-y-4 border-primary/20">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">{editingId ? 'Edit Contact' : `Add New ${activeTab}`}</h3>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={resetForm}><X className="w-3.5 h-3.5" /></Button>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label className="text-xs">Name *</Label>
          <Input placeholder={`${activeTab} name`} value={formData.entity_name} onChange={e => setFormData(p => ({ ...p, entity_name: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Contact Person</Label>
          <Input placeholder="Contact person" value={formData.contact_person || ''} onChange={e => setFormData(p => ({ ...p, contact_person: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Email</Label>
          <Input type="email" placeholder="email@example.com" value={formData.email || ''} onChange={e => setFormData(p => ({ ...p, email: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Phone</Label>
          <Input placeholder="+1 234 567 890" value={formData.phone || ''} onChange={e => setFormData(p => ({ ...p, phone: e.target.value }))} />
        </div>
        <div className="md:col-span-2 space-y-1.5">
          <Label className="text-xs">Address</Label>
          <Textarea placeholder="Street address..." rows={2} value={formData.address || ''} onChange={e => setFormData(p => ({ ...p, address: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">City</Label>
          <Input placeholder="City" value={formData.city || ''} onChange={e => setFormData(p => ({ ...p, city: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">State</Label>
          <Input placeholder="State/Province" value={formData.state || ''} onChange={e => setFormData(p => ({ ...p, state: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">Country</Label>
          <Input placeholder="Country" value={formData.country || ''} onChange={e => setFormData(p => ({ ...p, country: e.target.value }))} />
        </div>
        <div className="space-y-1.5">
          <Label className="text-xs">GST / Tax Number</Label>
          <Input placeholder="GST/Tax ID" value={formData.gst_number || ''} onChange={e => setFormData(p => ({ ...p, gst_number: e.target.value }))} />
        </div>
        <div className="md:col-span-2 space-y-1.5">
          <Label className="text-xs">Notes</Label>
          <Textarea placeholder="Additional notes..." rows={2} value={formData.notes || ''} onChange={e => setFormData(p => ({ ...p, notes: e.target.value }))} />
        </div>
      </div>
      <NameCollisionNotice matches={nameMatches} />
      {!editingId && (
        <div className="flex items-start gap-2 rounded border p-3">
          <Checkbox id="auto-circle" checked={autoCircle} onCheckedChange={(v) => setAutoCircle(v === true)} className="mt-0.5" />
          <div className="space-y-0.5">
            <Label htmlFor="auto-circle" className="text-xs">Also create a Circle for this record</Label>
            <p className="text-[11px] text-muted-foreground">
              Anyone linked to this record joins its Circle automatically, which is how they receive shared tools and
              knowledge documents. It grants no access to projects or clinical records. You can delete the Circle later
              and it will not come back.
            </p>
          </div>
        </div>
      )}
      <div className="flex gap-2">
        <Button onClick={saveEntity} disabled={!formData.entity_name.trim()} className="gap-1.5">
          <Save className="w-3.5 h-3.5" /> {editingId ? 'Update' : 'Add'}
        </Button>
        <Button variant="ghost" onClick={resetForm}>Cancel</Button>
      </div>
    </Card>
  );

  const renderEntityCard = (entity: Entity) => {
    const isExpanded = expandedId === entity.id;
    const hasDetails = entity.contact_person || entity.email || entity.phone || entity.address || entity.city || entity.gst_number;

    return (
      <Collapsible key={entity.id} open={isExpanded} onOpenChange={() => setExpandedId(isExpanded ? null : entity.id)}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-border last:border-0">
          <CollapsibleTrigger className="flex items-center gap-2 flex-1 min-w-0 text-left">
            <ChevronDown className={`w-3.5 h-3.5 shrink-0 text-muted-foreground transition-transform ${isExpanded ? 'rotate-0' : '-rotate-90'}`} />
            <EntityAvatar name={entity.entity_name} url={entity.thumbnail_url} />
            <div className="min-w-0">
              <span className="text-sm font-medium block truncate">{entity.entity_name}</span>
              {entity.contact_person && <span className="text-[11px] text-muted-foreground">{entity.contact_person}</span>}
            </div>
          </CollapsibleTrigger>
          <div className="flex items-center gap-1 shrink-0">
            {entity.email && (
              <Button asChild variant="ghost" size="icon" className="h-7 w-7" title={`Email ${entity.email}`}>
                <a href={`mailto:${entity.email}`} onClick={(e) => e.stopPropagation()}><Mail className="w-3.5 h-3.5" /></a>
              </Button>
            )}
            {entity.phone && (
              <Button asChild variant="ghost" size="icon" className="h-7 w-7" title={`Call ${entity.phone}`}>
                <a href={`tel:${entity.phone}`} onClick={(e) => e.stopPropagation()}><Phone className="w-3.5 h-3.5" /></a>
              </Button>
            )}
            {(entity.city || entity.address) && (
              <Button asChild variant="ghost" size="icon" className="h-7 w-7" title="Open in maps">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([entity.address, entity.city, entity.state, entity.country].filter(Boolean).join(', '))}`}
                  target="_blank"
                  rel="noreferrer"
                  onClick={(e) => e.stopPropagation()}
                >
                  <MapPin className="w-3.5 h-3.5" />
                </a>
              </Button>
            )}

            <Button variant="ghost" size="icon" className="h-7 w-7" title="Set image" onClick={(e) => { e.stopPropagation(); setThumbTarget(entity); }}>
              <ImageIcon className="w-3.5 h-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); startEdit(entity); }}>
              <Edit className="w-3.5 h-3.5" />
            </Button>
            <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive" title="Delete record" onClick={(e) => { e.stopPropagation(); setDeleteTarget({ kind: 'entity', id: entity.id, label: entity.entity_name }); }}>
              <Trash2 className="w-3.5 h-3.5" />
            </Button>
          </div>
        </div>
        <CollapsibleContent>
          {hasDetails ? (
            <div className="px-4 py-3 bg-muted/30 text-xs space-y-2 border-b border-border">
              <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
                {entity.email && <div><span className="text-muted-foreground">Email:</span> <span className="font-medium">{entity.email}</span></div>}
                {entity.phone && <div><span className="text-muted-foreground">Phone:</span> <span className="font-medium">{entity.phone}</span></div>}
                {entity.gst_number && <div><span className="text-muted-foreground">GST:</span> <span className="font-medium">{entity.gst_number}</span></div>}
                {entity.country && <div><span className="text-muted-foreground">Country:</span> <span className="font-medium">{entity.country}</span></div>}
              </div>
              {entity.address && <div><span className="text-muted-foreground">Address:</span> <span className="font-medium">{entity.address}{entity.city ? `, ${entity.city}` : ''}{entity.state ? `, ${entity.state}` : ''}</span></div>}
              {entity.notes && <div><span className="text-muted-foreground">Notes:</span> <span className="font-medium">{entity.notes}</span></div>}
            </div>
          ) : (
            <div className="px-4 py-3 bg-muted/30 text-xs text-muted-foreground border-b border-border">No additional details. Click edit to add contact info.</div>
          )}
        </CollapsibleContent>
      </Collapsible>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border/50 bg-card shadow-xs sticky top-0 z-10">
        <div className="container mx-auto flex items-center justify-between h-14 px-4">
          <div className="flex items-center gap-3">
            <Button variant="ghost" size="icon" onClick={() => navigate('/')}>
              <ArrowLeft className="w-4 h-4" />
            </Button>
            <SnaponLogo size={24} showText={false} />
            <span className="font-semibold text-sm">CRM Contacts</span>
          </div>
          <ThemeToggle />
        </div>
      </header>

      <main className="container mx-auto px-4 py-8 max-w-3xl space-y-6">
        <WorkspaceSetupBanner tab="records" label="Records" />
        <PageHeader
          breadcrumbs={[{ label: 'Home', to: '/home' }, { label: 'Admin' }, { label: 'Contacts & Master Data' }]}
          title="Contacts & Master Data"
          description="Manage doctors, clinics, labs and companies with full contact details"
        />

        <Tabs value={activeTab} onValueChange={(v) => { setActiveTab(v); resetForm(); setSearchQuery(''); }}>
          <TabsList className="overflow-x-auto max-w-full">
            <TabsTrigger value="doctor" className="gap-1" title="Doctors"><User className="w-3 h-3" /> <span className="hidden min-[420px]:inline">Doctors</span></TabsTrigger>
            <TabsTrigger value="clinic" className="gap-1" title="Clinics"><Building2 className="w-3 h-3" /> <span className="hidden min-[420px]:inline">Clinics</span></TabsTrigger>
            <TabsTrigger value="lab" className="gap-1" title="Labs"><Building2 className="w-3 h-3" /> <span className="hidden min-[420px]:inline">Labs</span></TabsTrigger>
            <TabsTrigger value="company" className="gap-1" title="Companies"><Building2 className="w-3 h-3" /> <span className="hidden min-[420px]:inline">Companies</span></TabsTrigger>
            <TabsTrigger value="vendor" className="gap-1" title="Vendors"><Truck className="w-3 h-3" /> <span className="hidden min-[420px]:inline">Vendors</span></TabsTrigger>
          </TabsList>

          {['doctor', 'clinic', 'lab', 'company', 'vendor'].map(type => (
            <TabsContent key={type} value={type} className="space-y-4">
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input placeholder={`Search ${type}s...`} value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="pl-9" />
                </div>
                <Button onClick={() => { resetForm(); setShowForm(true); }} className="gap-1.5 shrink-0">
                  <Plus className="w-4 h-4" /> Add
                </Button>
              </div>

              {showForm && renderForm()}

              <Card>
                <CardContent className="p-0">
                  {loading ? (
                    <div className="p-4 text-sm text-muted-foreground">Loading...</div>
                  ) : filtered.length === 0 ? (
                    <div className="p-8 text-center text-sm text-muted-foreground">
                      {searchQuery ? `No ${type}s matching "${searchQuery}"` : `No ${type}s added yet`}
                    </div>
                  ) : (
                    <div>{filtered.map(e => renderEntityCard(e))}</div>
                  )}
                </CardContent>
              </Card>
            </TabsContent>
          ))}
        </Tabs>

        {isAdmin && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4" /> Admin shortcuts
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/admin/exports')}>
                  <FolderOpen className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Export Data</div>
                    <div className="text-[10px] text-muted-foreground">Download all saved data</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/archives')}>
                  <Archive className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Archives</div>
                    <div className="text-[10px] text-muted-foreground">Soft-deleted items</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/preset-forms')}>
                  <SlidersHorizontal className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Forms & lists</div>
                    <div className="text-[10px] text-muted-foreground">Forms & templates</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/notification-settings')}>
                  <Bell className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Notif. Templates</div>
                    <div className="text-[10px] text-muted-foreground">Email & in-app</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/admin/visual-guides')}>
                  <ImageIcon className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Visual Guides</div>
                    <div className="text-[10px] text-muted-foreground">Image-based help</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/team')}>
                  <Users className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Team</div>
                    <div className="text-[10px] text-muted-foreground">Users & roles</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/admin/tools')}>
                  <Wrench className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Tools Library</div>
                    <div className="text-[10px] text-muted-foreground">Docs, images & sandboxed apps</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/admin/automation')}>
                  <Activity className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Automation</div>
                    <div className="text-[10px] text-muted-foreground">Event bus, rules & dead-letter</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={downloadHandbook} disabled={downloadingHandbook}>
                  {downloadingHandbook ? <Loader2 className="w-4 h-4 animate-spin text-primary" /> : <FileDown className="w-4 h-4 text-primary" />}
                  <div className="text-left">
                    <div className="text-xs font-medium">Admin Handbook</div>
                    <div className="text-[10px] text-muted-foreground">Current PDF copy</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/admin/health')}>
                  <HeartPulse className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">System Health</div>
                    <div className="text-[10px] text-muted-foreground">Is everything running?</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/admin/permissions-matrix')}>
                  <ShieldCheck className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Permissions Matrix</div>
                    <div className="text-[10px] text-muted-foreground">Role × action audit</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/analytics/vendors')}>
                  <BarChart3 className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Vendor Performance</div>
                    <div className="text-[10px] text-muted-foreground">SLA & quality metrics</div>
                  </div>
                </Button>
                <Button variant="outline" className="justify-start gap-2 h-auto py-3" onClick={() => navigate('/inbox/all')}>
                  <Bell className="w-4 h-4 text-primary" />
                  <div className="text-left">
                    <div className="text-xs font-medium">Inbox (All)</div>
                    <div className="text-[10px] text-muted-foreground">Cross-user inbox view</div>
                  </div>
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {isAdmin && <FeatureFlagsCard />}

        {isAdmin && <OrgProfileCard />}

        {isAdmin && <CurrencySettingsCard />}

        {isAdmin && <div id="branding" className="scroll-mt-20"><BrandingCard /></div>}

        {isAdmin && <div id="asset-access" className="scroll-mt-20"><AssetAccessPoliciesCard /></div>}

        {isAdmin && (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Users className="w-4 h-4" /> Admin tools
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-start justify-between gap-4 flex-wrap">
                <div className="space-y-1">
                  <p className="text-sm font-medium">Add demo users</p>
                  <p className="text-xs text-muted-foreground max-w-md">
                    Creates one user per role (doctor, lab, accounts, dispatch, reception, etc.) with password{' '}
                    <code className="px-1 py-0.5 bg-muted rounded text-[10px]">Demo@2024!</code>. Existing users are refreshed.
                    Use impersonation in the CRM to test each role.
                  </p>
                </div>
                <Button onClick={seedDemoUsers} disabled={seeding} className="gap-1.5">
                  {seeding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
                  {seeding ? 'Adding…' : 'Add demo users'}
                </Button>
              </div>
              {seedResults && (
                <div className="border-t pt-3 space-y-1.5 text-xs">
                  <p className="font-medium">Password: <code className="px-1 py-0.5 bg-muted rounded">{seedResults.password}</code></p>
                  <ul className="space-y-0.5">
                    {seedResults.results.map((r) => (
                      <li key={r.email} className="flex items-center gap-2">
                        <span className={`px-1.5 py-0.5 rounded text-[10px] ${r.status === 'error' ? 'bg-destructive/10 text-destructive' : 'bg-muted'}`}>{r.status}</span>
                        <span className="font-mono">{r.email}</span>
                        {r.error && <span className="text-destructive truncate">{r.error}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </main>
      <ConfirmDialog
        open={seedConfirmOpen}
        onOpenChange={setSeedConfirmOpen}
        title="Add Demo Users?"
        description="Create / refresh demo users for every role. Password will be reset to Demo@2024!"
        confirmLabel="Seed Users"
        onConfirm={doSeedDemoUsers}
      />
      {thumbTarget && (
        <ThumbnailPickerSheet
          open={!!thumbTarget}
          onOpenChange={(v) => { if (!v) setThumbTarget(null); }}
          entityId={thumbTarget.id}
          table="settings_entities"
          currentUrl={thumbTarget.thumbnail_url}
          onSaved={(url) => {
            setEntities((prev) => prev.map((e) => (e.id === thumbTarget.id ? { ...e, thumbnail_url: url } : e)));
            setThumbTarget(null);
          }}
        />
      )}
      <DeleteImpactDialog
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => { if (deleteTarget) await deleteEntity(deleteTarget.id); }}
      />
    </div>
  );
}
