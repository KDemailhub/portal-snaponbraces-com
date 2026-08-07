import { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Mic, Square, Loader2, Sparkles, Save, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { useServerFn } from '@tanstack/react-start';
import { transcribeAudio } from '@/lib/transcribe-audio.functions';
import { extractCaseFromVoice } from '@/lib/extract-case-from-voice.functions';
import { toast } from 'sonner';

export interface ExtractedCase {
  patient_name?: string;
  patient_age?: number;
  patient_sex?: string;
  request_type?: string;
  chief_complaint?: string;
  notes?: string;
  clinic_name?: string;
  doctor_name?: string;
  items?: { name: string; qty?: number }[];
}

interface Props {
  onExtracted: (data: ExtractedCase) => void;
  knownRequestTypes?: string[];
}

export default function VoiceCaseCapture({ onExtracted, knownRequestTypes }: Props) {
  const transcribeAudioFn = useServerFn(transcribeAudio);
  const extractCaseFromVoiceFn = useServerFn(extractCaseFromVoice);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [transcriptDraft, setTranscriptDraft] = useState('');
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
      tickTimer.current = setInterval(() => setSeconds(s => s + 1), 1000);
    } catch (e) {
      console.error(e);
      toast.error('Microphone access denied');
    }
  };

  const stop = () => {
    recorder.current?.stop();
    stream.current?.getTracks().forEach(t => t.stop());
    if (tickTimer.current) clearInterval(tickTimer.current);
    setRecording(false);
  };

  const handleStop = async () => {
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

      // Step 1: transcribe only. AI extraction is opt-in via the review dialog.
      const transcribeData = await transcribeAudioFn({ data: { audio_base64: base64, mime_type: 'audio/webm' } });
      const transcript = transcribeData?.transcription || '';
      if (!transcript) { toast.error('No speech detected'); return; }
      setTranscriptDraft(transcript);
      setReviewOpen(true);
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to transcribe voice');
    } finally {
      setProcessing(false);
    }
  };

  const runExtract = async () => {
    const transcript = transcriptDraft.trim();
    if (!transcript) { toast.error('Transcript is empty'); return; }
    setAnalyzing(true);
    try {
      const data = await extractCaseFromVoiceFn({ data: { transcript, request_type_options: knownRequestTypes || [] } });
      onExtracted((data?.extracted as ExtractedCase) || {});
      toast.success('Form filled from voice — review and submit', { icon: <Sparkles className="h-4 w-4" /> });
      setReviewOpen(false);
    } catch (e: any) {
      toast.error(e?.message || 'AI extraction failed');
    } finally {
      setAnalyzing(false);
    }
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  return (
    <>
    <Card className="p-3 bg-gradient-to-br from-primary/5 to-accent/5 border-primary/20">
      <div className="flex items-center gap-3">
        <div className="h-10 w-10 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
          {processing ? (
            <Loader2 className="h-5 w-5 text-primary animate-spin" />
          ) : recording ? (
            <Mic className="h-5 w-5 text-destructive animate-pulse" />
          ) : (
            <Sparkles className="h-5 w-5 text-primary" />
          )}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium">
            {processing ? 'Transcribing…' : recording ? `Recording  ${mm}:${ss}` : 'Voice-to-case'}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {recording ? 'Speak: patient name, age, complaint, request type, items' : 'Speak the case details — review transcript, then optionally let AI fill the form'}
          </p>
        </div>
        {!recording ? (
          <Button type="button" size="sm" onClick={start} disabled={processing} className="gap-2">
            <Mic className="h-4 w-4" /> Record
          </Button>
        ) : (
          <Button type="button" size="sm" variant="destructive" onClick={stop} className="gap-2">
            <Square className="h-4 w-4" /> Stop
          </Button>
        )}
      </div>
    </Card>

    <Dialog open={reviewOpen} onOpenChange={(o) => !analyzing && setReviewOpen(o)}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base"><Mic className="h-4 w-4 text-primary" /> Review transcript</DialogTitle>
          <DialogDescription className="text-xs">
            AI extraction is opt-in. Click <span className="font-medium">AI fill form</span> only if you want the case fields auto-populated.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label className="text-[11px]">Transcript</Label>
          <Textarea rows={6} value={transcriptDraft} onChange={(e) => setTranscriptDraft(e.target.value)} className="text-xs" />
        </div>
        <DialogFooter className="flex-col sm:flex-row gap-2">
          <Button variant="ghost" size="sm" onClick={() => setReviewOpen(false)} disabled={analyzing} className="gap-1">
            <Trash2 className="h-3.5 w-3.5" /> Discard
          </Button>
          <Button size="sm" onClick={runExtract} disabled={analyzing || !transcriptDraft.trim()} className="gap-1">
            {analyzing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {analyzing ? 'Filling…' : 'AI fill form (opt-in)'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
