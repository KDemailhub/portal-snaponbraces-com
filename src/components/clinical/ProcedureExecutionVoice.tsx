/**
 * ProcedureExecutionVoice — record once, AI proposes status updates for the
 * patient's existing procedure_records. Confirm-diff per update; nothing
 * writes silently. Feeds one ledger entry per applied update.
 */
import { useState, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Mic, Square, Loader2, Sparkles, CheckCircle2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { transcribeAudio } from '@/lib/transcribe-audio.functions';
import { extractClinicalFromVoice } from '@/lib/extract-clinical-from-voice.functions';
import { useAuth } from '@/hooks/useAuth';
import { useEffectiveUser } from '@/hooks/useEffectiveUser';
import { toast } from 'sonner';

interface ExecUpdate {
  match: string;
  status?: 'in_progress' | 'completed';
  completed_teeth?: string[];
  materials_used?: string[];
  notes?: string;
}
interface ProcRow { id: string; procedure_name: string; tooth_numbers: string[]; status: string; }

interface Props { patientId: string; onApplied?: () => void; }

export default function ProcedureExecutionVoice({ patientId, onApplied }: Props) {
  const { user } = useAuth();
  const { effectiveUserId } = useEffectiveUser();
  const transcribeAudioFn = useServerFn(transcribeAudio);
  const extractClinicalFromVoiceFn = useServerFn(extractClinicalFromVoice);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [updates, setUpdates] = useState<(ExecUpdate & { matchedId?: string })[]>([]);
  const [picks, setPicks] = useState<Record<number, boolean>>({});
  const [dialogOpen, setDialogOpen] = useState(false);
  const [applying, setApplying] = useState(false);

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
      tickTimer.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch {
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
      for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
      const base64 = btoa(binary);

      const tData = await transcribeAudioFn({ data: { audio_base64: base64, mime_type: 'audio/webm', patient_id: patientId, module_tag: 'clinical' } });
      const tr = tData?.transcription || '';
      if (!tr) { toast.error('No speech detected'); return; }
      setTranscript(tr);

      // Pull this patient's open procedure records as the "known" list
      const { data: procs } = await supabase.from('procedure_records')
        .select('id, procedure_name, tooth_numbers, status')
        .eq('patient_id', patientId).eq('is_deleted', false)
        .in('status', ['planned', 'in_progress']);
      const procList = (procs ?? []) as ProcRow[];

      const eData = await extractClinicalFromVoiceFn({
        data: { transcript: tr, known_procedures: procList.map((p) => p.procedure_name), mode: 'execution', patient_id: patientId },
      });
      const proposed = ((eData?.extracted as { updates?: ExecUpdate[] } | undefined)?.updates ?? []) as ExecUpdate[];
      // Match each update to a procedure_record id
      const enriched = proposed.map((u) => {
        const matched = procList.find((p) => p.procedure_name.toLowerCase() === u.match.toLowerCase())
          ?? procList.find((p) => p.procedure_name.toLowerCase().includes(u.match.toLowerCase())
            || u.match.toLowerCase().includes(p.procedure_name.toLowerCase()));
        return { ...u, matchedId: matched?.id };
      });
      setUpdates(enriched);
      const initial: Record<number, boolean> = {};
      enriched.forEach((_, i) => { initial[i] = false; });
      setPicks(initial);
      setDialogOpen(true);
    } catch (e: any) {
      toast.error(e?.message || 'Failed to process voice note');
    } finally { setProcessing(false); }
  };

  const apply = async () => {
    if (!user) return;
    const providerId = effectiveUserId || user.id;
    setApplying(true);
    let writes = 0;
    try {
      for (let i = 0; i < updates.length; i++) {
        if (!picks[i]) continue;
        const u = updates[i];
        if (!u.matchedId) continue;
        const patch: Record<string, unknown> = {};
        if (u.status === 'in_progress') {
          patch.status = 'in_progress';
          patch.start_time = new Date().toISOString();
          patch.provider_id = providerId;
        } else if (u.status === 'completed') {
          patch.status = 'completed';
          patch.end_time = new Date().toISOString();
          patch.completed_at = new Date().toISOString();
          patch.completed_by = providerId;
          patch.billing_status = 'unbilled';
        }
        if (u.notes) patch.notes = u.notes;
        await supabase.from('procedure_records').update(patch as never).eq('id', u.matchedId);
        await supabase.from('patient_notes').insert({
          patient_id: patientId,
          author_id: providerId,
          source: 'ai-voice',
          source_ref_id: u.matchedId,
          body: `Execution · ${u.match}${u.status ? ` → ${u.status}` : ''}${u.completed_teeth?.length ? ` · teeth ${u.completed_teeth.join(',')}` : ''}${u.materials_used?.length ? ` · materials ${u.materials_used.join(', ')}` : ''}${u.notes ? ` — ${u.notes}` : ''}`,
          tags: [],
        } as never);
        writes++;
      }
      toast.success(`Applied ${writes} update${writes === 1 ? '' : 's'}`);
      setDialogOpen(false);
      onApplied?.();
    } catch (e: any) {
      toast.error(e?.message || 'Apply failed');
    } finally { setApplying(false); }
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  const hasSelected = Object.values(picks).some(Boolean);

  return (
    <>
      <Card className="p-2.5 bg-gradient-to-br from-primary/5 to-accent/5 border-primary/20">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
            {processing ? <Loader2 className="h-4 w-4 text-primary animate-spin" />
              : recording ? <Mic className="h-4 w-4 text-destructive animate-pulse" />
              : transcript ? <CheckCircle2 className="h-4 w-4 text-success" />
              : <Sparkles className="h-4 w-4 text-primary" />}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-medium">
              {processing ? 'Transcribing & matching procedures…'
                : recording ? `Recording  ${mm}:${ss}`
                : 'Voice-to-execution'}
            </p>
            <p className="text-[10px] text-muted-foreground truncate">
              {recording ? 'Speak: which procedures started/completed, teeth, materials'
                : 'Dictate execution updates — AI proposes status changes for you to approve'}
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
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /> Execution updates — review &amp; apply</DialogTitle>
            <DialogDescription className="text-xs">Tick each update to apply it. Unmatched items can't be applied — adjust the procedure name or create the record first.</DialogDescription>
          </DialogHeader>
          <ScrollArea className="max-h-[60vh] pr-2">
            <div className="space-y-2 text-sm">
              {transcript && (
                <p className="text-[11px] text-muted-foreground bg-muted/40 rounded p-2 whitespace-pre-wrap">{transcript}</p>
              )}
              {updates.length === 0 && <p className="text-xs text-muted-foreground text-center py-4">No execution updates detected.</p>}
              {updates.map((u, i) => (
                <div key={i} className={`rounded-md border p-2 space-y-1 ${picks[i] ? 'bg-primary/5 border-primary/40' : 'bg-card'} ${!u.matchedId ? 'opacity-60' : ''}`}>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <Checkbox checked={!!picks[i]} disabled={!u.matchedId} onCheckedChange={() => setPicks((p) => ({ ...p, [i]: !p[i] }))} />
                    <span className="text-xs font-medium">{u.match}</span>
                    {u.status && <Badge variant="outline" className="text-[9px]">{u.status}</Badge>}
                    {!u.matchedId && <Badge variant="destructive" className="text-[9px]">unmatched</Badge>}
                  </label>
                  <div className="pl-6 text-[11px] text-muted-foreground">
                    {u.completed_teeth?.length ? <p>Teeth: {u.completed_teeth.join(', ')}</p> : null}
                    {u.materials_used?.length ? <p>Materials: {u.materials_used.join(', ')}</p> : null}
                    {u.notes ? <p>{u.notes}</p> : null}
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDialogOpen(false)} disabled={applying}>Cancel</Button>
            <Button onClick={apply} disabled={applying || !hasSelected}>
              {applying && <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />} Apply selected
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
