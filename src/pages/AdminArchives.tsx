import { useState, useEffect } from 'react';
import { supabase } from '@/integrations/supabase/client';
import Header from '@/components/Header';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Checkbox } from '@/components/ui/checkbox';
import { toast } from 'sonner';
import { formatDate } from '@/lib/utils';
import { RotateCcw, Trash2 } from 'lucide-react';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { logAction } from '@/lib/audit';
import { useAuth } from '@/hooks/useAuth';

interface ArchiveItem {
  id: string;
  name: string;
  detail: string;
  archived_at: string;
  type: string;
  /** For captures: their owner user_id, so admins can see context. */
  owner_user_id?: string | null;
}

/**
 * Single source of truth for archive entity type → table name mapping.
 * Must include every type produced by fetchAll() that supports restore/delete.
 */
const ARCHIVE_TABLE_MAP: Record<string, string> = {
  case: 'patients', plan: 'treatment_plans', phase: 'phases',
  case_request: 'case_requests', entity: 'settings_entities',
  invoice: 'invoices', asset: 'assets', finding: 'clinical_findings',
  procedure: 'procedure_records', plan_option: 'treatment_plan_options',
  clinical_note: 'clinical_notes', consent: 'patient_consents',
  appointment: 'appointments', quick_capture: 'quick_captures',
  receipt: 'receipts', preset: 'presets',
  expense: 'expenses', production_job: 'production_jobs',
  communication: 'communications', journey: 'journeys',
};

/** Cascading restore: when restoring a parent item, also restore all linked children */
async function restoreLinkedAssets(type: string, id: string) {
  switch (type) {
    case 'plan': {
      await supabase.from('assets').update({ is_deleted: false }).eq('related_id', id).eq('is_deleted', true);
      const { data: sections } = await supabase.from('plan_sections').select('file_url').eq('plan_id', id).not('file_url', 'is', null);
      if (sections && sections.length > 0) {
        const urls = sections.map(s => s.file_url!).filter(Boolean);
        if (urls.length > 0) {
          await supabase.from('assets').update({ is_deleted: false }).in('file_url', urls).eq('is_deleted', true);
        }
      }
      break;
    }
    case 'phase': {
      const { data: plans } = await supabase.from('treatment_plans').select('id').eq('phase_id', id).eq('is_deleted', true);
      if (plans) {
        for (const plan of plans) {
          await supabase.from('treatment_plans').update({ is_deleted: false }).eq('id', plan.id);
          await restoreLinkedAssets('plan', plan.id);
        }
      }
      await supabase.from('assets').update({ is_deleted: false }).eq('related_id', id).eq('is_deleted', true);
      break;
    }
    case 'case': {
      const { data: phases } = await supabase.from('phases').select('id').eq('patient_id', id).eq('is_deleted', true);
      if (phases) {
        for (const phase of phases) {
          await supabase.from('phases').update({ is_deleted: false }).eq('id', phase.id);
          await restoreLinkedAssets('phase', phase.id);
        }
      }
      await supabase.from('assets').update({ is_deleted: false }).eq('case_id', id).eq('is_deleted', true);
      await supabase.from('case_requests').update({ is_deleted: false }).eq('patient_id', id).eq('is_deleted', true);
      await supabase.from('invoices').update({ is_deleted: false }).eq('patient_id', id).eq('is_deleted', true);
      // Restore clinical data
      await supabase.from('clinical_findings').update({ is_deleted: false } as any).eq('patient_id', id).eq('is_deleted', true);
      await supabase.from('procedure_records').update({ is_deleted: false } as any).eq('patient_id', id).eq('is_deleted', true);
      await supabase.from('clinical_notes').update({ is_deleted: false } as any).eq('patient_id', id).eq('is_deleted', true);
      await supabase.from('patient_consents').update({ is_deleted: false } as any).eq('patient_id', id).eq('is_deleted', true);
      await supabase.from('treatment_plan_options').update({ is_deleted: false } as any).eq('patient_id', id).eq('is_deleted', true);
      break;
    }
    case 'case_request': {
      const { data: cr } = await supabase.from('case_requests').select('patient_id, attachments').eq('id', id).maybeSingle();
      if (cr?.patient_id) {
        await supabase.from('assets').update({ is_deleted: false }).eq('case_id', cr.patient_id).eq('is_deleted', true);
      }
      if (cr?.attachments && Array.isArray(cr.attachments)) {
        const urls = (cr.attachments as any[]).map((a: any) => a.url).filter(Boolean);
        if (urls.length > 0) {
          await supabase.from('assets').update({ is_deleted: false }).in('file_url', urls).eq('is_deleted', true);
        }
      }
      break;
    }
  }
}

export default function AdminArchives() {
  const { user } = useAuth();
  const [items, setItems] = useState<ArchiveItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('cases');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ArchiveItem | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const fetchAll = async () => {
    setLoading(true);
    const results: ArchiveItem[] = [];

    // Cases (patients)
    const { data: patients } = await supabase.from('patients').select('id, patient_name, archived_at, doctor_name, clinic_name').not('archived_at', 'is', null);
    (patients || []).forEach(p => results.push({ id: p.id, name: p.patient_name, detail: [p.doctor_name, p.clinic_name].filter(Boolean).join(' • '), archived_at: p.archived_at!, type: 'case' }));

    // Plans
    const { data: plans } = await supabase.from('treatment_plans').select('id, plan_name, updated_at, status').eq('is_deleted', true);
    (plans || []).forEach(p => results.push({ id: p.id, name: p.plan_name, detail: `Status: ${p.status}`, archived_at: p.updated_at, type: 'plan' }));

    // Phases
    const { data: phases } = await supabase.from('phases').select('id, phase_name, updated_at').eq('is_deleted', true);
    (phases || []).forEach(p => results.push({ id: p.id, name: p.phase_name, detail: '', archived_at: p.updated_at, type: 'phase' }));

    // Case requests
    const { data: caseReqs } = await supabase.from('case_requests').select('id, patient_name, updated_at, request_type').eq('is_deleted', true);
    (caseReqs || []).forEach(c => results.push({ id: c.id, name: c.patient_name, detail: c.request_type, archived_at: c.updated_at, type: 'case_request' }));

    // Entities
    const { data: entities } = await supabase.from('settings_entities').select('id, entity_name, entity_type, created_at').eq('is_deleted', true);
    (entities || []).forEach(e => results.push({ id: e.id, name: e.entity_name, detail: e.entity_type, archived_at: e.created_at, type: 'entity' }));

    // Invoices
    const { data: invoices } = await supabase.from('invoices').select('id, patient_name, display_id, updated_at, amount_usd').eq('is_deleted', true);
    (invoices || []).forEach(i => results.push({ id: i.id, name: i.patient_name, detail: `${i.display_id || ''} $${i.amount_usd}`, archived_at: i.updated_at, type: 'invoice' }));

    // Assets
    const { data: assets } = await supabase.from('assets').select('id, original_name, category, created_at').eq('is_deleted', true);
    (assets || []).forEach(a => results.push({ id: a.id, name: a.original_name || 'Unnamed', detail: a.category, archived_at: a.created_at, type: 'asset' }));

    // Clinical findings
    const { data: findingsData } = await supabase.from('clinical_findings').select('id, finding_description, created_at, tooth_numbers').eq('is_deleted', true);
    (findingsData || []).forEach(f => results.push({ id: f.id, name: f.finding_description || 'Finding', detail: (f.tooth_numbers || []).join(', '), archived_at: f.created_at, type: 'finding' }));

    // Procedures
    const { data: procsData } = await supabase.from('procedure_records').select('id, procedure_name, created_at, status').eq('is_deleted', true);
    (procsData || []).forEach(p => results.push({ id: p.id, name: p.procedure_name, detail: p.status || '', archived_at: p.created_at || new Date().toISOString(), type: 'procedure' }));

    // Treatment plan options
    const { data: tpoData } = await supabase.from('treatment_plan_options').select('id, option_name, created_at, status').eq('is_deleted', true);
    (tpoData || []).forEach(t => results.push({ id: t.id, name: t.option_name, detail: t.status || '', archived_at: t.created_at, type: 'plan_option' }));

    // Clinical notes
    const { data: notesData } = await supabase.from('clinical_notes').select('id, note_type, created_at, patient_id').eq('is_deleted', true);
    (notesData || []).forEach(n => results.push({ id: n.id, name: `${n.note_type || 'SOAP'} Note`, detail: '', archived_at: n.created_at || new Date().toISOString(), type: 'clinical_note' }));

    // Consents
    const { data: consentsData } = await supabase.from('patient_consents').select('id, status, created_at').eq('is_deleted', true);
    (consentsData || []).forEach(c => results.push({ id: c.id, name: `Consent (${c.status})`, detail: '', archived_at: c.created_at || new Date().toISOString(), type: 'consent' }));

    // Appointments
    const { data: apptData } = await supabase.from('appointments').select('id, type, appointment_date, provider_name').eq('is_deleted', true);
    (apptData || []).forEach(a => results.push({ id: a.id, name: `${a.type || 'Appointment'} - ${a.provider_name || ''}`, detail: a.appointment_date, archived_at: a.appointment_date, type: 'appointment' }));

    // Quick Captures (admins see all users' deleted captures)
    const { data: capData } = await supabase.from('quick_captures').select('id, body_text, labels, created_at, user_id').eq('is_deleted', true);
    (capData || []).forEach(c => {
      const labels = Array.isArray(c.labels) ? (c.labels as string[]).join(', ') : '';
      const preview = (c.body_text || 'Quick capture').slice(0, 60);
      results.push({ id: c.id, name: preview, detail: labels, archived_at: c.created_at, type: 'quick_capture', owner_user_id: c.user_id });
    });

    // Receipts
    const { data: receipts } = await supabase.from('receipts').select('id, reference_number, amount_base, payment_date, payment_method').eq('is_deleted', true);
    (receipts || []).forEach(r => results.push({ id: r.id, name: r.reference_number || 'Receipt', detail: `${r.payment_method || ''} $${r.amount_base ?? 0}`, archived_at: r.payment_date || new Date().toISOString(), type: 'receipt' }));

    // Presets (services)
    const { data: presets } = await supabase.from('presets').select('id, name, type, fee_usd, created_at').eq('is_deleted', true);
    (presets || []).forEach(p => results.push({ id: p.id, name: p.name, detail: `${p.type} • $${p.fee_usd ?? 0}`, archived_at: p.created_at || new Date().toISOString(), type: 'preset' }));

    // Team users (from user_archives snapshot)
    const { data: userArchives } = await supabase.from('user_archives').select('id, display_name, email, role, archived_at, archived_by_name').is('restored_at', null);
    (userArchives || []).forEach(u => results.push({ id: u.id, name: u.display_name || u.email || 'User', detail: `${u.role || ''} • by ${u.archived_by_name || 'admin'}`, archived_at: u.archived_at, type: 'team_user' }));

    // Expenses
    const { data: expensesData } = await supabase.from('expenses').select('id, description, amount, created_at, category').eq('is_deleted', true);
    (expensesData || []).forEach((e: any) => results.push({ id: e.id, name: e.description || 'Expense', detail: `${e.category || ''} • $${e.amount ?? 0}`, archived_at: e.created_at || new Date().toISOString(), type: 'expense' }));

    // Production jobs
    const { data: jobsData } = await supabase.from('production_jobs').select('id, display_id, status, created_at').eq('is_deleted', true);
    (jobsData || []).forEach((j: any) => results.push({ id: j.id, name: j.display_id || 'Job', detail: j.status || '', archived_at: j.created_at || new Date().toISOString(), type: 'production_job' }));

    // Communications
    const { data: commsData } = await supabase.from('communications').select('id, subject, type, created_at').eq('is_deleted', true);
    (commsData || []).forEach(c => results.push({ id: c.id, name: c.subject || 'Message', detail: c.type || '', archived_at: c.created_at || new Date().toISOString(), type: 'communication' }));

    // Journeys
    const { data: journeysData } = await supabase.from('journeys').select('id, goal, kind, status, deleted_at').eq('is_deleted', true);
    (journeysData || []).forEach((j: any) => results.push({ id: j.id, name: j.goal || j.kind || 'Journey', detail: j.status || '', archived_at: j.deleted_at || new Date().toISOString(), type: 'journey' }));

    setItems(results);
    setLoading(false);
  };

  useEffect(() => { fetchAll(); }, []);

  const restore = async (item: ArchiveItem) => {
    let error;
    const tableMap: Record<string, string> = {
      case: 'patients', plan: 'treatment_plans', phase: 'phases',
      case_request: 'case_requests', entity: 'settings_entities',
      invoice: 'invoices', asset: 'assets', finding: 'clinical_findings',
      procedure: 'procedure_records', plan_option: 'treatment_plan_options',
      clinical_note: 'clinical_notes', consent: 'patient_consents',
      appointment: 'appointments', quick_capture: 'quick_captures',
      receipt: 'receipts', preset: 'presets',
    };
    if (item.type === 'team_user') {
      const { data, error: fnErr } = await supabase.functions.invoke('manage-user', { body: { action: 'restore_user', archive_id: item.id } });
      if (fnErr || data?.error) { toast.error(fnErr?.message || data?.error || 'Failed to restore user'); return; }
      setItems(prev => prev.filter(i => i.id !== item.id));
      if (user) await logAction({ action: 'User Restored', target_type: 'user', target_id: item.id, target_name: item.name, user_id: user.id, user_name: user.email || '', details: `Restored user: ${item.name}`, severity: 'critical' });
      toast.success('User restored — they can sign in again');
      return;
    }
    const table = tableMap[item.type];
    if (!table) return;

    if (item.type === 'case') {
      ({ error } = await supabase.from('patients').update({ archived_at: null }).eq('id', item.id));
      if (!error) await restoreLinkedAssets('case', item.id);
    } else if (item.type === 'quick_capture') {
      ({ error } = await supabase.from('quick_captures').update({ is_deleted: false, status: 'pending' } as never).eq('id', item.id));
    } else {
      ({ error } = await supabase.from(table as any).update({ is_deleted: false, deleted_at: null, deleted_by: null } as any).eq('id', item.id));
      if (!error && ['plan', 'phase', 'case_request'].includes(item.type)) {
        await restoreLinkedAssets(item.type, item.id);
      }
    }

    if (!error) {
      setItems(prev => prev.filter(i => i.id !== item.id));
      if (user) {
        await logAction({ action: 'Archive Restored', target_type: item.type, target_id: item.id, target_name: item.name, user_id: user.id, user_name: user.email || '', details: `Restored ${item.type}: ${item.name}` });
      }
      toast.success('Restored (including linked content)');
    } else {
      toast.error('Failed to restore');
    }
  };

  const permanentDelete = async () => {
    if (!deleteTarget || confirmText.toUpperCase() !== 'DELETE') return;

    if (deleteTarget.type === 'team_user') {
      const { data, error: fnErr } = await supabase.functions.invoke('manage-user', { body: { action: 'purge_user', archive_id: deleteTarget.id } });
      if (fnErr || data?.error) { toast.error(fnErr?.message || data?.error || 'Failed to delete'); return; }
      setItems(prev => prev.filter(i => i.id !== deleteTarget.id));
      if (user) await logAction({ action: 'User Permanently Deleted', target_type: 'user', target_id: deleteTarget.id, target_name: deleteTarget.name, user_id: user.id, user_name: user.email || '', details: `Purged user archive: ${deleteTarget.name}`, severity: 'critical' });
      toast.success('Permanently deleted');
      setDeleteDialogOpen(false);
      return;
    }

    if (deleteTarget.type === 'asset') {
      const { data: assetRow } = await supabase.from('assets').select('file_url').eq('id', deleteTarget.id).maybeSingle();
      if (assetRow?.file_url) {
        try {
          const url = new URL(assetRow.file_url);
          const pathMatch = url.pathname.match(/\/object\/public\/case-files\/(.+)/);
          if (pathMatch) {
            await supabase.storage.from('case-files').remove([decodeURIComponent(pathMatch[1])]);
          }
        } catch { /* URL parse error */ }
      }
    }

    const tableMap: Record<string, string> = {
      case: 'patients', plan: 'treatment_plans', phase: 'phases',
      case_request: 'case_requests', entity: 'settings_entities',
      invoice: 'invoices', asset: 'assets', finding: 'clinical_findings',
      procedure: 'procedure_records', plan_option: 'treatment_plan_options',
      clinical_note: 'clinical_notes', consent: 'patient_consents',
      appointment: 'appointments', quick_capture: 'quick_captures',
      receipt: 'receipts', preset: 'presets',
    };
    const table = tableMap[deleteTarget.type];
    if (!table) return;

    const { error } = await supabase.from(table as any).delete().eq('id', deleteTarget.id);
    if (!error) {
      setItems(prev => prev.filter(i => i.id !== deleteTarget.id));
      if (user) {
        await logAction({ action: 'Permanent Delete', target_type: deleteTarget.type, target_id: deleteTarget.id, target_name: deleteTarget.name, user_id: user.id, user_name: user.email || '', details: `Permanently deleted ${deleteTarget.type}: ${deleteTarget.name}`, severity: 'critical' });
      }
      toast.success('Permanently deleted');
    } else {
      toast.error('Failed to delete');
    }
    setDeleteDialogOpen(false);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const selectAllInTab = (type: string) => {
    const tabItems = items.filter(i => i.type === type);
    const allSelected = tabItems.every(i => selectedIds.has(i.id));
    setSelectedIds(prev => {
      const next = new Set(prev);
      tabItems.forEach(i => allSelected ? next.delete(i.id) : next.add(i.id));
      return next;
    });
  };

  const handleBulkAction = async (action: 'restore' | 'delete') => {
    const selected = items.filter(i => selectedIds.has(i.id));
    let successCount = 0;
    for (const item of selected) {
      if (action === 'restore') {
        await restore(item);
        successCount++;
      } else {
        const tableMap: Record<string, string> = {
          case: 'patients', plan: 'treatment_plans', phase: 'phases',
          case_request: 'case_requests', entity: 'settings_entities',
          invoice: 'invoices', asset: 'assets', finding: 'clinical_findings',
          procedure: 'procedure_records', plan_option: 'treatment_plan_options',
          clinical_note: 'clinical_notes', consent: 'patient_consents',
          appointment: 'appointments', quick_capture: 'quick_captures',
          receipt: 'receipts', preset: 'presets',
        };
        const table = tableMap[item.type];
        if (table) {
          const { error } = await supabase.from(table as any).delete().eq('id', item.id);
          if (!error) successCount++;
        }
      }
    }
    if (action === 'delete') {
      setItems(prev => prev.filter(i => !selectedIds.has(i.id)));
    }
    setSelectedIds(new Set());
    toast.success(`${action === 'restore' ? 'Restored' : 'Deleted'} ${successCount} items`);
  };

  const typeLabel: Record<string, string> = {
    case: 'Cases', plan: 'Plans', phase: 'Phases', case_request: 'Case Requests',
    entity: 'Entities', invoice: 'Invoices', asset: 'Assets',
    finding: 'Findings', procedure: 'Procedures', plan_option: 'Plan Options',
    clinical_note: 'Clinical Notes', consent: 'Consents', appointment: 'Appointments',
    quick_capture: 'Quick Captures', receipt: 'Receipts', preset: 'Services', team_user: 'Team Users',
    expense: 'Expenses', production_job: 'Production Jobs',
    communication: 'Communications', journey: 'Journeys',
  };

  const tabs = ['team_users', 'cases', 'plans', 'phases', 'journeys', 'case_requests', 'entities', 'invoices', 'receipts', 'expenses', 'presets', 'production_jobs', 'communications', 'assets', 'findings', 'procedures', 'plan_options', 'clinical_notes', 'consents', 'appointments', 'quick_captures'];
  const tabTypeMap: Record<string, string> = {
    cases: 'case', plans: 'plan', phases: 'phase', case_requests: 'case_request',
    entities: 'entity', invoices: 'invoice', assets: 'asset',
    findings: 'finding', procedures: 'procedure', plan_options: 'plan_option',
    clinical_notes: 'clinical_note', consents: 'consent', appointments: 'appointment',
    quick_captures: 'quick_capture', receipts: 'receipt', presets: 'preset', team_users: 'team_user',
    expenses: 'expense', production_jobs: 'production_job',
    communications: 'communication', journeys: 'journey',
  };

  const renderItems = (type: string) => {
    const filtered = items.filter(i => i.type === type);
    if (filtered.length === 0) return <p className="text-muted-foreground text-center py-10">No archived {typeLabel[type]?.toLowerCase()}</p>;
    
    const tabSelectedCount = filtered.filter(i => selectedIds.has(i.id)).length;
    
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
            <Checkbox 
              checked={tabSelectedCount === filtered.length && filtered.length > 0} 
              onCheckedChange={() => selectAllInTab(type)} 
            />
            Select All ({filtered.length})
          </label>
          {tabSelectedCount > 0 && (
            <div className="flex gap-1">
              <Button variant="outline" size="sm" className="text-xs h-7" onClick={() => handleBulkAction('restore')}>
                <RotateCcw className="w-3 h-3 mr-1" /> Restore ({tabSelectedCount})
              </Button>
              <Button variant="outline" size="sm" className="text-xs h-7 text-destructive" onClick={() => setBulkDeleteOpen(true)}>
                <Trash2 className="w-3 h-3 mr-1" /> Delete ({tabSelectedCount})
              </Button>
            </div>
          )}
        </div>
        {filtered.map(item => (
          <Card key={item.id}>
            <CardContent className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Checkbox checked={selectedIds.has(item.id)} onCheckedChange={() => toggleSelect(item.id)} />
                <div>
                  <span className="font-medium text-sm">{item.name}</span>
                  <div className="text-xs text-muted-foreground">
                    {item.detail && <span>{item.detail} • </span>}
                    Archived {formatDate(item.archived_at)}
                  </div>
                </div>
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => restore(item)} title="Restore"><RotateCcw className="w-4 h-4" /></Button>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => { setDeleteTarget(item); setConfirmText(''); setDeleteDialogOpen(true); }}><Trash2 className="w-4 h-4" /></Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-background">
      <Header title="Archives" />
      <main className="container mx-auto px-4 py-6">
        <h1 className="text-xl font-bold mb-4">Archived & Deleted Items</h1>
        {loading ? <p className="text-muted-foreground text-center py-10">Loading...</p> : (
          <Tabs value={activeTab} onValueChange={v => { setActiveTab(v); setSelectedIds(new Set()); }}>
            <TabsList className="flex flex-wrap h-auto gap-1 mb-4">
              {tabs.map(tab => {
                const count = items.filter(i => i.type === tabTypeMap[tab]).length;
                if (count === 0) return null;
                return (
                  <TabsTrigger key={tab} value={tab} className="text-xs">
                    {typeLabel[tabTypeMap[tab]]} ({count})
                  </TabsTrigger>
                );
              })}
              {/* Show all tabs that have items, plus the active tab even if empty */}
              {tabs.filter(tab => items.filter(i => i.type === tabTypeMap[tab]).length === 0 && tab === activeTab).map(tab => (
                <TabsTrigger key={tab} value={tab} className="text-xs">
                  {typeLabel[tabTypeMap[tab]]} (0)
                </TabsTrigger>
              ))}
            </TabsList>
            {tabs.map(tab => (
              <TabsContent key={tab} value={tab}>
                {renderItems(tabTypeMap[tab])}
              </TabsContent>
            ))}
          </Tabs>
        )}

        <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Permanently delete "{deleteTarget?.name}"?</AlertDialogTitle>
              <AlertDialogDescription>This cannot be undone. Type DELETE to confirm.</AlertDialogDescription>
            </AlertDialogHeader>
            <Input value={confirmText} onChange={e => setConfirmText(e.target.value)} placeholder="Type DELETE" />
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={permanentDelete} disabled={confirmText.toUpperCase() !== 'DELETE'} className="bg-destructive">Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        <ConfirmDialog
          open={bulkDeleteOpen}
          onOpenChange={setBulkDeleteOpen}
          title={`Permanently delete ${selectedIds.size} selected items?`}
          description="This cannot be undone."
          confirmLabel="Delete"
          destructive
          onConfirm={async () => { await handleBulkAction('delete'); }}
        />
      </main>
    </div>
  );
}
