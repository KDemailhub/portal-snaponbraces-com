import { useState, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Card } from '@/components/ui/card';
import { Mic, Square, Loader2, Check, X, Brain } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '@/integrations/supabase/client';

interface AudioRecorderProps {
  onRecorded: (blob: Blob, transcription: string) => void;
  onAIAnalysis?: (analysis: { subjective?: string; objective?: string; assessment?: string; plan?: string; icd10_codes?: { code: string; description: string }[] }) => void;
}

// Extend Window for webkitSpeechRecognition
declare global {
  interface Window {
    webkitSpeechRecognition: any;
    SpeechRecognition: any;
  }
}

export default function AudioRecorder({ onRecorded, onAIAnalysis }: AudioRecorderProps) {
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [transcription, setTranscription] = useState('');
  const [showApproval, setShowApproval] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<any>(null);

  // Use Web Speech API for real-time transcription
  const startSpeechRecognition = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) return;
    
    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';
    
    let finalTranscript = '';
    
    recognition.onresult = (event: any) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript + ' ';
        } else {
          interim += event.results[i][0].transcript;
        }
      }
      setLiveTranscript(finalTranscript + interim);
    };
    
    recognition.onerror = () => { /* continue with server-side fallback */ };
    recognitionRef.current = recognition;
    
    try { recognition.start(); } catch { /* ignore */ }
  };

  const stopSpeechRecognition = () => {
    try { recognitionRef.current?.stop(); } catch { /* ignore */ }
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream, { mimeType: 'audio/webm' });
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];
      setLiveTranscript('');

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        stopSpeechRecognition();
        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
        
        // If Web Speech API got a transcript, use it; otherwise try server
        if (liveTranscript.trim()) {
          setTranscription(liveTranscript.trim());
          setShowApproval(true);
        } else {
          await transcribeAudio(blob);
        }
      };

      mediaRecorder.start();
      startSpeechRecognition();
      setRecording(true);
    } catch (err) {
      toast.error('Microphone access denied');
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const transcribeAudio = async (blob: Blob) => {
    setTranscribing(true);
    try {
      const buffer = await blob.arrayBuffer();
      const base64 = btoa(
        new Uint8Array(buffer).reduce((data, byte) => data + String.fromCharCode(byte), '')
      );

    const { data, error } = await supabase.functions.invoke('transcribe-audio', {
        body: { audio_base64: base64, mime_type: blob.type },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setTranscription(data.transcription || '');
      // If we got structured SOAP data, auto-apply it
      if (data?.soap && onAIAnalysis) {
        const soap = data.soap;
        const analysis: any = {};
        if (soap.subjective) analysis.subjective = soap.subjective;
        if (soap.objective) analysis.objective = soap.objective;
        if (soap.assessment) analysis.assessment = soap.assessment;
        if (soap.plan_text) analysis.plan = soap.plan_text;
        if (data.icd10_codes?.length) analysis.icd10_codes = data.icd10_codes;
        if (Object.keys(analysis).length > 0) {
          onAIAnalysis(analysis);
        }
      }
      setShowApproval(true);
    } catch (err) {
      console.error('Transcription error:', err);
      toast.error('Transcription failed. You can still add the audio with manual notes.');
      setTranscription('');
      setShowApproval(true);
    }
    setTranscribing(false);
  };

  const approveTranscription = () => {
    if (audioBlob) {
      onRecorded(audioBlob, transcription);
      resetState();
      toast.success('Audio note added!');
    }
  };

  const analyzeWithAI = async () => {
    if (!transcription.trim()) { toast.error('No transcription to analyze'); return; }
    setAiAnalyzing(true);
    try {
      const { data, error } = await supabase.functions.invoke('ai-clinical-notes', {
        body: { transcription: transcription.trim() },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success('AI analysis complete');
      onAIAnalysis?.(data);
    } catch (err: any) {
      toast.error(err.message || 'AI analysis failed');
    }
    setAiAnalyzing(false);
  };

  const resetState = () => {
    setAudioBlob(null);
    setAudioUrl(null);
    setTranscription('');
    setShowApproval(false);
    setLiveTranscript('');
  };

  if (showApproval) {
    return (
      <Card className="p-4 space-y-4 border-primary/30">
        <p className="text-sm font-medium">Review AI Transcription</p>
        <p className="text-[10px] text-muted-foreground">Edit the text below if needed before approving.</p>
        {audioUrl && <audio src={audioUrl} controls className="w-full" />}
        <Textarea
          value={transcription}
          onChange={e => setTranscription(e.target.value)}
          placeholder="Edit transcription or add notes manually..."
          rows={4}
          className="text-sm"
        />
        <div className="flex gap-2">
          <Button size="sm" onClick={approveTranscription} className="dental-gradient">
            <Check className="w-3 h-3 mr-1" /> Approve & Add
          </Button>
          {onAIAnalysis && (
            <Button size="sm" variant="secondary" onClick={analyzeWithAI} disabled={aiAnalyzing || !transcription.trim()}>
              {aiAnalyzing ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Brain className="w-3 h-3 mr-1" />}
              {aiAnalyzing ? 'Analyzing...' : 'AI Analyze'}
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={resetState}>
            <X className="w-3 h-3 mr-1" /> Discard
          </Button>
        </div>
      </Card>
    );
  }

  if (transcribing) {
    return (
      <Card className="p-8 flex flex-col items-center gap-3">
        <Loader2 className="w-6 h-6 animate-spin text-primary" />
        <p className="text-sm text-muted-foreground">Transcribing audio with AI...</p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4 p-6 rounded-lg border border-dashed border-border">
      {recording ? (
        <>
          <div className="w-16 h-16 rounded-full bg-destructive/10 flex items-center justify-center animate-pulse">
            <div className="w-4 h-4 rounded-full bg-destructive" />
          </div>
          <p className="text-sm text-muted-foreground">Recording...</p>
          {liveTranscript && (
            <p className="text-xs text-muted-foreground italic text-center max-w-sm">{liveTranscript}</p>
          )}
          <Button variant="destructive" size="sm" onClick={stopRecording}>
            <Square className="w-3 h-3 mr-1" /> Stop Recording
          </Button>
        </>
      ) : (
        <>
          <Button size="lg" variant="outline" onClick={startRecording} className="rounded-full w-16 h-16">
            <Mic className="w-6 h-6" />
          </Button>
          <p className="text-sm text-muted-foreground">Click to record audio notes</p>
          <p className="text-xs text-muted-foreground">Real-time speech-to-text with AI formatting</p>
        </>
      )}
    </div>
  );
}
