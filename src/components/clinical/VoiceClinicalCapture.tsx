import { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Mic, Square, Loader2, Sparkles, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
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
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const [lastTranscript, setLastTranscript] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);
  const [proposal, setProposal] = useState<ClinicalProposal | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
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
      const buffer = await blob.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
      }
      const base64 = btoa(binary);

      // 1) transcribe
      const { data: tData, error: tErr } = await supabase.functions.invoke('transcribe-audio', {
        body: { audio_base64: base64, mime_type: 'audio/webm' },
      });
      if (tErr) throw tErr;
      const transcript = tData?.transcription || '';
      if (!transcript) { toast.error('No speech detected'); return; }

      // 2) load presets + recent ledger context + EXISTING procedures (for execution matching)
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

      // 3) one extractor call returns BOTH clinical proposal AND execution updates
      const { data: eData, error: eErr } = await supabase.functions.invoke('extract-clinical-from-voice', {
        body: {
          transcript,
          known_procedures: knownProcedures,
          ledger_context,
          existing_procedures,
          mode: 'unified',
        },
      });
      if (eErr) throw eErr;
      const extracted = (eData?.extracted ?? {}) as ExtractedClinical & {
        execution?: { updates?: { match: string; status: 'in_progress' | 'completed'; completed_teeth?: string[]; materials_used?: string[]; notes?: string }[] };
      };

      // 4) match execution updates back to actual procedure_records ids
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
      setLastSummary(extracted.summary || 'Voice captured — review below');
      setLastTranscript(transcript);
      setDialogOpen(true);
      onExtracted?.({ ...extracted, execution_updates: execUpdates }, [], transcript);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to process voice note');
    } finally {
      setProcessing(false);
    }
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  return (
    <Card className="p-2.5 bg-gradient-to-br from-primary/5 to-accent/5 border-primary/20">
      <div className="flex items-center gap-2.5">
        <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          {processing ? (
            <Loader2 className="h-4 w-4 text-primary animate-spin" />
          ) : recording ? (
            <Mic className="h-4 w-4 text-destructive animate-pulse" />
          ) : lastSummary ? (
            <CheckCircle2 className="h-4 w-4 text-green-600" />
          ) : (
            <Sparkles className="h-4 w-4 text-primary" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-medium">
            {processing ? 'Transcribing & extracting…' : recording ? `Recording  ${mm}:${ss}` : 'Voice-to-clinical'}
          </p>
          <p className="text-[10px] text-muted-foreground truncate">
            {recording
              ? 'Speak: findings, plan, or "16 composite done", "28 extracted"'
              : lastSummary || 'One recorder for findings · plan · execution. AI proposes, you approve.'}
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
      {lastTranscript && (
        <div className="mt-2 border-t border-border/50 pt-1.5 flex items-center justify-between gap-2">
          <button
            type="button"
            className="text-[10px] text-muted-foreground hover:text-foreground underline-offset-2 hover:underline"
            onClick={() => setShowTranscript((v) => !v)}
          >
            {showTranscript ? 'Hide transcript' : 'Show verbatim transcript'}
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
      {showTranscript && lastTranscript && (
        <p className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap text-[11px] leading-snug text-muted-foreground bg-background/60 rounded p-2 border border-border/40">
          {lastTranscript}
        </p>
      )}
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
    </Card>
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
