import { useState, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Mic, Square, Loader2, Sparkles } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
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
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [seconds, setSeconds] = useState(0);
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

      // Step 1: transcribe
      const { data: transcribeData, error: tErr } = await supabase.functions.invoke('transcribe-audio', {
        body: { audio_base64: base64, mime_type: 'audio/webm' },
      });
      if (tErr) throw tErr;
      const transcript = transcribeData?.transcription || '';
      if (!transcript) { toast.error('No speech detected'); return; }

      // Step 2: extract structured fields
      const { data: extractData, error: eErr } = await supabase.functions.invoke('extract-case-from-voice', {
        body: { transcript, request_type_options: knownRequestTypes || [] },
      });
      if (eErr) throw eErr;

      const extracted = extractData?.extracted || {};
      onExtracted(extracted);
      toast.success('Form filled from voice — review and submit', { icon: <Sparkles className="h-4 w-4" /> });
    } catch (e: any) {
      console.error(e);
      toast.error(e?.message || 'Failed to process voice');
    } finally {
      setProcessing(false);
    }
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  return (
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
            {processing ? 'Transcribing & filling form…' : recording ? `Recording  ${mm}:${ss}` : 'Voice-to-case'}
          </p>
          <p className="text-xs text-muted-foreground truncate">
            {recording ? 'Speak: patient name, age, complaint, request type, items' : 'Speak the case details — AI will fill the form'}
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
  );
}
