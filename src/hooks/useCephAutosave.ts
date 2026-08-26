/**
 * useCephAutosave — debounced server-side autosave for a ceph analysis row.
 *
 * Analysis state is server-side by design: nothing lives only in localStorage,
 * so leaving the tab or switching device resumes cleanly. Access is governed
 * entirely by the RLS policy on `ceph_analyses` (can_access_patient); this hook
 * makes no access decision of its own.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useConnectionState } from '@/hooks/useConnectionStatus';

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error' | 'offline';

export interface CephDraft {
  landmarks: Record<string, { x: number; y: number }>;
  calibration: { mmPerPx: number | null; knownMm: number | null };
  measurements: Record<string, number | null>;
  norm_pack: string;
  /** Free-form workspace document: clinic norms, layer prefs, VTO state. */
  tracing?: Record<string, unknown>;
}

export function useCephAutosave(analysisId: string | undefined, delay = 1200) {
  const [status, setStatus] = useState<SaveStatus>('idle');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<CephDraft | null>(null);
  const conn = useConnectionState();

  const flush = useCallback(async () => {
    if (!analysisId || !pending.current) return;
    const draft = pending.current;
    pending.current = null;
    setStatus('saving');
    const { error } = await supabase
      .from('ceph_analyses')
      .update({
        landmarks: draft.landmarks,
        calibration: draft.calibration,
        measurements: draft.measurements,
        norm_pack: draft.norm_pack,
        tracing: draft.tracing ?? {},
      } as never)
      .eq('id', analysisId);
    if (error) { setStatus('error'); return; }
    setSavedAt(new Date());
    setStatus('saved');
  }, [analysisId]);

  const queue = useCallback((draft: CephDraft) => {
    pending.current = draft;
    if (conn === 'offline') { setStatus('offline'); return; }
    setStatus('pending');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void flush(); }, delay);
  }, [conn, delay, flush]);

  // Retry a queued draft as soon as the connection is back.
  useEffect(() => {
    if (conn !== 'offline' && pending.current) {
      setStatus('pending');
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => { void flush(); }, 200);
    }
  }, [conn, flush]);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  return { status, savedAt, queue, flush };
}
