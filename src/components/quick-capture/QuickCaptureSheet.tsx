/**
 * QuickCaptureSheet — single capture surface for the whole app.
 *
 * Three entry modes (no schema fork — same `quick_captures` row):
 *   - global       : opened from the floating + button, no patient locked
 *   - snap         : opened by /snap/:token or "Capture" chip on a project,
 *                    patient locked, "snap" label auto-applied, intent chips visible
 *   - contextual   : opened from inside a module (e.g. dental chart), patient
 *                    locked + a target hint biases later AI/destination suggestions
 *
 * Intent chips drive labels + AI prompt bias. They never change storage shape.
 */
import { useEffect, useMemo, useState, useCallback, useRef, lazy, Suspense } from 'react';
import { Mic, MicOff, Plus, Trash2, Upload, X, Loader2, Search as SearchIcon, Stethoscope, Camera, FileScan, Receipt, CalendarPlus, FileText as FileTextIcon, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Drawer, DrawerContent, DrawerHeader, DrawerTitle, DrawerDescription } from '@/components/ui/drawer';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useIsMobile } from '@/hooks/use-mobile';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { formatProjectDateTime } from '@/lib/format';
import { useVoiceIntent } from '@/hooks/useVoiceIntent';
import { useQuickCaptures, type QuickCapture } from '@/hooks/useQuickCaptures';
import ToothChartSelector, { ToothSelection, AttachTarget } from '@/components/ToothChartSelector';
import AttachToDialog, { AdHocCapturePayload } from '@/components/quick-capture/AttachToDialog';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { friendlyUploadError, snapshotPickedFile } from '@/lib/upload-errors';
import { buildCaptureFileName, renameFile, slugToken } from '@/lib/capture-naming';
import { enqueueCapture } from '@/lib/capture-offline';
import BurstCameraDialog from './BurstCameraDialog';
import PendingFilePreview from '@/components/PendingFilePreview';

const AICaptureReviewDialog = lazy(() => import('./AICaptureReviewDialog'));


interface QuickCaptureSheetProps {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** When provided, the patient picker is hidden and this patient is pre-attached.
   *  Used by the Snap workflow (/snap/:token) so doctors don't have to re-pick. */
  lockedPatient?: { id: string; patient_name: string } | null;
  /** Capture entry mode — controls header copy, default labels and intent chips. */
  mode?: 'global' | 'snap' | 'contextual';
  /** Optional contextual hint (e.g. 'finding', 'plan_section', 'asset', 'invoice') —
   *  added as a label so AI Review can rank destinations more precisely. */
  targetHint?: string;
}

interface PendingFile {
  file: File;
  previewUrl?: string;
}

type Intent = 'voice' | 'intraoral' | 'xray' | 'referral' | 'appointment' | 'invoice' | 'note';
const INTENTS: { id: Intent; label: string; icon: typeof Stethoscope; labels: string[] }[] = [
  { id: 'voice',       label: 'Voice note',     icon: Mic,            labels: ['voice'] },
  { id: 'intraoral',   label: 'Intra-oral',     icon: Camera,         labels: ['intraoral'] },
  { id: 'xray',        label: 'X-ray',          icon: Stethoscope,    labels: ['xray'] },
  { id: 'referral',    label: 'Referral / lab', icon: FileScan,       labels: ['referral', 'document'] },
  { id: 'appointment', label: 'Appointment',    icon: CalendarPlus,   labels: ['appointment'] },
  { id: 'invoice',     label: 'Invoice draft',  icon: Receipt,        labels: ['invoice-draft'] },
  { id: 'note',        label: 'Free note',      icon: FileTextIcon,   labels: [] },
];

interface PatientHit { id: string; patient_name: string; }


/** Common photo series for dental capture batches; free text is also allowed. */
const SERIES_PRESETS = ['pre', 'post', 'mid', 'ortho', 'xray', 'scan'];

export default function QuickCaptureSheet({ open, onOpenChange, lockedPatient, mode = 'global', targetHint }: QuickCaptureSheetProps) {
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const { createCapture } = useQuickCaptures({ status: 'pending' });

  const [eventName, setEventName] = useState('');
  const [text, setText] = useState('');
  const [teeth, setTeeth] = useState<ToothSelection[]>([]);
  const [showTeeth, setShowTeeth] = useState(false);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [labels, setLabels] = useState<string[]>([]);
  const [labelDraft, setLabelDraft] = useState('');
  const [patientQuery, setPatientQuery] = useState('');
  const [patientHits, setPatientHits] = useState<PatientHit[]>([]);
  const [pickedPatient, setPickedPatient] = useState<PatientHit | null>(null);
  const [capturedAt, setCapturedAt] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [intent, setIntent] = useState<Intent | null>(null);
  const [adHocPayload, setAdHocPayload] = useState<AdHocCapturePayload | null>(null);
  /** Naming prefix for saved files — patient name (registered or not). */
  const [prefix, setPrefix] = useState('');
  const [prefixTouched, setPrefixTouched] = useState(false);
  const [series, setSeries] = useState('');
  const [burstOpen, setBurstOpen] = useState(false);
  const committedTranscriptRef = useRef('');
  /** Set when "Review now" is used — opens the review panel right after saving. */
  const [reviewCapture, setReviewCapture] = useState<QuickCapture | null>(null);


  const isSnap = mode === 'snap' || !!lockedPatient;

  const onTranscript = useCallback((t: string, isFinal: boolean) => {
    if (isFinal) {
      const next = [committedTranscriptRef.current, t].filter(Boolean).join(' ').trim();
      committedTranscriptRef.current = next;
      setText(next);
    } else {
      setText([committedTranscriptRef.current, t].filter(Boolean).join(' ').trim());
    }
  }, []);
  const voice = useVoiceIntent(onTranscript);

  // Reset on close; pre-fill locked patient + mode-specific labels on open
  useEffect(() => {
    if (!open) {
      setEventName(''); setText(''); setTeeth([]); setShowTeeth(false); setFiles([]);
      setLabels([]); setLabelDraft(''); setPatientQuery('');
      setPrefix(''); setPrefixTouched(false); setSeries('');
      setPatientHits([]); setPickedPatient(null); setCapturedAt('');
      committedTranscriptRef.current = '';
      setIntent(null);
      setPrefix(''); setPrefixTouched(false); setSeries('');
      voice.stop();
      return;
    }
    if (lockedPatient) setPickedPatient(lockedPatient);
    const seed: string[] = [];
    if (isSnap) seed.push('snap');
    if (targetHint) seed.push(`hint:${targetHint}`);
    if (seed.length) setLabels((prev) => Array.from(new Set([...prev, ...seed])));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, lockedPatient?.id, mode, targetHint]);

  // Auto-suggest the prefix from the selected patient until the user edits it.
  useEffect(() => {
    if (prefixTouched) return;
    if (pickedPatient) setPrefix(pickedPatient.patient_name);
  }, [pickedPatient?.id, pickedPatient?.patient_name, prefixTouched]);

  const pickIntent = (i: Intent) => {
    setIntent(i);
    const meta = INTENTS.find((m) => m.id === i);
    if (!meta) return;
    setLabels((prev) => Array.from(new Set([...prev, ...meta.labels])));
  };


  // Patient typeahead
  useEffect(() => {
    if (!patientQuery.trim() || pickedPatient) { setPatientHits([]); return; }
    const t = setTimeout(async () => {
      const { data } = await supabase
        .from('patients').select('id, patient_name')
        .is('archived_at', null)
        .ilike('patient_name', `%${patientQuery}%`)
        .limit(5);
      setPatientHits((data ?? []) as PatientHit[]);
    }, 200);
    return () => clearTimeout(t);
  }, [patientQuery, pickedPatient]);

  const addLabel = () => {
    const v = labelDraft.trim().toLowerCase();
    if (!v) return;
    if (!labels.includes(v)) setLabels([...labels, v]);
    setLabelDraft('');
  };

  const onFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const incoming = Array.from(e.target.files ?? []);
    if (!incoming.length) return;
    void addFiles(incoming);
    e.target.value = '';
  };

  const addFiles = async (incoming: File[]) => {
    // Read the bytes at pick time — a phone can release its reference to a
    // photo before we get around to uploading it.
    const mapped: PendingFile[] = [];
    for (const f of incoming) {
      try {
        const safe = await snapshotPickedFile(f);
        mapped.push({
          file: safe,
          previewUrl: safe.type.startsWith('image/') ? URL.createObjectURL(safe) : undefined,
        });
      } catch (e: any) {
        toast.error(e?.message || friendlyUploadError(e, f.name));
      }
    }
    if (mapped.length) setFiles((prev) => [...prev, ...mapped]);
  };

  const removeFile = (i: number) => {
    setFiles((prev) => {
      const next = [...prev];
      const [removed] = next.splice(i, 1);
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl);
      return next;
    });
  };

  const canSave = useMemo(
    () => !!user && (text.trim().length > 0 || files.length > 0 || teeth.length > 0),
    [user, text, files, teeth],
  );

  const submit = async (opts: { review?: boolean } = {}) => {
    if (!user || !canSave) return;
    setBusy(true);

    try {
      const finalEventName = eventName.trim() || `Capture · ${formatProjectDateTime(new Date())}`;
      // Prefix + series ride along as labels so Inbox / Global Assets search finds them.
      const prefixToken = slugToken(prefix);
      const seriesToken = slugToken(series);
      const finalLabels = Array.from(new Set([
        ...labels,
        ...(prefixToken ? [prefixToken] : []),
        ...(seriesToken ? [seriesToken] : []),
      ]));

      // Offline: park everything (including the image blobs) and replay later.
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueCapture({
          user_id: user.id,
          body_text: text.trim() || null,
          teeth: teeth as unknown as string[],
          labels: finalLabels,
          suggested_patient_id: pickedPatient?.id ?? null,
          captured_at: capturedAt || null,
          event_name: finalEventName,
          prefix, series,
          files: files.map((pf) => ({ name: pf.file.name, type: pf.file.type, blob: pf.file })),
        });
        toast.success('Saved on this device — it will upload when you are back online');
        onOpenChange(false);
        return;
      }

      const created = await createCapture.mutateAsync({
        body_text: text.trim() || null,
        teeth: teeth as never,
        labels: finalLabels,
        suggested_patient_id: pickedPatient?.id ?? null,
        captured_at: capturedAt || null,
        event_name: finalEventName,
      });

      // Upload attachments + insert metadata rows
      if (files.length > 0) {
        const rows: { capture_id: string; file_url: string; file_name: string; file_type: string; file_size: number }[] = [];
        const batchDate = new Date();
        let seq = 0;
        for (const pf of files) {
          try {
            seq += 1;
            const nextName = buildCaptureFileName(pf.file.name, {
              prefix, series, index: seq, date: batchDate,
            });
            const up = await uploadAsset(renameFile(pf.file, nextName), {
              context: 'capture',
              caseId: pickedPatient?.id ?? null,
              folder: `capture/${pickedPatient?.id ?? user.id}/${created.id}`,
              tags: finalLabels,
            });
            await linkAssetTo(up.asset_id, 'capture', created.id);
            rows.push({
              capture_id: created.id,
              file_url: up.file_url,
              file_name: nextName || up.name,
              file_type: up.mime,
              file_size: up.size,
            });
          } catch (e) {
            console.error('[capture] upload failed', e);
          }
        }
        if (rows.length) {
          const { error } = await supabase.from('quick_capture_attachments').insert(rows);
          if (error) console.error('[capture] attachments insert failed', error);
        }
      }

      if (opts.review) {
        const { data: full } = await supabase
          .from('quick_captures')
          .select('*, quick_capture_attachments(*)')
          .eq('id', created.id)
          .single();
        setReviewCapture((full ?? created) as unknown as QuickCapture);
        toast.success('Captured — review the segments below');
      } else {
        toast.success('Captured to your inbox');
      }
      onOpenChange(false);

    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Failed to save';
      // Network-shaped failure → park it rather than losing the capture.
      if (/network|fetch|offline|timeout/i.test(msg)) {
        try {
          await enqueueCapture({
            user_id: user.id,
            body_text: text.trim() || null,
            teeth: teeth as unknown as string[],
            labels,
            suggested_patient_id: pickedPatient?.id ?? null,
            captured_at: capturedAt || null,
            event_name: eventName.trim() || null,
            prefix, series,
            files: files.map((pf) => ({ name: pf.file.name, type: pf.file.type, blob: pf.file })),
          });
          toast.success('Connection lost — saved on this device and will upload automatically');
          onOpenChange(false);
          return;
        } catch { /* fall through to the plain error */ }
      }
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  const Body = (
    <div className="space-y-4 px-1">
      {/* How-it-works hint */}
      {isSnap ? (
        <div className="rounded-md border bg-primary/5 px-3 py-2 text-[11px] flex items-start gap-2">
          <Sparkles className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
          <div className="space-y-0.5">
            <p className="font-medium text-foreground">Snap session{lockedPatient ? ` · ${lockedPatient.patient_name}` : ''}</p>
            <p className="text-muted-foreground">
              1) Pick what you're capturing · 2) Speak / type / attach · 3) <b>Review now</b> to split it into findings, plan, prescription, billing and follow-up — no AI credits — or <b>Save to inbox</b> and review it later.
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-md border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground flex items-start gap-2">
          <Sparkles className="h-3.5 w-3.5 text-primary mt-0.5 shrink-0" />
          <span>Save anything fast. <b>Review now</b> segments it straight away using your practice vocabulary (free), or <b>Save to inbox</b> and review whenever you like.</span>
        </div>
      )}


      {/* Intent chips — guide the user + pre-tag for AI Review */}
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-muted-foreground">What are you capturing?</span>
        <div className="flex flex-wrap gap-1.5">
          {INTENTS.map((m) => {
            const Icon = m.icon;
            const active = intent === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => pickIntent(m.id)}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                  active ? 'bg-primary text-primary-foreground border-primary' : 'bg-card hover:bg-muted border-border'
                }`}
              >
                <Icon className="h-3 w-3" /> {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Event name */}
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-muted-foreground">Event name (optional)</span>
        <Input
          value={eventName}
          onChange={(e) => setEventName(e.target.value)}
          placeholder="e.g. Morning OPG · 11 caries"
          className="h-8 text-xs"
        />
      </div>
      {/* Text + voice */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">Note</span>
          {voice.supported && (
            <Button
              type="button"
              size="sm"
              variant={voice.listening ? 'default' : 'ghost'}
              onClick={() => (voice.listening ? voice.stop() : voice.start())}
              className={voice.listening ? 'animate-pulse h-7 px-2' : 'h-7 px-2'}
            >
              {voice.listening ? <MicOff className="h-3.5 w-3.5 mr-1" /> : <Mic className="h-3.5 w-3.5 mr-1" />}
              {voice.listening ? 'Stop ambient capture' : 'Ambient capture'}
            </Button>
          )}
        </div>
        <Textarea
          value={text}
          onChange={(e) => { setText(e.target.value); committedTranscriptRef.current = e.target.value; }}
          placeholder="Speak naturally or type. Include the project name, findings, work done, payment and follow-up only when relevant."
          rows={3}
          className="resize-none"
        />
      </div>

      {/* Teeth */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">Teeth notations {teeth.length > 0 && `(${teeth.length})`}</span>
          <Button type="button" size="sm" variant="ghost" className="h-7 px-2" onClick={() => setShowTeeth((v) => !v)}>
            {showTeeth ? 'Hide chart' : 'Open chart'}
          </Button>
        </div>
        {showTeeth && (
          <div className="rounded-md border p-2 bg-muted/30">
            <ToothChartSelector
              value={teeth}
              onChange={setTeeth}
              onAttachTo={(target: AttachTarget, selectedTeeth, notes) => {
                setAdHocPayload({
                  teeth: selectedTeeth,
                  body_text: [text.trim(), notes].filter(Boolean).join('\n\n') || undefined,
                  labels,
                  suggested_patient_id: pickedPatient?.id ?? null,
                });
                void target;
              }}
            />
          </div>
        )}
      </div>

      {/* Files */}
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-muted-foreground">Attachments {files.length > 0 && `(${files.length})`}</span>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setBurstOpen(true)}
            className="inline-flex items-center gap-2 text-xs px-3 py-2 rounded-md border bg-primary/10 hover:bg-primary/20"
          >
            <Camera className="h-3.5 w-3.5" />
            Burst camera
          </button>
          <label className="inline-flex items-center gap-2 text-xs px-3 py-2 rounded-md border bg-primary/5 hover:bg-primary/10 cursor-pointer">
            <Camera className="h-3.5 w-3.5" />
            Shoot photo
            <input
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="hidden"
              onChange={onFilePick}
            />
          </label>
          <label className="inline-flex items-center gap-2 text-xs px-3 py-2 rounded-md border bg-card hover:bg-muted cursor-pointer">
            <Upload className="h-3.5 w-3.5" />
            Add files
            <input type="file" multiple className="hidden" onChange={onFilePick} accept="image/*,audio/*,video/*,application/pdf,.doc,.docx,.xls,.xlsx,.txt,.stl,.zip" />
          </label>
        </div>
        <p className="text-[10px] text-muted-foreground">
          “Burst camera” keeps the camera open so you can shoot many photos in a row. “Shoot photo” uses your phone’s own camera app, one shot at a time.
        </p>

        <BurstCameraDialog open={burstOpen} onOpenChange={setBurstOpen} onDone={addFiles} />

        {/* Naming */}
        <div className="rounded-md border bg-muted/20 p-2 space-y-2">
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">File prefix</span>
            <Input
              value={prefix}
              onChange={(e) => { setPrefix(e.target.value); setPrefixTouched(true); }}
              placeholder={pickedPatient ? pickedPatient.patient_name : 'Patient / case name (even if not registered yet)'}
              className="h-8 text-xs"
            />
          </div>
          <div className="space-y-1">
            <span className="text-[11px] font-medium text-muted-foreground">Series</span>
            <div className="flex flex-wrap gap-1.5">
              {SERIES_PRESETS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSeries((prev) => (prev === s ? '' : s))}
                  className={`rounded-full border px-2 py-0.5 text-[10px] capitalize ${
                    series === s ? 'bg-primary text-primary-foreground border-primary' : 'bg-card hover:bg-muted'
                  }`}
                >
                  {s}
                </button>
              ))}
              <Input
                value={SERIES_PRESETS.includes(series) ? '' : series}
                onChange={(e) => setSeries(e.target.value)}
                placeholder="custom"
                className="h-6 w-24 text-[10px]"
              />
            </div>
          </div>
          {(slugToken(prefix) || slugToken(series)) && files.length > 0 && (
            <p className="text-[10px] text-muted-foreground break-all">
              Saved as <b>{buildCaptureFileName(files[0].file.name, { prefix, series, index: 1 })}</b> …
            </p>
          )}
        </div>

        {files.length > 0 && (
          <div className="grid grid-cols-3 gap-2">
            {files.map((pf, i) => (
              <div key={i} className="relative rounded-md border bg-card overflow-hidden text-[10px]">
                {pf.previewUrl ? (
                  <img src={pf.previewUrl} alt={pf.file.name} className="w-full h-20 object-cover" loading="lazy" />
                ) : (
                  <PendingFilePreview file={pf.file} className="h-20 w-full flex items-center justify-center bg-muted text-muted-foreground p-2 text-center break-all" />
                )}
                <button onClick={() => removeFile(i)} className="absolute top-1 right-1 rounded-full bg-background/80 p-0.5 hover:bg-background" aria-label="Remove">
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Labels */}
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-muted-foreground">Labels</span>
        <div className="flex gap-2">
          <Input
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLabel(); } }}
            placeholder="e.g. xray, intraoral, stl, urgent"
            className="h-8 text-xs"
          />
          <Button type="button" size="sm" variant="outline" className="h-8" onClick={addLabel}><Plus className="h-3.5 w-3.5" /></Button>
        </div>
        {labels.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {labels.map((l) => (
              <Badge key={l} variant="secondary" className="text-[10px] gap-1">
                {l}
                <button onClick={() => setLabels((prev) => prev.filter((x) => x !== l))} aria-label={`Remove ${l}`}>
                  <X className="h-2.5 w-2.5" />
                </button>
              </Badge>
            ))}
          </div>
        )}
      </div>

      {/* Patient hint — hidden when a patient is locked in (Snap workflow) */}
      {lockedPatient ? (
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">Patient</span>
          <div className="flex items-center gap-2 rounded-md border bg-primary/5 px-2 py-1.5 text-xs">
            <span className="font-medium flex-1 truncate">{lockedPatient.patient_name}</span>
            <Badge variant="secondary" className="text-[9px]">locked</Badge>
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <span className="text-xs font-medium text-muted-foreground">Patient hint (optional)</span>
          {pickedPatient ? (
            <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-2 py-1.5 text-xs">
              <span className="font-medium flex-1 truncate">{pickedPatient.patient_name}</span>
              <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => { setPickedPatient(null); setPatientQuery(''); }}>
                <X className="h-3 w-3" />
              </Button>
            </div>
          ) : (
            <div className="relative">
              <SearchIcon className="absolute left-2 top-2 h-3 w-3 text-muted-foreground" />
              <Input
                value={patientQuery}
                onChange={(e) => setPatientQuery(e.target.value)}
                placeholder="Search patient name…"
                className="pl-7 h-8 text-xs"
              />
              {patientHits.length > 0 && (
                <div className="absolute z-10 mt-1 w-full rounded-md border bg-popover shadow-md">
                  {patientHits.map((h) => (
                    <button
                      key={h.id}
                      onClick={() => { setPickedPatient(h); setPatientQuery(h.patient_name); setPatientHits([]); }}
                      className="block w-full text-left px-2 py-1.5 text-xs hover:bg-muted"
                    >
                      {h.patient_name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Captured at */}
      <div className="space-y-1.5">
        <span className="text-xs font-medium text-muted-foreground">Captured at (optional)</span>
        <Input type="datetime-local" value={capturedAt} onChange={(e) => setCapturedAt(e.target.value)} className="h-8 text-xs" />
      </div>
    </div>
  );

  const Footer = (
    <div className="flex items-center justify-end gap-2 pt-3 border-t mt-3 flex-wrap">
      <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={busy}>Cancel</Button>
      <Button variant="outline" onClick={() => submit()} disabled={!canSave || busy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : null}
        Save to inbox
      </Button>
      <Button onClick={() => submit({ review: true })} disabled={!canSave || busy} title="Save and segment it now — no AI credits used">
        {busy ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 mr-1" />}
        Review now
      </Button>
    </div>
  );

  const ReviewPanel = reviewCapture ? (
    <Suspense fallback={null}>
      <AICaptureReviewDialog
        open={!!reviewCapture}
        onOpenChange={(v) => { if (!v) setReviewCapture(null); }}
        capture={reviewCapture}
        /* Keep the review panel open after applying so the follow-up booking link stays copyable. */
        onApplied={() => { /* no-op: the dialog stays open until the user closes it */ }}

        engine="rule"
      />
    </Suspense>
  ) : null;


  if (isMobile) {
    return (
      <>
        <Drawer open={open} onOpenChange={onOpenChange}>
          <DrawerContent className="max-h-[95dvh] flex flex-col">
            <DrawerHeader className="text-left shrink-0">
              <DrawerTitle>{isSnap ? 'Snap Capture' : 'Quick Capture'}</DrawerTitle>
              <DrawerDescription className="text-[11px]">
                {isSnap ? 'Voice, photos, X-rays, referrals — saved to inbox for AI review.' : 'Jot a quick note, photo or chart — attach later.'}
              </DrawerDescription>
            </DrawerHeader>
            <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 overscroll-contain">{Body}</div>
            <div className="px-3 pt-2 pb-[max(env(safe-area-inset-bottom),1rem)] border-t bg-background shrink-0">{Footer}</div>
          </DrawerContent>
        </Drawer>
        {adHocPayload && (
          <AttachToDialog
            open={!!adHocPayload}
            onOpenChange={(v) => { if (!v) setAdHocPayload(null); }}
            adHoc={adHocPayload}
            onAttached={() => setAdHocPayload(null)}
          />
        )}
        {ReviewPanel}
      </>
    );
  }


  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{isSnap ? 'Snap Capture' : 'Quick Capture'}</DialogTitle>
            <DialogDescription className="text-[11px]">
              {isSnap ? 'Voice, photos, X-rays, referrals — saved to inbox for AI review.' : 'Jot a quick note, photo or chart — attach later.'}
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-[68vh] pr-3">{Body}</ScrollArea>
          {Footer}
        </DialogContent>
      </Dialog>
      {adHocPayload && (
        <AttachToDialog
          open={!!adHocPayload}
          onOpenChange={(v) => { if (!v) setAdHocPayload(null); }}
          adHoc={adHocPayload}
          onAttached={() => setAdHocPayload(null)}
        />
      )}
      {ReviewPanel}
    </>
  );
}


// Small unused-import suppressor for Trash2 (kept for future quick-actions row).
void Trash2;
