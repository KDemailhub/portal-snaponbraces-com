import { useState, useRef } from 'react';
import { uploadAsset, linkAssetTo } from '@/services/assets';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Mic, Square, Loader2, Sparkles, CheckCircle2, Save, Trash2 } from 'lucide-react';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { transcribeAudio } from '@/lib/transcribe-audio.functions';
import { extractClinicalFromVoice } from '@/lib/extract-clinical-from-voice.functions';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { toast } from 'sonner';
import ClinicalProposalDialog from '../quick-capture/ClinicalProposalDialog';
import type { ClinicalProposal, ExecutionUpdate } from '@/lib/apply-clinical-proposal';

export interface ExtractedClinical {
  findings?: { tooth_numbers?: string[]; description: string; icd10_codes?: string[]; severity?: string }[];
  plan_name?: string;
  procedures?: { procedure_name: string; tooth_numbers?: string[]; fee?: number; units?: number }[];
  summary?: string;
  tooth_chart?: { tooth: string; condition: string; surfaces?: string[]; note?: string }[];
  execution_updates?: ExecutionUpdate[];
  transcript_excerpt?: string;
}

interface Props {
  patientId: string;
  onExtracted?: (data: ExtractedClinical, savedFindingIds: string[], transcript: string) => void;
  onApplied?: () => void;
}

interface ProcedureRow {
  id: string; procedure_name: string; status: string; tooth_numbers: string[] | null;
}

export default function VoiceClinicalCapture({ patientId, onExtracted, onApplied }: Props) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const transcribeAudioFn = useServerFn(transcribeAudio);
  const extractClinicalFromVoiceFn = useServerFn(extractClinicalFromVoice);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const [lastTranscript, setLastTranscript] = useState<string | null>(null);
  const [proposal, setProposal] = useState<ClinicalProposal | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  // Voice-note review dialog (transcript-first, AI optional, audio optional)
  const [noteDialogOpen, setNoteDialogOpen] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState('');
  const [rawTranscript, setRawTranscript] = useState<string | null>(null);
  const [corrections, setCorrections] = useState<Array<{ from: string; to: string }>>([]);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [saveAudio, setSaveAudio] = useState<'save' | 'discard'>('discard');
  // Voice-note retention: null = keep forever (default). 30/90/180 = auto-delete window.
  const [retentionDays, setRetentionDays] = useState<'keep' | '30' | '90' | '180'>('keep');
  const [savingNote, setSavingNote] = useState(false);
  const [aiAnalyzing, setAiAnalyzing] = useState(false);

  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const stream = useRef<MediaStream | null>(null);
  const tickTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const start = async () => {
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream.current, { mimeType: 'audio/webm' });
      chunks.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) chunks.current.push(e.data); };
      mr.onstop = handleStop;
      mr.start();
      recorder.current = mr;
      setRecording(true);
      setSeconds(0);
      setLastSummary(null);
      tickTimer.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch (e) {
      console.error(e);
      toast.error('Microphone access denied');
    }
  };

  const stop = () => {
    recorder.current?.stop();
    stream.current?.getTracks().forEach((t) => t.stop());
    if (tickTimer.current) clearInterval(tickTimer.current);
    setRecording(false);
  };

  const handleStop = async () => {
    if (!user) return;
    setProcessing(true);
    try {
      const blob = new Blob(chunks.current, { type: 'audio/webm' });
      setAudioBlob(blob);
      const localUrl = URL.createObjectURL(blob);
      setAudioUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return localUrl; });

      const buffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
      }
      const base64 = btoa(binary);

      // Transcribe only — no AI extraction unless the user clicks "AI Analyze".
      const tData = await transcribeAudioFn({ data: { audio_base64: base64, mime_type: 'audio/webm', patient_id: patientId, module_tag: 'clinical' } });
      const transcript = tData?.transcription || '';
      if (!transcript) { toast.error('No speech detected'); return; }
      setLastTranscript(transcript);
      setTranscriptDraft(transcript);
      setRawTranscript((tData as { raw_transcription?: string })?.raw_transcription ?? null);
      setCorrections(((tData as { corrections?: Array<{ from: string; to: string }> })?.corrections) ?? []);
      setSaveAudio('discard');
      setNoteDialogOpen(true);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to process voice note');
    } finally {
      setProcessing(false);
    }
  };

  /** Upload current audio blob to case-files and insert an `assets` row. Returns the new asset id + storage path. */
  const uploadAudioAsset = async (noteIdForName: string): Promise<{ assetId: string; path: string } | null> => {
    if (!audioBlob || !user) return null;
    const ts = new Date();
    const stamp = `${ts.getFullYear()}${String(ts.getMonth() + 1).padStart(2, '0')}${String(ts.getDate()).padStart(2, '0')}-${String(ts.getHours()).padStart(2, '0')}${String(ts.getMinutes()).padStart(2, '0')}${String(ts.getSeconds()).padStart(2, '0')}`;
    const fileName = `voice-${stamp}.webm`;
    const audioFile = new File([audioBlob], fileName, { type: 'audio/webm' });
    try {
      const up = await uploadAsset(audioFile, {
        context: 'capture',
        caseId: patientId,
        folder: `audio/${patientId}`,
        tags: ['clinical-voice', 'reconciliation'],
        category: 'Audio',
      });
      await linkAssetTo(up.asset_id, 'patient', patientId);
      if (noteIdForName) await linkAssetTo(up.asset_id, 'generic', noteIdForName);
      return { assetId: up.asset_id, path: up.storage_path };
    } catch (e: any) {
      toast.error(`Audio upload failed: ${e?.message || 'unknown'}`);
      return null;
    }
  };

  const saveNote = async () => {
    if (!user) return;
    const body = transcriptDraft.trim();
    if (!body) { toast.error('Transcript is empty'); return; }
    setSavingNote(true);
    try {
      const providerId = effectiveUserId || user.id;
      // 1) Create the ledger entry first so we have an id for the asset's related_id.
      const { data: note, error: nErr } = await supabase.from('patient_notes').insert({
        patient_id: patientId,
        author_id: providerId,
        source: 'voice',
        body,
        tags: {},
        retention_days: retentionDays === 'keep' ? null : Number(retentionDays),
      } as never).select('id').single();
      if (nErr || !note) throw new Error(nErr?.message || 'Note insert failed');
      const noteId = (note as any).id as string;

      // 2) Optionally persist audio + back-link it into the note's tags.
      if (saveAudio === 'save' && audioBlob) {
        const up = await uploadAudioAsset(noteId);
        if (up) {
          await supabase.from('patient_notes').update({
            tags: { audio_asset_id: up.assetId, audio_path: up.path },
          } as never).eq('id', noteId);
        }
      }

      toast.success(saveAudio === 'save' ? 'Voice note + audio saved' : 'Voice note saved');
      setLastSummary(body.length > 80 ? body.slice(0, 80) + '…' : body);
      setNoteDialogOpen(false);
      onApplied?.();
    } catch (e: any) {
      toast.error(e?.message || 'Save failed');
    } finally {
      setSavingNote(false);
    }
  };

  const runAiAnalyze = async () => {
    if (!user) return;
    const transcript = transcriptDraft.trim();
    if (!transcript) { toast.error('Transcript is empty'); return; }
    setAiAnalyzing(true);
    try {
      const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      const [{ data: presets }, { data: recentNotes }, { data: existingProcs }] = await Promise.all([
        supabase.from('presets').select('name').eq('type', 'fee').limit(50),
        supabase.from('patient_notes').select('body, created_at, source')
          .eq('patient_id', patientId).gte('created_at', since)
          .order('created_at', { ascending: false }).limit(20),
        supabase.from('procedure_records').select('id, procedure_name, status, tooth_numbers')
          .eq('patient_id', patientId).eq('is_deleted', false)
          .in('status', ['planned', 'in_progress'])
          .limit(50),
      ]);
      const knownProcedures = (presets || []).map((p) => p.name);
      const ledger_context = (recentNotes || [])
        .map((n) => `- [${n.source}] ${(n.body || '').slice(0, 140)}`)
        .join('\n')
        .slice(0, 2000);
      const existing: ProcedureRow[] = (existingProcs || []) as ProcedureRow[];
      const existing_procedures = existing.map((p) => ({
        name: p.procedure_name,
        status: p.status,
        teeth: p.tooth_numbers || [],
      }));

      const eData = await extractClinicalFromVoiceFn({
        data: {
          transcript,
          known_procedures: knownProcedures,
          ledger_context,
          existing_procedures,
          mode: 'unified',
          patient_id: patientId,
        },
      });
      const extracted = (eData?.extracted ?? {}) as ExtractedClinical & {
        execution?: { updates?: { match: string; status: 'in_progress' | 'completed'; completed_teeth?: string[]; materials_used?: string[]; notes?: string }[] };
      };

      const execUpdates: ExecutionUpdate[] = [];
      const rawUpdates = extracted.execution?.updates || [];
      for (const u of rawUpdates) {
        const target = pickProcedureMatch(existing, u.match, u.completed_teeth);
        if (!target) continue;
        execUpdates.push({
          procedure_id: target.id,
          procedure_name: target.procedure_name,
          current_status: target.status,
          proposed_status: u.status,
          completed_teeth: u.completed_teeth,
          materials_used: u.materials_used,
          notes: u.notes,
        });
      }

      const proposalShape: ClinicalProposal = {
        summary: extracted.summary,
        findings: extracted.findings,
        plan_name: extracted.plan_name,
        procedures: extracted.procedures,
        tooth_chart: extracted.tooth_chart,
        execution_updates: execUpdates.length ? execUpdates : undefined,
      };
      setProposal(proposalShape);
      setNoteDialogOpen(false);
      setDialogOpen(true);
      onExtracted?.({ ...extracted, execution_updates: execUpdates }, [], transcript);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'AI analysis failed');
    } finally {
      setAiAnalyzing(false);
    }
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  return (
    <>
    <Card className="p-2.5 bg-gradient-to-br from-primary/5 to-accent/5 border-primary/20">
      <div className="flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          {processing ? (
            <Loader2 className="h-4 w-4 text-primary animate-spin" />
          ) : recording ? (
            <Mic className="h-4 w-4 text-destructive animate-pulse" />
          ) : lastSummary ? (
            <CheckCircle2 className="h-4 w-4 text-success" />
          ) : (
            <Sparkles className="h-4 w-4 text-primary" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium">
            {processing ? 'Transcribing…' : recording ? `Recording  ${mm}:${ss}` : 'Voice note (optional)'}
          </p>
          <p className="text-[10px] text-muted-foreground truncate">
            {recording
              ? 'Speak freely — transcript goes to the reconciliation ledger.'
              : lastSummary || 'Record → edit transcript → save to ledger. AI analysis is opt-in.'}
          </p>
        </div>
        {!recording ? (
          <Button type="button" size="sm" onClick={start} disabled={processing} className="gap-1 h-7 text-[11px]">
            <Mic className="h-3.5 w-3.5" /> Record
          </Button>
        ) : (
          <Button type="button" size="sm" variant="destructive" onClick={stop} className="gap-1 h-7 text-[11px]">
            <Square className="h-3.5 w-3.5" /> Stop
          </Button>
        )}
      </div>
      {lastTranscript && !noteDialogOpen && (
        <div className="mt-2 border-t border-border/50 pt-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            className="text-[10px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
            onClick={() => { setTranscriptDraft(lastTranscript); setNoteDialogOpen(true); }}
          >
            Re-open last transcript
          </button>
          {proposal && (
            <button
              type="button"
              className="text-[10px] text-primary hover:underline inline-flex items-center gap-1"
              onClick={() => setDialogOpen(true)}
            >
              <Sparkles className="h-3 w-3" /> Review AI proposal
            </button>
          )}
        </div>
      )}
    </Card>

    {/* Voice-note review dialog — transcript first; AI + audio are opt-in */}
    <Dialog open={noteDialogOpen} onOpenChange={(o) => !savingNote && !aiAnalyzing && setNoteDialogOpen(o)}>
      {/* On a phone the review must never push Save off the screen: the dialog is
          capped to the visible height, the transcript area scrolls, and the
          buttons stay put at the bottom. */}
      <DialogContent className="max-w-lg w-[calc(100vw-1.5rem)] sm:w-full max-h-[90svh] flex flex-col gap-3 overflow-hidden">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base"><Mic className="h-4 w-4 text-primary" /> Review voice note</DialogTitle>
          <DialogDescription className="text-xs">
            Edit the transcript, decide whether to keep the audio, then save to the reconciliation ledger.
            AI analysis is optional — it only runs when you click <span className="font-medium">AI Analyze</span>.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3 flex-1 min-h-0 overflow-y-auto pr-1">
          <div className="space-y-1">
            <Label className="text-[11px]">Transcript</Label>
            <Textarea
              rows={6}
              value={transcriptDraft}
              onChange={(e) => setTranscriptDraft(e.target.value)}
              className="text-xs"
              placeholder="Edit transcript before saving…"
            />
            {rawTranscript && (
              <div className="rounded-md border border-border/60 bg-muted/40 p-2 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-medium text-muted-foreground">
                    Auto-corrected against your practice vocabulary
                    {corrections.length ? ` — ${corrections.length} fix${corrections.length > 1 ? 'es' : ''}` : ''}
                  </span>
                  <button
                    type="button"
                    className="text-[10px] text-primary hover:underline"
                    onClick={() => { setTranscriptDraft(rawTranscript); setCorrections([]); }}
                  >
                    Use original
                  </button>
                </div>
                {corrections.length > 0 && (
                  <ul className="text-[10px] text-muted-foreground space-y-0.5 max-h-24 overflow-y-auto">
                    {corrections.map((c, i) => (
                      <li key={i}>
                        <span className="line-through opacity-70">{c.from}</span> → <span className="text-foreground">{c.to}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          {audioUrl && (
            <div className="space-y-1">
              <Label className="text-[11px]">Audio</Label>
              <audio src={audioUrl} controls className="w-full h-9" />
              <div className="flex gap-3 pt-1">
                <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input
                    type="radio"
                    name="audio-save-mode"
                    checked={saveAudio === 'discard'}
                    onChange={() => setSaveAudio('discard')}
                    className="h-3.5 w-3.5"
                  />
                  Discard audio
                </label>
                <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input
                    type="radio"
                    name="audio-save-mode"
                    checked={saveAudio === 'save'}
                    onChange={() => setSaveAudio('save')}
                    className="h-3.5 w-3.5"
                  />
                  Save audio to assets &amp; ledger
                </label>
              </div>
            </div>
          )}

          <div className="space-y-1">
            <Label className="text-[11px]">Retention</Label>
            <Select value={retentionDays} onValueChange={(v) => setRetentionDays(v as typeof retentionDays)}>
              <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="keep">Keep forever (default)</SelectItem>
                <SelectItem value="180">Auto-delete after 180 days</SelectItem>
                <SelectItem value="90">Auto-delete after 90 days</SelectItem>
                <SelectItem value="30">Auto-delete after 30 days</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-[10px] text-muted-foreground">Auto-delete also removes the linked audio file.</p>
          </div>
        </div>

        <DialogFooter className="shrink-0 flex-col sm:flex-row gap-2 sm:gap-2 border-t border-border/60 pt-3 bg-background">
          <Button variant="ghost" size="sm" onClick={() => setNoteDialogOpen(false)} disabled={savingNote || aiAnalyzing} className="gap-1">
            <Trash2 className="h-3.5 w-3.5" /> Discard note
          </Button>
          <Button variant="secondary" size="sm" onClick={runAiAnalyze} disabled={savingNote || aiAnalyzing || !transcriptDraft.trim()} className="gap-1">
            {aiAnalyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {aiAnalyzing ? 'Analyzing…' : 'AI Analyze (opt-in)'}
          </Button>
          <Button size="sm" onClick={saveNote} disabled={savingNote || aiAnalyzing || !transcriptDraft.trim()} className="gap-1">
            {savingNote ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            Save note
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

      {proposal && (
        <ClinicalProposalDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          patientId={patientId}
          proposal={proposal}
          source="ai-voice"
          transcript={lastTranscript ?? undefined}
          onApplied={() => onApplied?.()}
        />
      )}
    </>
  );
}

/**
 * Best-effort fuzzy match of an AI-suggested procedure back to a real
 * procedure_records row. Prefer exact name match; then name-includes; then
 * tooth-overlap fallback. Returns null if no plausible match.
 */
function pickProcedureMatch(
  existing: ProcedureRow[],
  aiName: string,
  aiTeeth?: string[],
): ProcedureRow | null {
  if (!existing.length) return null;
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
  const target = norm(aiName);
  // Exact
  let hit = existing.find((p) => norm(p.procedure_name) === target);
  if (hit) return hit;
  // Includes
  hit = existing.find((p) => norm(p.procedure_name).includes(target) || target.includes(norm(p.procedure_name)));
  if (hit) return hit;
  // Tooth overlap
  if (aiTeeth?.length) {
    hit = existing.find((p) => (p.tooth_numbers || []).some((t) => aiTeeth.includes(t)));
    if (hit) return hit;
  }
  return null;
}
