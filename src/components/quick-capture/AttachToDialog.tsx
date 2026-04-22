/**
 * AttachToDialog — pick a destination for one or more captures.
 * Deterministic suggestions based on the suggested patient + labels + teeth.
 * Once the destination is picked, captures are flipped to status='attached'
 * with attached_to back-link. (We do NOT physically move attachments — the
 * `case-files` URL works everywhere; this preserves audit & avoids breaking links.)
 */
import { useEffect, useMemo, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Loader2, Search, Stethoscope, FilePlus, FolderOpen, ClipboardList } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from 'sonner';
import type { QuickCapture } from '@/hooks/useQuickCaptures';
import { useNavigate } from 'react-router-dom';

interface AttachToDialogProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  captures: QuickCapture[]; // 1+ rows
  onAttached: () => void;
}

interface PatientHit { id: string; patient_name: string; }

type Destination =
  | { kind: 'asset'; patient_id: string; patient_name: string }
  | { kind: 'case_request_new'; patient_id?: string; patient_name?: string }
  | { kind: 'finding'; patient_id: string; patient_name: string };

export default function AttachToDialog({ open, onOpenChange, captures, onAttached }: AttachToDialogProps) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [patientQuery, setPatientQuery] = useState('');
  const [hits, setHits] = useState<PatientHit[]>([]);
  const [busy, setBusy] = useState(false);

  // Suggested patient = the one shared by all captures (or the first one set)
  const suggestedPatientId = useMemo(() => {
    const ids = Array.from(new Set(captures.map((c) => c.suggested_patient_id).filter(Boolean))) as string[];
    return ids.length === 1 ? ids[0] : null;
  }, [captures]);

  const [suggestedPatient, setSuggestedPatient] = useState<PatientHit | null>(null);

  useEffect(() => {
    if (!open) { setPatientQuery(''); setHits([]); setSuggestedPatient(null); return; }
    if (suggestedPatientId) {
      supabase.from('patients').select('id, patient_name').eq('id', suggestedPatientId).maybeSingle()
        .then(({ data }) => { if (data) setSuggestedPatient(data as PatientHit); });
    }
  }, [open, suggestedPatientId]);

  useEffect(() => {
    if (!open || !patientQuery.trim()) { setHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('patients').select('id, patient_name')
        .is('archived_at', null)
        .ilike('patient_name', `%${patientQuery}%`)
        .limit(8);
      setHits((data ?? []) as PatientHit[]);
    }, 200);
    return () => clearTimeout(t);
  }, [open, patientQuery]);

  // Smart suggestion chips: deterministic
  const allLabels = useMemo(() => {
    const s = new Set<string>();
    for (const c of captures) for (const l of c.labels ?? []) s.add(l);
    return s;
  }, [captures]);
  const hasTeeth = captures.some((c) => Array.isArray(c.teeth) && (c.teeth as unknown[]).length > 0);
  const hasMedia = captures.some((c) => (c.quick_capture_attachments?.length ?? 0) > 0);

  const suggestions: { label: string; icon: typeof Stethoscope; dest: Destination }[] = [];
  if (suggestedPatient) {
    if (hasTeeth) suggestions.push({
      label: `Create finding for ${suggestedPatient.patient_name}`,
      icon: Stethoscope,
      dest: { kind: 'finding', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name },
    });
    if (hasMedia || allLabels.has('xray') || allLabels.has('intraoral') || allLabels.has('stl')) {
      suggestions.push({
        label: `Add to ${suggestedPatient.patient_name}'s assets`,
        icon: FolderOpen,
        dest: { kind: 'asset', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name },
      });
    }
  }
  suggestions.push({
    label: 'Start a new case request',
    icon: FilePlus,
    dest: { kind: 'case_request_new', patient_id: suggestedPatient?.id, patient_name: suggestedPatient?.patient_name },
  });

  const flipToAttached = async (target: { type: string; id: string; label?: string }) => {
    const ids = captures.map((c) => c.id);
    const { error } = await supabase
      .from('quick_captures')
      .update({ status: 'attached', attached_to: target } as never)
      .in('id', ids);
    if (error) throw error;
  };

  const performAttach = async (dest: Destination) => {
    if (!user) return;
    setBusy(true);
    try {
      if (dest.kind === 'asset') {
        // Copy each attachment URL into the assets table for that patient
        const allAtts = captures.flatMap((c) => (c.quick_capture_attachments ?? []).map((a) => ({ ...a, capture: c })));
        if (!allAtts.length && !captures.some((c) => c.body_text)) {
          toast.error('Nothing to attach as an asset.');
          setBusy(false); return;
        }
        const rows = allAtts.map((a) => ({
          case_id: dest.patient_id,
          file_url: a.file_url,
          file_type: a.file_type ?? '',
          file_size: a.file_size ?? null,
          original_name: a.file_name ?? 'capture',
          category: (a.file_type ?? '').startsWith('image/') ? 'Image' : 'Document',
          tags: Array.from(new Set(['quick-capture', ...(a.capture.labels ?? [])])),
        }));
        if (rows.length) {
          const { error } = await supabase.from('assets').insert(rows);
          if (error) throw error;
        }
        await flipToAttached({ type: 'asset', id: dest.patient_id, label: dest.patient_name });
        toast.success(`Attached to ${dest.patient_name}`);
        onAttached();
        onOpenChange(false);
        navigate(`/patient/${dest.patient_id}`);
        return;
      }

      if (dest.kind === 'finding') {
        // Aggregate teeth + text into a single clinical finding
        const teethSet = new Set<string>();
        const texts: string[] = [];
        for (const c of captures) {
          if (Array.isArray(c.teeth)) {
            for (const sel of c.teeth as { teeth?: string[] }[]) for (const t of sel.teeth ?? []) teethSet.add(t);
          }
          if (c.body_text) texts.push(c.body_text);
        }
        const attachmentList = captures.flatMap((c) => (c.quick_capture_attachments ?? []).map((a) => ({
          url: a.file_url, name: a.file_name, type: a.file_type, size: a.file_size,
        })));
        const { data: finding, error } = await supabase
          .from('clinical_findings')
          .insert({
            patient_id: dest.patient_id,
            provider_id: user.id,
            finding_description: texts.join('\n\n') || null,
            tooth_numbers: Array.from(teethSet),
            attachments: attachmentList as never,
            status: 'active',
            severity: 'moderate',
          } as never)
          .select('id')
          .single();
        if (error) throw error;
        await flipToAttached({ type: 'finding', id: (finding as { id: string }).id, label: dest.patient_name });
        toast.success(`Created finding for ${dest.patient_name}`);
        onAttached();
        onOpenChange(false);
        navigate(`/patient/${dest.patient_id}`);
        return;
      }

      if (dest.kind === 'case_request_new') {
        const attList = captures.flatMap((c) => (c.quick_capture_attachments ?? []).map((a) => ({
          url: a.file_url, name: a.file_name ?? 'capture', type: a.file_type ?? '', size: a.file_size ?? null,
        })));
        const notes = captures.map((c) => c.body_text).filter(Boolean).join('\n\n');
        const { data: cr, error } = await supabase
          .from('case_requests')
          .insert({
            user_id: user.id,
            patient_id: dest.patient_id ?? null,
            patient_name: dest.patient_name ?? 'Untitled patient',
            request_type: 'general',
            notes,
            attachments: attList as never,
            status: 'draft',
          } as never)
          .select('id')
          .single();
        if (error) throw error;
        const crId = (cr as { id: string }).id;
        await flipToAttached({ type: 'case_request', id: crId, label: dest.patient_name ?? 'New request' });
        toast.success('Draft case request created');
        onAttached();
        onOpenChange(false);
        navigate(`/case-submission/${crId}`);
        return;
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Attach failed';
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const pickPatient = (h: PatientHit) => {
    setSuggestedPatient(h); setHits([]); setPatientQuery(h.patient_name);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Attach {captures.length === 1 ? 'capture' : `${captures.length} captures`} to…</DialogTitle>
          <DialogDescription>
            Pick a destination. Original media stays in your inbox for audit; status flips to &quot;attached&quot;.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Patient</span>
            {suggestedPatient ? (
              <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-2 py-1.5 text-xs">
                <span className="font-medium flex-1 truncate">{suggestedPatient.patient_name}</span>
                <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => { setSuggestedPatient(null); setPatientQuery(''); }}>change</Button>
              </div>
            ) : (
              <div className="relative">
                <Search className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
                <Input value={patientQuery} onChange={(e) => setPatientQuery(e.target.value)} placeholder="Search patient…" className="pl-7 h-8 text-xs" />
                {hits.length > 0 && (
                  <div className="absolute z-10 mt-1 w-full rounded-md border bg-popover shadow-md max-h-48 overflow-auto">
                    {hits.map((h) => (
                      <button key={h.id} onClick={() => pickPatient(h)} className="block w-full text-left px-2 py-1.5 text-xs hover:bg-muted">
                        {h.patient_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {suggestions.length > 0 && (
            <div className="space-y-1">
              <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Suggested</span>
              <div className="flex flex-wrap gap-1.5">
                {suggestions.map((s, i) => (
                  <Badge
                    key={i}
                    variant="outline"
                    className="cursor-pointer hover:bg-accent text-xs gap-1 px-2 py-1"
                    onClick={() => !busy && performAttach(s.dest)}
                  >
                    <s.icon className="h-3 w-3" />
                    {s.label}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">All destinations</span>
            <ScrollArea className="max-h-56 rounded-md border">
              <div className="p-1 space-y-0.5">
                <Button
                  variant="ghost" className="w-full justify-start gap-2 h-8 text-xs" disabled={!suggestedPatient || busy}
                  onClick={() => suggestedPatient && performAttach({ kind: 'asset', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name })}
                >
                  <FolderOpen className="h-3.5 w-3.5" /> Add as Asset on patient {suggestedPatient ? `(${suggestedPatient.patient_name})` : '— pick a patient'}
                </Button>
                <Button
                  variant="ghost" className="w-full justify-start gap-2 h-8 text-xs" disabled={!suggestedPatient || busy}
                  onClick={() => suggestedPatient && performAttach({ kind: 'finding', patient_id: suggestedPatient.id, patient_name: suggestedPatient.patient_name })}
                >
                  <Stethoscope className="h-3.5 w-3.5" /> Create Clinical Finding {suggestedPatient ? `for ${suggestedPatient.patient_name}` : ''}
                </Button>
                <Button
                  variant="ghost" className="w-full justify-start gap-2 h-8 text-xs" disabled={busy}
                  onClick={() => performAttach({ kind: 'case_request_new', patient_id: suggestedPatient?.id, patient_name: suggestedPatient?.patient_name })}
                >
                  <ClipboardList className="h-3.5 w-3.5" /> New Case Request {suggestedPatient ? `(${suggestedPatient.patient_name})` : '(unassigned)'}
                </Button>
              </div>
            </ScrollArea>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
        </div>
        {busy && <div className="absolute inset-0 bg-background/40 flex items-center justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>}
      </DialogContent>
    </Dialog>
  );
}
