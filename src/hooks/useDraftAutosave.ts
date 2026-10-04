import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export type DraftStatus = 'idle' | 'saving' | 'saved' | 'error';

interface Options {
  enabled: boolean;
  caseId: string | null;
  userId: string | null;
  /** Function returning the current draft payload to persist */
  getPayload: () => Record<string, any>;
  /** Triggered when a fresh draft row is created — use to capture new id */
  onCreated?: (newId: string) => void;
  /** Debounce in ms */
  delay?: number;
}

/**
 * Auto-save case_requests as drafts (is_submitted=false).
 * Debounces writes; returns status + last saved timestamp.
 */
export function useDraftAutosave({ enabled, caseId, userId, getPayload, onCreated, delay = 2000 }: Options) {
  const [status, setStatus] = useState<DraftStatus>('idle');
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSerialized = useRef<string>('');
  const localCaseId = useRef<string | null>(caseId);

  useEffect(() => { localCaseId.current = caseId; }, [caseId]);

  // External trigger: caller invokes touch() to indicate change
  const scheduleSave = () => {
    if (!enabled || !userId) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const payload = getPayload();
      const serialized = JSON.stringify(payload);
      if (serialized === lastSerialized.current) return;

      // Skip empty drafts
      const hasContent = payload.patient_name || payload.notes || payload.request_type || (payload.attachments && payload.attachments.length);
      if (!hasContent) return;

      setStatus('saving');
      try {
        if (localCaseId.current) {
          // Only ever touch rows that are still drafts — a save that lands
          // after "Submit" must never pull a submitted request back to draft.
          const updateRow: any = { ...payload, is_deleted: false, updated_at: new Date().toISOString() };
          const { error } = await supabase
            .from('case_requests')
            .update(updateRow)
            .eq('id', localCaseId.current)
            .eq('is_submitted', false);
          if (error) throw error;
        } else {
          const insertRow: any = { ...payload, user_id: userId, status: 'draft', is_submitted: false, is_deleted: false, patient_name: payload.patient_name || 'Untitled draft' };
          const { data, error } = await supabase
            .from('case_requests')
            .insert(insertRow)
            .select('id')
            .single();
          if (error) throw error;
          if (data?.id) {
            localCaseId.current = data.id;
            onCreated?.(data.id);
          }
        }
        lastSerialized.current = serialized;
        setSavedAt(new Date());
        setStatus('saved');
      } catch (e) {
        console.error('Draft autosave failed:', e);
        setStatus('error');
      }
    }, delay);
  };

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  /** Drop any pending save — call before a real Save/Submit. */
  const cancel = () => { if (timer.current) { clearTimeout(timer.current); timer.current = null; } };

  return { status, savedAt, scheduleSave, cancel };
}
