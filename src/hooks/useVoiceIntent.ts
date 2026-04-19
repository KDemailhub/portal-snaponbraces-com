/**
 * useVoiceIntent — Web Speech API wrapper for the IntentBar.
 * Streams transcription into a callback. Falls back gracefully when unsupported
 * (Safari/Firefox) — caller can offer the existing transcribe-audio edge fn instead.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

type SpeechRecognition = any; // browser-vendor type
declare global {
  interface Window {
    SpeechRecognition?: SpeechRecognition;
    webkitSpeechRecognition?: SpeechRecognition;
  }
}

export interface UseVoiceIntent {
  supported: boolean;
  listening: boolean;
  start: () => void;
  stop: () => void;
}

export function useVoiceIntent(onTranscript: (text: string, isFinal: boolean) => void): UseVoiceIntent {
  const recRef = useRef<any>(null);
  const [listening, setListening] = useState(false);
  const supported =
    typeof window !== 'undefined' &&
    !!(window.SpeechRecognition || window.webkitSpeechRecognition);

  useEffect(() => () => { try { recRef.current?.stop(); } catch { /* noop */ } }, []);

  const start = useCallback(() => {
    if (!supported) return;
    const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new Ctor();
    rec.continuous = false;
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
      if (final) onTranscript(final.trim(), true);
      else if (interim) onTranscript(interim.trim(), false);
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      setListening(false);
    }
  }, [onTranscript, supported]);

  const stop = useCallback(() => {
    try { recRef.current?.stop(); } catch { /* noop */ }
    setListening(false);
  }, []);

  return { supported, listening, start, stop };
}
