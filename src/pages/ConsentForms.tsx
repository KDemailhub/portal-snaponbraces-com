import PageHeader from '@/components/layout/PageHeader';
import { useState, useEffect, useMemo } from 'react';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Plus, Edit, Trash2, FileText, Search, Printer, ShieldCheck, Maximize2, FileSpreadsheet } from 'lucide-react';
import { Link } from '@/lib/router-compat';
import { supabase } from '@/integrations/supabase/client';
import { useRole } from '@/hooks/useRole';
import { usePermissions } from '@/hooks/usePermissions';
import { toast } from 'sonner';
import { ReadFailure } from '@/components/ui/read-failure';
import { readErrorMessage } from '@/lib/read-error';
import { format } from 'date-fns';
import { sanitizeHtml } from '@/lib/sanitize';
import ConsentSignDialog from '@/components/clinical/ConsentSignDialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import PlaceholderPicker from '@/components/consent/PlaceholderPicker';
import ConsentGenerateDialog from '@/components/consent/ConsentGenerateDialog';
import FormBuilder from '@/components/preset/FormBuilder';
import type { BuilderSection } from '@/lib/form-builder';
import { CONSENT_PLACEHOLDERS, applyPlaceholders, guardianSignatureBlock } from '@/lib/consent-placeholders';
import BuilderForm from '@/components/form/BuilderForm';
import { buildStandaloneHtml } from '@/lib/render-form-html';
import { Download } from 'lucide-react';

interface ConsentTemplate {
  id: string;
  name: string;
  category: string | null;
  body_html: string;
  fields?: unknown;
  is_active: boolean | null;
  created_at: string | null;
}

interface PatientOption { id: string; patient_name: string; doctor_name: string | null; patient_age: number | null }

const CATEGORIES = ['general', 'surgical', 'orthodontic', 'implant', 'pediatric', 'anesthesia'];

/** Sample values so the in-editor preview shows real-looking content. */
const SAMPLE_VALUES: Record<string, string> = CONSENT_PLACEHOLDERS.reduce((acc, p) => {
  const samples: Record<string, string> = {
    patient_name: 'Rhea Nair', patient_age: '28', patient_sex: 'Female', patient_id: 'PRJ-001',
    phone: '+91 98765 43210', email: 'patient@example.com',
    doctor_name: 'Dr. Priya Iyer',
    clinic_name: 'Snap-on Braces Clinic', clinic_phone: '+91 11 4000 0000', clinic_address: 'New Delhi',
    lab_name: 'Inkd Lab', plan_name: 'Standard Aligner', treatment_plan: 'Upper + Lower, 24 steps',
    procedure_name: 'Aligner therapy', procedures: 'Aligner therapy (teeth 13, 23)',
    tooth_numbers: '13, 23', finding_keywords: 'Crowding (teeth 13, 23)', icd10_codes: 'K07.3',
    invoice_number: 'INV-2025-0018',
    date: format(new Date(), 'dd/MM/yyyy'), today_date: format(new Date(), 'dd/MM/yyyy'),
    today_time: format(new Date(), 'HH:mm'),
    printed_by: 'Reception', printed_at: format(new Date(), 'dd/MM/yyyy HH:mm'),
  };
  acc[p.key] = samples[p.key] ?? `[${p.label}]`;
  return acc;
}, {} as Record<string, string>);

export interface ConsentFormsProps {
  /** Embedded inside a Sheet (e.g. Catalogue) — hide page chrome. */
  embed?: boolean;
  /** Focused — also hide the list + sign/print card; only show the editor. */
  focused?: boolean;
  /** When set, auto-open Edit for this template id on mount. */
  initialEditId?: string | null;
  /** Called after a successful save when embedded. */
  onSaved?: () => void;
}

export default function ConsentForms(props: ConsentFormsProps = {}) {
  const { embed = false, focused = false, initialEditId = null, onSaved } = props;
  const { isAdmin } = useRole();
  const { can } = usePermissions();
  const canManageTemplates = isAdmin || can('clinical', 'edit', 'consents') || can('settings', 'administer', 'templates');
  const canSign = can('clinical', 'approve') || can('clinical', 'edit', 'consents') || can('clinical', 'edit') || isAdmin;
  const [templates, setTemplates] = useState<ConsentTemplate[]>([]);
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('general');
  const [bodyHtml, setBodyHtml] = useState('');
  const [fields, setFields] = useState<BuilderSection[]>([]);
  const [saving, setSaving] = useState(false);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const [selectedPatientId, setSelectedPatientId] = useState('');
  const [selectedRenderTemplateId, setSelectedRenderTemplateId] = useState('');
  const [renderedHtml, setRenderedHtml] = useState('');
  const [signOpen, setSignOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);

  const consentTick = usePresetsLive('consent_templates');
  useEffect(() => { loadTemplates(); loadPatients(); }, [consentTick]);

  // Embed/focused: auto-load the chosen template (or open New) when ready.
  useEffect(() => {
    if (!focused) return;
    if (templates.length === 0 && initialEditId) return;
    if (initialEditId) {
      const hit = templates.find((t) => t.id === initialEditId);
      if (hit && editId !== hit.id) openEdit(hit);
    } else if (!editId && !dialogOpen) {
      openNew();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, initialEditId, templates.length]);

  const loadTemplates = async () => {
    const { data, error } = await supabase.from('consent_templates').select('*').order('name');
    // A refused read must not look like "no consent forms exist".
    if (error) { setReadError(readErrorMessage(error)); return; }
    setReadError(null);
    setTemplates(data || []);
  };

  const loadPatients = async () => {
    const { data, error } = await supabase.from('patients').select('id, patient_name, doctor_name, patient_age').is('archived_at', null).order('created_at', { ascending: false }).limit(250);
    if (error) { setReadError(readErrorMessage(error)); return; }
    setPatients((data || []) as PatientOption[]);
  };

  const filtered = templates.filter(t =>
    !search || t.name.toLowerCase().includes(search.toLowerCase()) || (t.category ?? '').toLowerCase().includes(search.toLowerCase())
  );
  const selectedPatient = patients.find(p => p.id === selectedPatientId) || null;
  const selectedRenderTemplate = templates.find(t => t.id === selectedRenderTemplateId) || null;

  const openEdit = (tpl: ConsentTemplate) => {
    setEditId(tpl.id); setName(tpl.name); setCategory(tpl.category ?? 'general'); setBodyHtml(tpl.body_html);
    setFields(Array.isArray((tpl as any).fields) ? (tpl as any).fields : []);
    setDialogOpen(true);
  };

  const openNew = () => {
    setEditId(null); setName(''); setCategory('general'); setBodyHtml(''); setFields([]);
    setDialogOpen(true);
  };

  const save = async () => {
    if (!name.trim() || (!bodyHtml.trim() && fields.length === 0)) {
      toast.error('Name plus body HTML or at least one structured section is required');
      return;
    }
    setSaving(true);
    const payload = { name, category, body_html: bodyHtml, fields: fields as any, is_active: true };
    // Both branches ask for the row back, so a silent refusal cannot look like a save.
    const { data: saved, error } = editId
      ? await supabase.from('consent_templates').update(payload).eq('id', editId).select('id').single()
      : await supabase.from('consent_templates').insert(payload).select('id').single();
    if (error || !saved) {
      toast.error(error?.message ? `Could not save the template — ${error.message}` : 'Could not save the template — you may not have permission to edit templates.');
    } else {
      toast.success('Template saved');
      setDialogOpen(false);
      loadTemplates();
      onSaved?.();
    }
    setSaving(false);
  };

  const saveAsNew = async () => {
    if (!name.trim() || (!bodyHtml.trim() && fields.length === 0)) {
      toast.error('Name plus body HTML or at least one structured section is required');
      return;
    }
    setSaving(true);
    const dupName = name.endsWith('(copy)') ? name : `${name} (copy)`;
    const payload = { name: dupName, category, body_html: bodyHtml, fields: fields as any, is_active: true };
    const { data, error } = await supabase.from('consent_templates').insert(payload).select('id').single();
    if (error || !data) {
      toast.error(error?.message ? `Could not save a copy — ${error.message}` : 'Could not save a copy — you may not have permission to edit templates.');
    } else {
      toast.success('Saved as new template');
      setEditId(data.id);
      setName(dupName);
      loadTemplates();
      onSaved?.();
    }
    setSaving(false);
  };

  const cancelEdit = () => {
    if (focused) { onSaved?.(); return; }
    setDialogOpen(false);
  };

  const deleteTemplate = (id: string) => { setDeleteId(id); };
  const doDeleteTemplate = async () => {
    if (!deleteId) return;
    await supabase.from('consent_templates').update({ is_active: false }).eq('id', deleteId);
    toast.success('Template deactivated');
    loadTemplates();
    setDeleteId(null);
  };

  const renderSelectedTemplate = async () => {
    const tpl = templates.find(t => t.id === selectedRenderTemplateId);
    const patient = patients.find(p => p.id === selectedPatientId);
    if (!tpl || !patient) { toast.error('Select a project and template'); return; }

    // Pull live clinical context so consent placeholders aren't stubbed.
    const [findingsRes, proceduresRes, planRes] = await Promise.all([
      supabase
        .from('clinical_findings')
        .select('tooth_numbers, finding_description, icd10_codes, severity')
        .eq('patient_id', patient.id)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false }),
      supabase
        .from('procedure_records')
        .select('tooth_numbers, procedure_name, procedure_code, status')
        .eq('patient_id', patient.id)
        .eq('is_deleted', false)
        .order('created_at', { ascending: false }),
      supabase
        .from('treatment_plans')
        .select('plan_name, notes, status')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false })
        .limit(1),
    ]);

    const findings = findingsRes.data || [];
    const procedures = proceduresRes.data || [];
    const plan = planRes.data?.[0];

    const allTeeth = Array.from(new Set([
      ...findings.flatMap((f: any) => (f.tooth_numbers || []) as string[]),
      ...procedures.flatMap((p: any) => (p.tooth_numbers || []) as string[]),
    ])).sort();

    const findingKeywords = findings
      .map((f: any) => {
        const teeth = (f.tooth_numbers || []).join(', ');
        return `${f.finding_description || '—'}${teeth ? ` (teeth ${teeth})` : ''}`;
      })
      .join('; ') || '—';

    const icd10 = Array.from(new Set(
      findings.flatMap((f: any) => Array.isArray(f.icd10_codes)
        ? (f.icd10_codes as any[]).map((c) => typeof c === 'string' ? c : c?.code).filter(Boolean)
        : [])
    )).join(', ') || '—';

    const proceduresStr = procedures
      .map((p: any) => {
        const teeth = (p.tooth_numbers || []).join(', ');
        return `${p.procedure_name || p.procedure_code || '—'}${teeth ? ` (teeth ${teeth})` : ''}`;
      })
      .join('; ') || '—';

    const treatmentPlanStr = plan
      ? `${plan.plan_name || 'Treatment plan'}${plan.notes ? ` — ${plan.notes}` : ''}`
      : '—';

    const html = tpl.body_html
      .replace(/\{\{patient_name\}\}/g, patient.patient_name || '')
      .replace(/\{\{doctor_name\}\}/g, patient.doctor_name || 'Dr.')
      .replace(/\{\{date\}\}/g, format(new Date(), 'dd/MM/yyyy'))
      .replace(/\{\{patient_age\}\}/g, String(patient.patient_age ?? ''))
      .replace(/\{\{tooth_numbers\}\}/g, allTeeth.length ? allTeeth.join(', ') : '—')
      .replace(/\{\{procedures?\}\}/g, proceduresStr)
      .replace(/\{\{treatment_plan\}\}/g, treatmentPlanStr)
      .replace(/\{\{finding_keywords\}\}/g, findingKeywords)
      .replace(/\{\{icd10_codes\}\}/g, icd10);
    // Minors: always leave printed space for a parent / guardian to sign.
    const gBlock = guardianSignatureBlock(patient.patient_age);
    const withGuardian = /\{\{\s*guardian_signature_block\s*\}\}/.test(html)
      ? html.replace(/\{\{\s*guardian_signature_block\s*\}\}/g, gBlock)
      : html + gBlock;
    setRenderedHtml(withGuardian);
  };

  const printRendered = () => {
    if (!renderedHtml) return;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<html><head><title>Snap-on Braces Consent</title><style>body{font-family:Arial,sans-serif;padding:40px;max-width:800px;margin:0 auto;color:#111}p{line-height:1.6}.brand{font-size:12px;color:#667;margin-bottom:24px}</style></head><body><div class="brand">Snap-on Braces Portal · secure.snaponbraces.com</div>${sanitizeHtml(renderedHtml)}</body></html>`);
    w.document.close();
    w.print();
  };

  // Sample-rendered preview for the editor.
  const previewHtml = useMemo(() => sanitizeHtml(applyPlaceholders(bodyHtml || '', SAMPLE_VALUES)), [bodyHtml]);

  const downloadHtml = () => {
    const doc = buildStandaloneHtml({
      title: name || 'Consent template',
      bodyHtml: applyPlaceholders(bodyHtml || '', SAMPLE_VALUES),
      sections: fields,
      brandLine: 'Snap-on Braces · secure.snaponbraces.com',
    });
    const blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(name || 'consent').replace(/[^a-z0-9_-]+/gi, '_')}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  // Focused form body (shared between Sheet-embed and Dialog).
  const editorBody = (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label className="text-xs">Name</Label>
          <Input className="h-8 text-xs" value={name} onChange={e => setName(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {CATEGORIES.map(c => <SelectItem key={c} value={c} className="capitalize">{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs">Body HTML — free text + {'{{placeholders}}'}</Label>
            <PlaceholderPicker
              compact
              onInsert={(token) => {
                const ta = document.getElementById('consent-body-textarea') as HTMLTextAreaElement | null;
                if (!ta) { setBodyHtml((v) => v + token); return; }
                const start = ta.selectionStart ?? bodyHtml.length;
                const end = ta.selectionEnd ?? bodyHtml.length;
                const next = bodyHtml.slice(0, start) + token + bodyHtml.slice(end);
                setBodyHtml(next);
                requestAnimationFrame(() => {
                  ta.focus();
                  const pos = start + token.length;
                  ta.setSelectionRange(pos, pos);
                });
              }}
            />
          </div>
          <Textarea id="consent-body-textarea" className="text-xs font-mono" rows={18} value={bodyHtml} onChange={e => setBodyHtml(e.target.value)} placeholder={'<p>I, {{patient_name}}, consent to {{procedures}} on {{today_date}}.</p>'} />
        </div>
        <div className="space-y-1">
          <Label className="text-xs">Live preview <span className="text-[10px] text-muted-foreground">(sample values)</span></Label>
          <div className="border rounded bg-white text-black min-h-[420px] max-h-[560px] overflow-y-auto p-3 space-y-3">
            <div
              className="prose prose-sm max-w-none"
              dangerouslySetInnerHTML={{ __html: previewHtml || '<p class="text-muted-foreground text-xs">Type body HTML on the left — preview updates live.</p>' }}
            />
            {fields.length > 0 && (
              <div className="pt-2 border-t border-border/40">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground mb-1">Structured fields</div>
                <BuilderForm sections={fields} mode="preview" />
              </div>
            )}
          </div>
        </div>
      </div>
      <div className="space-y-1 pt-2 border-t border-border/40">
        <div className="flex items-center justify-between">
          <Label className="text-xs font-semibold">Structured form (optional)</Label>
          <span className="text-[10px] text-muted-foreground">
            Build fillable sections (signature, checkboxes, fields) alongside the printable body.
          </span>
        </div>
        <FormBuilder
          kind="consent"
          value={fields}
          onChange={(next) => setFields(next)}
        />
      </div>
      <div className="flex flex-wrap gap-2 justify-end pt-2 border-t border-border/40">
        <Button variant="ghost" size="sm" onClick={cancelEdit}>{editId ? 'Cancel edit' : 'Cancel'}</Button>
        <Button variant="outline" size="sm" className="gap-1" onClick={downloadHtml} disabled={!bodyHtml && fields.length === 0}>
          <Download className="w-3 h-3" /> Download HTML
        </Button>
        {editId && (
          <Button variant="outline" size="sm" onClick={saveAsNew} disabled={saving}>Save as new</Button>
        )}
        <Button size="sm" onClick={save} disabled={saving}>{saving ? 'Saving…' : (editId ? 'Update' : 'Save')}</Button>
      </div>
    </div>
  );

  // Focused (Sheet-embedded) mode — render only the editor.
  if (focused) {
    return <div className="space-y-2">{editorBody}</div>;
  }

  return (
    <div className="space-y-4">
      {!embed && <PageHeader
        breadcrumbs={[{ label: 'Home', to: '/home' }, { label: 'Clinical' }, { label: 'Consent Templates' }]}
        title="Consent Form Templates"
        description="Manage printable consent forms with auto-fill placeholders"
        actions={canManageTemplates && (
          <div className="flex gap-2">
            {isAdmin && (
              <Button asChild size="sm" variant="outline" className="gap-1">
                <Link to="/admin/catalog?tab=consent"><FileSpreadsheet className="w-3 h-3" /> Bulk edit (Excel)</Link>
              </Button>
            )}
            <Button size="sm" onClick={openNew} className="gap-1"><Plus className="w-3 h-3" /> New Template</Button>
          </div>
        )}
      />}

      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9 h-9" placeholder="Search templates..." value={search} onChange={e => setSearch(e.target.value)} />
      </div>

      <p className="text-xs text-muted-foreground">
        Placeholders supported: patient/provider/clinic/treatment/system tokens. Use the “Insert placeholder” button in the template editor.
      </p>

      <Card>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold">Clinic sign & print</h2>
              <p className="text-xs text-muted-foreground">Render a template for a project, sign digitally, or print for physical signature.</p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 sm:min-w-[520px]">
              <SearchableSelect
                value={selectedPatientId}
                onValueChange={setSelectedPatientId}
                className="h-9 text-xs"
                placeholder="Select project"
                searchPlaceholder="Search projects…"
                options={patients.map(p => ({ value: p.id, label: p.patient_name }))}
              />
              <Select value={selectedRenderTemplateId} onValueChange={setSelectedRenderTemplateId}>
                <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Select template" /></SelectTrigger>
                <SelectContent>
                  {templates.filter(t => t.is_active).map(t => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Button size="sm" className="h-9" onClick={renderSelectedTemplate}>Render</Button>
              <Button
                size="sm"
                variant="default"
                className="h-9 gap-1"
                disabled={!selectedPatientId || !selectedRenderTemplateId}
                onClick={() => setGenerateOpen(true)}
              >
                <Maximize2 className="w-3.5 h-3.5" /> Generate (full)
              </Button>
            </div>
          </div>
          {renderedHtml && selectedPatient && selectedRenderTemplate && (
            <div className="space-y-3">
              <div className="prose prose-sm max-w-none border rounded p-3 bg-white text-black max-h-72 overflow-y-auto" dangerouslySetInnerHTML={{ __html: sanitizeHtml(renderedHtml) }} />
              <div className="flex flex-wrap gap-2">
                {canSign && (
                  <Button size="sm" className="gap-1" onClick={() => setSignOpen(true)}>
                    <ShieldCheck className="w-4 h-4" /> E-sign
                  </Button>
                )}
                <Button size="sm" variant="outline" className="gap-1" onClick={printRendered}>
                  <Printer className="w-4 h-4" /> Print
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {readError && (
        <ReadFailure what="consent forms" detail={readError} onRetry={() => { loadTemplates(); loadPatients(); }} />
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {filtered.map(tpl => (
          <Card key={tpl.id} className={!tpl.is_active ? 'opacity-50' : ''}>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary" /> {tpl.name}
                </CardTitle>
                {canManageTemplates && (
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => openEdit(tpl)}>
                      <Edit className="w-3 h-3" />
                    </Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6 text-destructive" onClick={() => deleteTemplate(tpl.id)}>
                      <Trash2 className="w-3 h-3" />
                    </Button>
                  </div>
                )}
              </div>
            </CardHeader>
            <CardContent>
              <Badge variant="outline" className="text-xs capitalize">{tpl.category}</Badge>
              <div className="mt-2 text-xs text-muted-foreground line-clamp-3" dangerouslySetInnerHTML={{ __html: sanitizeHtml(tpl.body_html) }} />
            </CardContent>
          </Card>
        ))}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-5xl max-h-[92vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{editId ? 'Edit' : 'New'} Consent Template</DialogTitle></DialogHeader>
          {editorBody}
        </DialogContent>
      </Dialog>
      {selectedPatient && selectedRenderTemplate && renderedHtml && (
        <ConsentSignDialog
          open={signOpen}
          onOpenChange={setSignOpen}
          patientId={selectedPatient.id}
          templateId={selectedRenderTemplate.id}
          templateName={selectedRenderTemplate.name}
          renderedHtml={renderedHtml}
          defaultSignerName={selectedPatient.patient_name}
          patientAge={selectedPatient.patient_age}
          onSigned={() => toast.success('Signed consent is ready for verification and printing')}
        />
      )}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => { if (!o) setDeleteId(null); }}
        title="Delete Consent Template?"
        description="This template will be deactivated."
        confirmLabel="Delete"
        destructive
        onConfirm={doDeleteTemplate}
      />
      <ConsentGenerateDialog
        open={generateOpen}
        onOpenChange={setGenerateOpen}
        patientId={selectedPatientId}
        template={selectedRenderTemplate ? { id: selectedRenderTemplate.id, name: selectedRenderTemplate.name, body_html: selectedRenderTemplate.body_html, fields: (selectedRenderTemplate as any).fields ?? [] } : null}
      />
    </div>
  );
}
