/**
 * useVoiceIntent — Web Speech API wrapper for the IntentBar.
 * Streams transcription into a callback. Falls back gracefully when unsupported
 * (Safari/Firefox) — caller can offer the existing transcribe-audio edge fn instead.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

// Browser-vendor APIs accessed via cast to avoid clashing with DOM lib readonly declarations.

export interface UseVoiceIntent {
  supported: boolean;
  listening: boolean;
  start: () => void;
  stop: () => void;
}

export function useVoiceIntent(onTranscript: (text: string, isFinal: boolean) => void): UseVoiceIntent {
  const recRef = useRef<any>(null);
  const keepListeningRef = useRef(false);
  const callbackRef = useRef(onTranscript);
  const [listening, setListening] = useState(false);
  const supported =
    typeof window !== 'undefined' &&
    !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);

  useEffect(() => { callbackRef.current = onTranscript; }, [onTranscript]);
  useEffect(() => () => {
    keepListeningRef.current = false;
    try { recRef.current?.stop(); } catch { /* noop */ }
  }, []);

  const start = useCallback(() => {
    if (!supported) return;
    const Ctor = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    const rec = new Ctor();
    keepListeningRef.current = true;
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (e: any) => {
      let interim = '';
      let final = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t;
        else interim += t;
      }
      if (final) callbackRef.current(final.trim(), true);
      else if (interim) callbackRef.current(interim.trim(), false);
    };
    rec.onerror = (event: { error?: string }) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        keepListeningRef.current = false;
        setListening(false);
      }
    };
    rec.onend = () => {
      if (keepListeningRef.current) {
        try { rec.start(); return; } catch { /* browser ended the session */ }
      }
      setListening(false);
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  }, [supported]);

  const stop = useCallback(() => {
    keepListeningRef.current = false;
    try { recRef.current?.stop(); } catch { /* noop */ }
    setListening(false);
  }, []);

  return { supported, listening, start, stop };
}
