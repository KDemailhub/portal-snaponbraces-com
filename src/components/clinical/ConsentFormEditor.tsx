import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { CheckCircle, Printer, FileText, Plus, Stethoscope, X, Pencil, Trash2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { format } from 'date-fns';
import { usePresetsLive } from '@/hooks/usePresetsLive';
import ConsentSignDialog from '@/components/clinical/ConsentSignDialog';
import ConsentGenerateDialog from '@/components/consent/ConsentGenerateDialog';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

interface ConsentFormEditorProps {
  patientId: string;
  patientName: string;
  doctorName: string;
  patientAge: string;
}

export default function ConsentFormEditor({ patientId, patientName, doctorName, patientAge }: ConsentFormEditorProps) {
  const [templates, setTemplates] = useState<any[]>([]);
  const [consents, setConsents] = useState<any[]>([]);
  const [planOptions, setPlanOptions] = useState<any[]>([]);
  const [findings, setFindings] = useState<any[]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [selectedPlanOption, setSelectedPlanOption] = useState('');
  const [selectedFindingIds, setSelectedFindingIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  // Fullscreen dialog state
  const [dialogTemplate, setDialogTemplate] = useState<any>(null);
  const [dialogConsentId, setDialogConsentId] = useState<string | null>(null);
  const [dialogTreatmentOptionId, setDialogTreatmentOptionId] = useState<string | null>(null);
  const [dialogFindingIds, setDialogFindingIds] = useState<string[]>([]);
  const [dialogAutoPrint, setDialogAutoPrint] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [signingConsent, setSigningConsent] = useState<any>(null);
  const consentTick = usePresetsLive('consent_templates');

  useEffect(() => {
    loadData();
  }, [patientId, consentTick]);

  const loadData = async () => {
    setLoading(true);
    try {
      const [templatesRes, consentsRes, plansRes, findingsRes] = await Promise.all([
        supabase.from('consent_templates').select('*').eq('is_active', true).order('name'),
        supabase.from('patient_consents').select('*').eq('patient_id', patientId).order('created_at', { ascending: false }),
        supabase.from('treatment_plan_options').select('*').eq('patient_id', patientId).eq('status', 'finalized'),
        supabase.from('clinical_findings').select('id, finding_description, icd10_codes, tooth_numbers, severity, status')
          .eq('patient_id', patientId).eq('is_deleted', false).order('created_at', { ascending: false }),
      ]);

      setTemplates(templatesRes.data || []);
      setPlanOptions(plansRes.data || []);
      setFindings(findingsRes.data || []);

      // Enrich consents with template names + author names
      const consentData = consentsRes.data || [];
      if (consentData.length > 0) {
        const templateIds = [...new Set(consentData.map(c => c.template_id).filter(Boolean))];
        const userIds = [...new Set(consentData.flatMap((c: any) => [c.author_id, c.printed_by]).filter(Boolean))];
        const [{ data: templateNames }, { data: profs }] = await Promise.all([
          supabase.from('consent_templates').select('id, name, category').in('id', templateIds),
          userIds.length
            ? (supabase as any).from('profiles').select('user_id, display_name, email').in('user_id', userIds)
            : Promise.resolve({ data: [] as any[] }),
        ]);
        const tMap: Record<string, { name: string; category: string | null }> = {};
        (templateNames || []).forEach(t => { tMap[t.id] = { name: t.name, category: t.category }; });
        const uMap: Record<string, string> = {};
        (profs || []).forEach((p: any) => { uMap[p.user_id] = p.display_name || p.email || ''; });
        setConsents(consentData.map((c: any) => ({
          ...c,
          template_name: tMap[c.template_id]?.name || 'Consent Form',
          template_category: tMap[c.template_id]?.category || '',
          author_label: uMap[c.author_id] || '',
          printer_label: uMap[c.printed_by] || '',
        })));
      } else {
        setConsents([]);
      }
    } catch (err) {
      console.error('Failed to load consent data:', err);
      toast.error('Failed to load consent data');
    }
    setLoading(false);
  };

  const generateConsent = () => {
    if (!selectedTemplate) return;
    const template = templates.find(t => t.id === selectedTemplate);
    if (!template) return;
    const linkedOptionId = selectedPlanOption && selectedPlanOption !== 'none' ? selectedPlanOption : null;
    setDialogTemplate(template);
    setDialogConsentId(null);
    setDialogTreatmentOptionId(linkedOptionId);
    setDialogFindingIds(selectedFindingIds);
    setDialogAutoPrint(false);
    setDialogOpen(true);
  };

  const openExisting = (consent: any, autoPrint = false) => {
    const template = templates.find(t => t.id === consent.template_id)
      || { id: consent.template_id, name: consent.template_name || 'Consent', body_html: consent.editable_html || consent.generated_html || '', fields: [] };
    setDialogTemplate(template);
    setDialogConsentId(consent.id);
    setDialogTreatmentOptionId(consent.treatment_option_id || null);
    setDialogFindingIds(Array.isArray(consent.finding_ids) ? consent.finding_ids : []);
    setDialogAutoPrint(autoPrint);
    setDialogOpen(true);
  };

  const onPersisted = () => {
    setSelectedTemplate('');
    setSelectedPlanOption('');
    setSelectedFindingIds([]);
    loadData();
  };

  const deleteConsent = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from('patient_consents').delete().eq('id', deleteId);
    if (error) { toast.error(error.message || 'Could not delete'); return; }
    setConsents(prev => prev.filter(c => c.id !== deleteId));
    setDeleteId(null);
    toast.success('Draft removed');
  };

  if (loading) return <div className="text-sm text-muted-foreground animate-pulse p-4">Loading consents...</div>;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Consent Forms</h2>
      </div>

      <Card>
        <CardContent className="pt-4 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <SearchableSelect
              value={selectedTemplate}
              onValueChange={setSelectedTemplate}
              className="text-xs"
              placeholder="Select template..."
              searchPlaceholder="Search templates…"
              emptyText="No active templates. Add one in Settings → Consent Forms."
              options={templates.map(t => ({ value: t.id, label: t.name, hint: t.category }))}
            />
            {planOptions.length > 0 && (
              <Select value={selectedPlanOption} onValueChange={setSelectedPlanOption}>
                <SelectTrigger className="text-xs"><SelectValue placeholder="Link treatment plan (optional)..." /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No linked plan</SelectItem>
                  {planOptions.map(p => <SelectItem key={p.id} value={p.id}>{p.option_name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <Button size="sm" onClick={generateConsent} disabled={!selectedTemplate} className="gap-1">
              <Plus className="w-3 h-3" /> Generate
            </Button>
          </div>

          {/* Optional: pick specific findings to inject into {{finding_keywords}} & {{icd10_codes}} */}
          {findings.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                  <Stethoscope className="w-3 h-3" /> Link findings (optional — defaults to active findings)
                </p>
                {selectedFindingIds.length > 0 && (
                  <Button size="sm" variant="ghost" className="h-5 text-[9px] px-1" onClick={() => setSelectedFindingIds([])}>
                    Clear ({selectedFindingIds.length})
                  </Button>
                )}
              </div>
              <Popover>
                <PopoverTrigger asChild>
                  <Button variant="outline" size="sm" className="h-7 text-[10px] w-full justify-start">
                    {selectedFindingIds.length === 0
                      ? 'Pick findings to reference…'
                      : `${selectedFindingIds.length} finding${selectedFindingIds.length > 1 ? 's' : ''} selected`}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[420px] p-2 max-h-72 overflow-y-auto" align="start">
                  {findings.map(f => {
                    const checked = selectedFindingIds.includes(f.id);
                    const codes = (Array.isArray(f.icd10_codes) ? f.icd10_codes : [])
                      .map((c: any) => typeof c === 'string' ? c : c?.code).filter(Boolean).join(', ');
                    return (
                      <label key={f.id} className="flex items-start gap-2 p-1.5 hover:bg-muted/50 rounded cursor-pointer text-[11px]">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedFindingIds(prev => e.target.checked
                              ? [...prev, f.id]
                              : prev.filter(id => id !== f.id));
                          }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="font-medium truncate">{f.finding_description || '(no description)'}</p>
                          <div className="flex gap-1 flex-wrap mt-0.5">
                            {(f.tooth_numbers || []).slice(0, 6).map((t: string) => (
                              <Badge key={t} variant="outline" className="text-[8px] h-4">🦷 {t}</Badge>
                            ))}
                            {codes && <Badge variant="secondary" className="text-[8px] h-4">{codes}</Badge>}
                            <Badge variant="outline" className="text-[8px] h-4">{f.severity || 'moderate'}</Badge>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </PopoverContent>
              </Popover>
              {selectedFindingIds.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {findings.filter(f => selectedFindingIds.includes(f.id)).map(f => (
                    <Badge key={f.id} variant="secondary" className="text-[9px] gap-1">
                      {(f.finding_description || '').slice(0, 30) || 'Finding'}
                      <button onClick={() => setSelectedFindingIds(prev => prev.filter(id => id !== f.id))} className="ml-0.5 opacity-70 hover:opacity-100">
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {consents.length === 0 ? (
        <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">No consent forms generated yet.</CardContent></Card>
      ) : (
        <div className="space-y-3">
          {consents.map(c => (
            <Card key={c.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-sm flex items-center gap-2">
                      <FileText className="w-4 h-4 text-primary" />
                      {c.template_name || 'Consent Form'}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs text-muted-foreground">{format(new Date(c.created_at), 'dd/MM/yyyy HH:mm')}{c.author_label ? ` · ${c.author_label}` : ''}</span>
                      <Badge variant={c.status === 'signed' ? 'default' : 'secondary'} className="text-[10px]">{c.status}</Badge>
                      {c.treatment_option_id && <Badge variant="outline" className="text-[9px]">📋 Linked Plan</Badge>}
                      {c.printed_at && <Badge variant="outline" className="text-[9px]">🖨 {format(new Date(c.printed_at), 'dd/MM/yyyy HH:mm')}{c.printer_label ? ` · ${c.printer_label}` : ''}</Badge>}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    {c.status === 'draft' && (
                      <>
                        <Button size="sm" variant="outline" className="text-xs h-7 gap-1" onClick={() => openExisting(c)}>
                          <Pencil className="w-3 h-3" /> Edit
                        </Button>
                        <Button size="sm" variant="outline" className="text-xs h-7 gap-1" onClick={() => setSigningConsent(c)}>
                          <CheckCircle className="w-3 h-3" /> Sign
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="ghost" className="text-xs h-7 gap-1" onClick={() => openExisting(c, true)}>
                      <Printer className="w-3 h-3" /> Print
                    </Button>
                    {c.status === 'draft' && !c.printed_at && !c.signed_at && (
                      <Button size="sm" variant="ghost" className="text-xs h-7 gap-1 text-destructive" onClick={() => setDeleteId(c.id)}>
                        <Trash2 className="w-3 h-3" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <ConsentGenerateDialog
        open={dialogOpen}
        onOpenChange={(o) => { setDialogOpen(o); if (!o) setDialogAutoPrint(false); }}
        patientId={patientId}
        template={dialogTemplate ? { id: dialogTemplate.id, name: dialogTemplate.name, body_html: dialogTemplate.body_html, fields: dialogTemplate.fields ?? [] } : null}
        treatmentOptionId={dialogTreatmentOptionId}
        consentId={dialogConsentId}
        findingIds={dialogFindingIds}
        autoPrint={dialogAutoPrint}
        onPersisted={onPersisted}
      />
      {signingConsent && <ConsentSignDialog
        open={true} onOpenChange={open => { if (!open) setSigningConsent(null); }}
        patientId={patientId} consentId={signingConsent.id} templateId={signingConsent.template_id}
        templateName={signingConsent.template_name} renderedHtml={signingConsent.editable_html || signingConsent.generated_html || ''}
        defaultSignerName={patientName} patientAge={patientAge.trim() && Number.isFinite(Number(patientAge)) ? Number(patientAge) : null}
        onSigned={() => { void loadData(); }}
      />}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => { if (!o) setDeleteId(null); }}
        title="Delete this consent draft?"
        description="It has not been printed or signed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={deleteConsent}
      />
    </div>
  );
}
