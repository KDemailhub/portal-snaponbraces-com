/**
 * ConsentGenerateDialog — fullscreen generate / edit / print surface.
 * Resolves placeholders against live patient context, lets the user
 * tweak the rendered HTML before printing, and saves a `consent_drafts`
 * row + a `patient_notes` ledger entry whenever Print is invoked.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Printer, Save, Loader2, Eye, Code2 } from 'lucide-react';
import { sanitizeHtml } from '@/lib/sanitize';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { resolveConsentContext, applyPlaceholders } from '@/lib/consent-placeholders';
import { toast } from 'sonner';
import { format } from 'date-fns';
import BuilderForm from '@/components/form/BuilderForm';
import { renderFormToHtml, RENDER_FORM_CSS } from '@/lib/render-form-html';
import { normalizeFields } from '@/lib/form-builder';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  template: { id: string; name: string; body_html: string; fields?: unknown } | null;
  treatmentOptionId?: string | null;
  onPrinted?: (draftId: string) => void;
}

export default function ConsentGenerateDialog({ open, onOpenChange, patientId, template, treatmentOptionId, onPrinted }: Props) {
  const { user } = useAuth();
  const [html, setHtml] = useState('');
  const [mode, setMode] = useState<'preview' | 'edit'>('preview');
  const [resolving, setResolving] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [printedAt, setPrintedAt] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldsResponse, setFieldsResponse] = useState<Record<string, unknown>>({});
  const taRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open || !template) return;
    let alive = true;
    setResolving(true);
    setDraftId(null); setSavedAt(null); setPrintedAt(null);
    setFieldsResponse({});
    (async () => {
      const printedByName = user?.email || '';
      const ctx = await resolveConsentContext({ patientId, treatmentOptionId, printedByName });
      if (!alive) return;
      setValues(ctx.values);
      setHtml(applyPlaceholders(template.body_html, ctx.values));
      setMode('preview');
      setResolving(false);
    })();
    return () => { alive = false; };
  }, [open, template, patientId, treatmentOptionId, user?.email]);

  const safeHtml = useMemo(() => sanitizeHtml(html), [html]);
  const templateSections = useMemo(() => normalizeFields(template?.fields ?? []), [template?.fields]);

  const saveDraft = async () => {
    if (!template || !html) return;
    setSavingDraft(true);
    try {
      const nowIso = new Date().toISOString();
      if (draftId) {
        const { error } = await supabase.from('consent_drafts').update({
          html, placeholders_resolved: values as any, fields_response: fieldsResponse as any,
        } as any).eq('id', draftId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('consent_drafts').insert({
          patient_id: patientId,
          template_id: template.id,
          title: template.name,
          html,
          placeholders_resolved: values as any,
          fields_response: fieldsResponse as any,
          printed_by: null,
          printed_at: null,
        } as any).select('id').single();
        if (error) throw error;
        setDraftId(data?.id || null);
      }
      setSavedAt(format(new Date(nowIso), 'dd/MM/yyyy HH:mm'));
      toast.success('Draft saved');
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Could not save draft');
    } finally {
      setSavingDraft(false);
    }
  };

  const print = async () => {
    if (!template || !html) return;
    setPrinting(true);
    try {
      const nowIso = new Date().toISOString();
      // Persist a draft snapshot.
      let draftRowId = draftId;
      if (draftRowId) {
        const { error } = await supabase.from('consent_drafts').update({
          html, placeholders_resolved: values as any, fields_response: fieldsResponse as any,
          printed_by: user?.id || null, printed_at: nowIso,
        } as any).eq('id', draftRowId);
        if (error) throw error;
      } else {
        const { data: draft, error } = await supabase.from('consent_drafts').insert({
          patient_id: patientId,
          template_id: template.id,
          title: template.name,
          html,
          placeholders_resolved: values as any,
          fields_response: fieldsResponse as any,
          printed_by: user?.id || null,
          printed_at: nowIso,
        } as any).select('id').single();
        if (error) throw error;
        draftRowId = draft?.id || null;
        setDraftId(draftRowId);
      }
      const printedStr = format(new Date(nowIso), 'dd/MM/yyyy HH:mm');
      setPrintedAt(printedStr);

      // Reconciliation ledger entry.
      const { data: note } = await supabase.from('patient_notes').insert({
        patient_id: patientId,
        source: 'consent_printed',
        source_ref_id: draftRowId,
        body: `Printed consent: ${template.name} · ${printedStr}`,
        author_id: user?.id || null,
        tags: { template_id: template.id, template_name: template.name },
      } as any).select('id').single();
      if (note?.id && draftRowId) {
        await supabase.from('consent_drafts').update({ ledger_note_id: note.id }).eq('id', draftRowId);
      }

      // Trigger print.
      const w = window.open('', '_blank');
      if (w) {
        const formHtml = renderFormToHtml(templateSections, fieldsResponse);
        w.document.write(`<html><head><title>${template.name}</title><style>
          @page{size:A4;margin:18mm}
          body{font-family:Arial,sans-serif;color:#111;line-height:1.55;max-width:820px;margin:0 auto;padding:8px}
          h1,h2,h3{margin:.5em 0}
          .brand{font-size:11px;color:#666;border-bottom:1px solid #ddd;padding-bottom:6px;margin-bottom:14px;display:flex;justify-content:space-between}
          ${RENDER_FORM_CSS}
        </style></head><body>
          <div class="brand"><span>${values.clinic_name || ''}</span><span>${values.printed_at || ''}</span></div>
          ${safeHtml}
          ${formHtml}
        </body></html>`);
        w.document.close();
        w.focus();
        w.print();
      }
      toast.success(`Consent saved and sent to printer (${printedStr})`);
      if (draftRowId) onPrinted?.(draftRowId);
      onOpenChange(false);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Could not save consent draft');
    } finally {
      setPrinting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="p-0 gap-0 max-w-none w-screen h-[100dvh] sm:w-[95vw] sm:h-[92vh] sm:max-h-[92vh] sm:rounded-lg flex flex-col"
      >
        <DialogHeader className="px-4 py-3 border-b flex-row items-center justify-between space-y-0">
          <div className="min-w-0">
            <DialogTitle className="text-base truncate">
              {template?.name || 'Consent'}{' '}
              <Badge variant="outline" className="ml-1 text-[10px]">Draft</Badge>
            </DialogTitle>
            <p className="text-[11px] text-muted-foreground truncate">
              {values.patient_name || ''} · {values.today_date} {values.today_time}
              {savedAt && <span className="ml-2 text-emerald-600">· Saved {savedAt}</span>}
              {printedAt && <span className="ml-2 text-primary">· Printed {printedAt}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Tabs value={mode} onValueChange={(v) => setMode(v as 'preview' | 'edit')}>
              <TabsList className="h-8">
                <TabsTrigger value="preview" className="text-xs gap-1"><Eye className="w-3 h-3" />Preview</TabsTrigger>
                <TabsTrigger value="edit" className="text-xs gap-1"><Code2 className="w-3 h-3" />Edit HTML</TabsTrigger>
              </TabsList>
            </Tabs>
            <Button size="sm" variant="outline" className="gap-1" disabled={printing || savingDraft || resolving || !html} onClick={saveDraft}>
              {savingDraft ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save draft
            </Button>
            <Button size="sm" variant="ghost" className="gap-1" disabled={printing} onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <Button size="sm" className="gap-1" disabled={!html || printing || resolving} onClick={print}>
              {printing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Printer className="w-3.5 h-3.5" />}
              Print & save
            </Button>
          </div>
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-hidden bg-muted/30">
          {resolving ? (
            <div className="h-full flex items-center justify-center text-sm text-muted-foreground">
              <Loader2 className="w-4 h-4 animate-spin mr-2" /> Resolving placeholders…
            </div>
          ) : mode === 'preview' ? (
            <div className="h-full overflow-y-auto p-4 sm:p-8">
              <div className="max-w-[820px] mx-auto bg-white text-black shadow-lg rounded p-6 sm:p-10 min-h-full space-y-4">
                <div
                  className="prose prose-sm sm:prose-base max-w-none"
                  dangerouslySetInnerHTML={{ __html: safeHtml }}
                />
                {templateSections.length > 0 && (
                  <div className="pt-3 border-t border-border/40">
                    <BuilderForm
                      sections={templateSections}
                      mode="fill"
                      values={fieldsResponse}
                      onChange={setFieldsResponse}
                    />
                  </div>
                )}
              </div>
            </div>
          ) : (
            <Textarea
              ref={taRef}
              value={html}
              onChange={(e) => setHtml(e.target.value)}
              className="h-full w-full rounded-none border-0 font-mono text-xs resize-none"
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
