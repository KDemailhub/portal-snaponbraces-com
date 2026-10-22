/**
 * ConsentGenerateDialog — fullscreen generate / edit / print surface.
 *
 * Single source of truth: `patient_consents`. No row is created on open.
 * Inserts happen only on Save draft or Print & save. Reopening an existing
 * consent rehydrates editable_html + fields_response so users can keep
 * iterating until the consent is printed or signed.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Printer, Save, Loader2, Eye, Code2, Pencil } from 'lucide-react';
import { sanitizeHtml } from '@/lib/sanitize';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { resolveConsentContext, applyPlaceholders } from '@/lib/consent-placeholders';
import { buildFillValues } from '@/lib/consent-fill';
import { toast } from 'sonner';
import { format } from 'date-fns';
import BuilderForm from '@/components/form/BuilderForm';
import { renderFormToHtml, RENDER_FORM_CSS } from '@/lib/render-form-html';
import { normalizeFields } from '@/lib/form-builder';
import { useSubmitGuard } from '@/lib/submit-guard';
import { SubmitButton } from '@/components/ui/submit-button';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  patientId: string;
  template: { id: string; name: string; body_html: string; fields?: unknown } | null;
  treatmentOptionId?: string | null;
  /** When set, open an existing patient_consents row instead of generating new. */
  consentId?: string | null;
  /** Optional pre-selected findings to record on insert. */
  findingIds?: string[];
  /** Auto-trigger print once the editor has rehydrated (used by list-row "Print"). */
  autoPrint?: boolean;
  /** Called after a draft is saved OR printed so parent lists refresh. */
  onPersisted?: (consentId: string) => void;
}

export default function ConsentGenerateDialog({
  open, onOpenChange, patientId, template, treatmentOptionId,
  consentId = null, findingIds, autoPrint = false, onPersisted,
}: Props) {
  const { user } = useAuth();
  const [html, setHtml] = useState('');
  const [mode, setMode] = useState<'preview' | 'edit' | 'html'>('preview');
  const [resolving, setResolving] = useState(false);
  const [rowId, setRowId] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [printedAt, setPrintedAt] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldsResponse, setFieldsResponse] = useState<Record<string, unknown>>({});
  const [authorLabel, setAuthorLabel] = useState<string>('');
  const [printerLabel, setPrinterLabel] = useState<string>('');
  const [signedRecord, setSignedRecord] = useState<{ id: string; signature_image_url: string | null; signer_name: string; otp_method: string | null } | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  /** Set once the wording is hand-edited, so typed blanks stop rewriting it. */
  const [handEdited, setHandEdited] = useState(false);
  const editHtml = (next: string) => { setHandEdited(true); setHtml(next); };

  useEffect(() => {
    if (!open || !template) return;
    let alive = true;
    setResolving(true);
    setRowId(consentId);
    setHtml('');
    setSavedAt(null); setPrintedAt(null);
    setFieldsResponse({});
    setSignedRecord(null);
    setAuthorLabel(''); setPrinterLabel('');
    (async () => {
      const printedByName = user?.email || '';
      const ctx = await resolveConsentContext({ patientId, treatmentOptionId, printedByName });
      if (!alive) return;
      setValues(ctx.values);
      // If reopening an existing row, hydrate from DB instead of regenerating.
      if (consentId) {
        const { data: row } = await supabase
          .from('patient_consents')
          .select('id, status, editable_html, generated_html, fields_response, author_id, printed_by, printed_at, created_at, updated_at')
          .eq('id', consentId)
          .maybeSingle();
        if (!alive) return;
        const r = row as any;
        const { data: signature, error: signatureError } = await supabase.from('signed_consents')
          .select('id, signature_image_url, signer_name, otp_method').eq('consent_id', consentId).maybeSingle();
        if (signatureError) throw signatureError;
        if (r?.status === 'signed' && !signature) throw new Error('The stored signature is unavailable to this account. Signed consent printing is blocked.');
        if (!alive) return;
        setSignedRecord(signature);
        setHtml(r?.editable_html || r?.generated_html || (() => {
          const out = applyPlaceholders(template.body_html, ctx.values);
          const g = ctx.values.guardian_signature_block || '';
          return g && !/guardian_signature_block/.test(template.body_html) ? out + g : out;
        })());
        setFieldsResponse((r?.fields_response as Record<string, unknown>) || {});
        if (r?.updated_at) setSavedAt(format(new Date(r.updated_at), 'dd/MM/yyyy HH:mm'));
        if (r?.printed_at) setPrintedAt(format(new Date(r.printed_at), 'dd/MM/yyyy HH:mm'));
        // Resolve names for header chips.
        const ids = [r?.author_id, r?.printed_by].filter(Boolean);
        if (ids.length) {
          const { data: profs } = await (supabase as any).from('profiles').select('user_id, display_name, email').in('user_id', ids).limit(50);
          const byId: Record<string, string> = {};
          (profs || []).forEach((p: any) => { byId[p.user_id] = p.display_name || p.email || ''; });
          if (r?.author_id) setAuthorLabel(byId[r.author_id] || '');
          if (r?.printed_by) setPrinterLabel(byId[r.printed_by] || '');
        }
      } else {
        setHtml(applyPlaceholders(template.body_html, {
          ...ctx.values,
          ...buildFillValues(template.fields, {}),
        }));
      }
      setMode('preview');
      setResolving(false);
    })().catch((error: unknown) => {
      if (!alive) return;
      setHtml('');
      setResolving(false);
      toast.error(error instanceof Error ? error.message : 'Could not read the consent context.');
    });
    return () => { alive = false; };
  }, [open, template, patientId, treatmentOptionId, user?.email, consentId]);

  // Reopening a saved consent keeps its stored wording; treat it as hand-edited.
  useEffect(() => { setHandEdited(Boolean(consentId)); }, [consentId, open]);

  // Answers typed into the structured fields flow into the matching {{fill.*}}
  // blanks in the wording, until someone edits the wording by hand.
  useEffect(() => {
    if (!open || !template || handEdited || resolving) return;
    setHtml(applyPlaceholders(template.body_html, {
      ...values,
      ...buildFillValues(template.fields, fieldsResponse),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fieldsResponse, values, handEdited, open, resolving]);

  const safeHtml = useMemo(() => sanitizeHtml(html), [html]);
  const templateSections = useMemo(() => normalizeFields(template?.fields ?? []), [template?.fields]);

  const draftGuard = useSubmitGuard();
  const printGuard = useSubmitGuard();

  const saveDraft = () => draftGuard.run(async (setStage) => {
    if (!template || !html || signedRecord) return;
    setStage('Saving draft…');
    try {
      const nowIso = new Date().toISOString();
      let persistedId: string | null = rowId;
      if (rowId) {
        const { error } = await supabase.from('patient_consents').update(signedRecord ? {
          printed_by: user?.id || null,
          printed_at: nowIso,
        } : {
          editable_html: html,
          generated_html: html,
          fields_response: fieldsResponse as any,
        } as any).eq('id', rowId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase.from('patient_consents').insert({
          patient_id: patientId,
          template_id: template.id,
          generated_html: html,
          editable_html: html,
          fields_response: fieldsResponse as any,
          treatment_option_id: treatmentOptionId || null,
          finding_ids: (findingIds || []) as any,
          status: 'draft',
          author_id: user?.id || null,
        } as any).select('id').single();
        if (error) throw error;
        persistedId = (data as any)?.id || null;
        setRowId(persistedId);
      }
      setSavedAt(format(new Date(nowIso), 'dd/MM/yyyy HH:mm'));
      if (user?.email) setAuthorLabel(authorLabel || user.email);
      toast.success('Draft saved');
      if (persistedId) onPersisted?.(persistedId);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Could not save draft');
    }
  });

  const print = () => printGuard.run(async (setStage) => {
    if (!template || !html) return;
    setStage('Saving consent…');
    try {
      const nowIso = new Date().toISOString();
      // Persist a consent snapshot (insert if new, update if reopened).
      let persistedId = rowId;
      if (persistedId) {
        const { error } = await supabase.from('patient_consents').update({
          editable_html: html,
          generated_html: html,
          fields_response: fieldsResponse as any,
          body_html_snapshot: html,
          printed_by: user?.id || null,
          printed_at: nowIso,
        } as any).eq('id', persistedId);
        if (error) throw error;
      } else {
        const { data: row, error } = await supabase.from('patient_consents').insert({
          patient_id: patientId,
          template_id: template.id,
          generated_html: html,
          editable_html: html,
          fields_response: fieldsResponse as any,
          body_html_snapshot: html,
          treatment_option_id: treatmentOptionId || null,
          finding_ids: (findingIds || []) as any,
          status: 'draft',
          author_id: user?.id || null,
          printed_by: user?.id || null,
          printed_at: nowIso,
        } as any).select('id').single();
        if (error) throw error;
        persistedId = (row as any)?.id || null;
        setRowId(persistedId);
      }
      const printedStr = format(new Date(nowIso), 'dd/MM/yyyy HH:mm');
      setPrintedAt(printedStr);
      setSavedAt(printedStr);
      if (user?.email) setPrinterLabel(printerLabel || user.email);
      setStage('Writing ledger entry…');

      // Reconciliation ledger entry.
      await supabase.from('patient_notes').insert({
        patient_id: patientId,
        source: 'consent_printed',
        source_ref_id: persistedId,
        body: `Printed consent: ${template.name} · ${printedStr}`,
        author_id: user?.id || null,
        tags: { template_id: template.id, template_name: template.name } as any,
      } as any);

      // Trigger print.
      setStage('Opening printer…');
      const w = window.open('', '_blank');
      if (w) {
        const formHtml = renderFormToHtml(templateSections, fieldsResponse);
        const signatureBlock = signedRecord ? `<section><h3>Stored signature</h3><img alt="Stored signature" src="${signedRecord.signature_image_url || ''}" style="max-width:300px;max-height:160px"/><p>${sanitizeHtml(signedRecord.signer_name)} · ${signedRecord.otp_method === 'email' ? 'Email code verified' : 'Witnessed signing'}</p><p>Record: ${signedRecord.id}</p></section>` : '';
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
          ${signatureBlock}
        </body></html>`);
        w.document.close();
        w.focus();
        w.print();
      }
      toast.success(`Consent saved and sent to printer (${printedStr})`);
      if (persistedId) onPersisted?.(persistedId);
      onOpenChange(false);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Could not save consent draft');
    }
  });

  // Auto-print path: when list-row "Print" hands us an existing consent,
  // wait for hydration to finish then fire print.
  useEffect(() => {
    if (!open || !autoPrint || resolving || printGuard.busy || !html) return;
    if (printedAt) return; // already printed in this session
    print();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, autoPrint, resolving, html]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="p-0 gap-0 max-w-none w-screen h-[100dvh] sm:w-[95vw] sm:h-[92vh] sm:max-h-[92vh] sm:rounded-lg flex flex-col"
      >
        <DialogHeader className="px-4 py-3 border-b flex-row items-center justify-between space-y-0">
          <div className="min-w-0">
            <DialogTitle className="text-base truncate">
              {template?.name || 'Consent'}{' '}
              <Badge variant="outline" className="ml-1 text-[10px]">{signedRecord ? 'Signed' : printedAt ? 'Printed' : 'Draft'}</Badge>
            </DialogTitle>
            <p className="text-[11px] text-muted-foreground truncate">
              {values.patient_name || ''} · {values.today_date} {values.today_time}
              {savedAt && <span className="ml-2 text-success">· Saved {savedAt}{authorLabel ? ` by ${authorLabel}` : ''}</span>}
              {printedAt && <span className="ml-2 text-primary">· Printed {printedAt}{printerLabel ? ` by ${printerLabel}` : ''}</span>}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Tabs value={mode} onValueChange={(v) => setMode(v as 'preview' | 'edit' | 'html')}>
              <TabsList className="h-8">
                <TabsTrigger value="edit" disabled={!!signedRecord} className="text-xs gap-1"><Pencil className="w-3 h-3" />Edit</TabsTrigger>
                <TabsTrigger value="preview" className="text-xs gap-1"><Eye className="w-3 h-3" />Preview</TabsTrigger>
                <TabsTrigger value="html" disabled={!!signedRecord} className="text-xs gap-1"><Code2 className="w-3 h-3" />HTML</TabsTrigger>
              </TabsList>
            </Tabs>
            <SubmitButton
              size="sm" variant="outline" className="gap-1"
              busy={draftGuard.busy} stage={draftGuard.stage}
              disabled={!!signedRecord || printGuard.busy || resolving || !html}
              onClick={saveDraft}
            >
              Save draft
            </SubmitButton>
            <Button size="sm" variant="ghost" className="gap-1" disabled={printGuard.busy} onClick={() => onOpenChange(false)}>
              Close
            </Button>
            <SubmitButton
              size="sm" className="gap-1"
              busy={printGuard.busy} stage={printGuard.stage}
              busyLabel="Saving & printing…"
              disabled={!html || resolving || draftGuard.busy}
              onClick={print}
            >
              Print &amp; save
            </SubmitButton>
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
                {signedRecord && <section className="border-t pt-4"><p className="text-sm font-medium">Stored signature · {signedRecord.signer_name}</p><img src={signedRecord.signature_image_url || ''} alt="Stored signature" className="max-w-72 h-40 object-contain" /></section>}
                {templateSections.length > 0 && !signedRecord && (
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
          ) : mode === 'edit' ? (
            <div className="h-full overflow-y-auto p-4 sm:p-6">
              <div className="max-w-[820px] mx-auto space-y-3">
                <RichTextEditor value={html} onChange={editHtml} className="min-h-[60vh]" />
                {templateSections.length > 0 && (
                  <div className="pt-2">
                    <p className="text-[11px] font-medium text-muted-foreground mb-1">Structured fields</p>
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
              onChange={(e) => editHtml(e.target.value)}
              className="h-full w-full rounded-none border-0 font-mono text-xs resize-none"
            />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
