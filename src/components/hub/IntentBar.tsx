/**
 * IntentBar — central voice + text entry point for the Fluidic Command Hub.
 * Submits utterances to the `classify-intent` edge function (Flash, debounced).
 * Visual states: idle / listening / thinking / confirmed via PulseIndicator.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Sparkles } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { PulseIndicator } from '@/components/agentic/PulseIndicator';
import { supabase } from '@/integrations/supabase/client';
import { useServerFn } from '@tanstack/react-start';
import { classifyIntent } from '@/lib/classify-intent.functions';
import { useVoiceIntent } from '@/hooks/useVoiceIntent';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { HubLiveSearch, type HubSearchPick } from '@/components/hub/HubLiveSearch';
import { useNavigate } from '@/lib/router-compat';
import { parseIntent } from '@/lib/intent-parser';

export interface ClassifiedIntent {
  intent: string;
  entities: Record<string, unknown>;
  missing_fields: string[];
  confidence: number;
  conflict_hint?: string;
  role_context?: string;
}

interface Props {
  role?: string | null;
  onClassified: (result: ClassifiedIntent, utterance: string) => void;
  onPickEntity?: (pick: HubSearchPick) => void;
  /** Optional pinned-patient context — drives next-step suggestions in HubLiveSearch. */
  patientContext?: { id: string; name: string } | null;
  className?: string;
}

export function IntentBar({ role, onClassified, onPickEntity, patientContext, className }: Props) {
  const callClassifyIntent = useServerFn(classifyIntent);
  const [text, setText] = useState('');
  const [thinking, setThinking] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const debounceRef = useRef<number | null>(null);

  const submit = useCallback(async (utterance: string) => {
    if (!utterance.trim() || thinking) return;

    // 1) Local deterministic parser — runs in <1ms, zero AI cost.
    const local = parseIntent(utterance);
    if (local && local.confidence >= 0.6) {
      onClassified({ ...local, role_context: role ?? undefined }, utterance);
      setText('');
      return;
    }

    // 2) Fallback to AI gateway only when local parser can't decide.
    setThinking(true);
    try {
      const data = await callClassifyIntent({
        data: { utterance, role: role ?? undefined },
      });
      onClassified(data as ClassifiedIntent, utterance);
      setText('');
    } catch (e: any) {
      toast.error(e?.message || 'Sorry, we could not understand that. Please try again.');
    } finally {
      setThinking(false);
    }
  }, [role, onClassified, thinking]);

  const voice = useVoiceIntent((transcript, isFinal) => {
    setText(transcript);
    if (isFinal) submit(transcript);
  });

  // Keyboard shortcut: "/" focuses, "Esc" blurs
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inField = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (e.key === '/' && !inField) {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'Escape' && target === inputRef.current) {
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Cost-control: NO auto-classify. AI runs only on Enter / Send / voice "final".
  // Local cross-app search (CommandPalette ⌘K) handles instant lookups.
  const handleChange = (v: string) => {
    setText(v);
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
  };

  const state: 'idle' | 'listening' | 'thinking' = thinking ? 'thinking' : voice.listening ? 'listening' : 'idle';

  const navigate = useNavigate();
  const handlePick = (p: HubSearchPick) => {
    if (onPickEntity) { onPickEntity(p); setText(''); return; }
    // Sensible defaults if no parent handler — match real route names (singular).
    if (p.type === 'patient') navigate(`/patient/${p.id}`);
    else if (p.type === 'invoice') navigate(`/billing/${p.id}`);
    else if (p.type === 'case') navigate(`/case-submission/${p.id}`);
    else if (p.patient_id) navigate(`/patient/${p.patient_id}`);
    setText('');
  };

  return (
    <div className={cn('w-full max-w-2xl mx-auto', className)}>
      <div className="relative flex items-center gap-2 rounded-2xl border bg-card/80 backdrop-blur-xl px-3 py-2 shadow-lg">
        <Sparkles className="h-5 w-5 text-primary shrink-0" aria-hidden />
        <Input
          ref={inputRef}
          value={text}
          onChange={(e) => handleChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && text.trim().endsWith('?')) {
              e.preventDefault();
              submit(text.replace(/\?\s*$/, ''));
            } else if (e.key === 'Enter' && text.trim().length < 2) {
              e.preventDefault();
              submit(text);
            }
            // For 2+ chars without trailing '?', HubLiveSearch's keydown handler
            // intercepts Enter to open the active result.
          }}
          placeholder='Search patients, invoices… or end with "?" to ask AI   ( press / )'
          className="border-0 bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0 text-base"
          aria-label="Intent bar"
        />
        {state !== 'idle' && (
          <PulseIndicator
            severity={state === 'thinking' ? 'warning' : 'info'}
            label={state === 'thinking' ? 'Thinking' : 'Listening'}
          />
        )}
        {voice.supported && (
          <Button
            variant={voice.listening ? 'default' : 'ghost'}
            size="icon"
            onClick={() => (voice.listening ? voice.stop() : voice.start())}
            aria-label={voice.listening ? 'Stop voice input' : 'Start voice input'}
          >
            {voice.listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </Button>
        )}
        <Button size="icon" onClick={() => submit(text)} disabled={!text.trim() || thinking} aria-label="Ask AI">
          <Send className="h-4 w-4" />
        </Button>
        <HubLiveSearch query={text} open={!thinking} onPick={handlePick} patientContext={patientContext} />
      </div>
    </div>
  );
}
