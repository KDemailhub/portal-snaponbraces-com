/**
 * useQuickCaptures — list/create/update/archive/delete capture entries.
 * Per-user scoped via RLS; admins automatically see all rows.
 * Uses React Query + a realtime channel for live badge counts.
 */
import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';

export interface QuickCaptureAttachment {
  id: string;
  capture_id: string;
  file_url: string;
  file_name: string | null;
  file_type: string | null;
  file_size: number | null;
  created_at: string;
}

export interface QuickCapture {
  id: string;
  user_id: string;
  body_text: string | null;
  teeth: unknown;
  captured_at: string | null;
  suggested_patient_id: string | null;
  labels: string[];
  status: 'pending' | 'attached' | 'archived';
  attached_to: { type: string; id: string; label?: string } | null;
  is_deleted: boolean;
  created_at: string;
  updated_at: string;
  /** Optional human label for the capture session ("event"). */
  event_name: string | null;
  /** Auto-generated UUID linking captures saved together. */
  event_group_id: string | null;
  quick_capture_attachments?: QuickCaptureAttachment[];
}

export interface UseQuickCapturesOpts {
  status?: 'pending' | 'attached' | 'archived' | 'all';
  /** When true and current user is admin, list every user's rows. */
  allUsers?: boolean;
  userIdFilter?: string | null;
}

export function useQuickCaptures(opts: UseQuickCapturesOpts = {}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const status = opts.status ?? 'pending';
  const scope = opts.allUsers ? 'all' : 'me';

  const query = useQuery<QuickCapture[]>({
    queryKey: ['quick_captures', scope, status, opts.userIdFilter ?? null, user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      let q = supabase
        .from('quick_captures')
        .select('*, quick_capture_attachments(*)')
        .eq('is_deleted', false)
        .order('created_at', { ascending: false });
      if (status !== 'all') q = q.eq('status', status);
      if (!opts.allUsers && user) q = q.eq('user_id', user.id);
      if (opts.userIdFilter) q = q.eq('user_id', opts.userIdFilter);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as unknown as QuickCapture[];
    },
  });

  // Realtime: refresh on any change to capture rows.
  // Build channel + chain .on() calls BEFORE .subscribe() to avoid
  // "tried to add postgres_changes callback after subscribe()" runtime errors.
  // Gated behind a ref so React StrictMode / re-renders don't re-subscribe.
  const channelKeyRef = useRef<string | null>(null);
  // Unique per hook instance — multiple components can mount this hook on the
  // same screen without colliding on a shared subscribed channel (would throw
  // "cannot add postgres_changes callbacks ... after subscribe()").
  const instanceIdRef = useRef<string>(Math.random().toString(36).slice(2, 10));
  useEffect(() => {
    if (!user) return;
    const key = `qc:${user.id}:${instanceIdRef.current}`;
    if (channelKeyRef.current === key) return;
    channelKeyRef.current = key;

    const ch = supabase.channel(key);
    ch.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'quick_captures' },
      () => {
        qc.invalidateQueries({ queryKey: ['quick_captures'] });
        qc.invalidateQueries({ queryKey: ['quick_captures_count'] });
      },
    ).on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'quick_capture_attachments' },
      () => {
        qc.invalidateQueries({ queryKey: ['quick_captures'] });
      },
    ).subscribe();

    return () => {
      channelKeyRef.current = null;
      supabase.removeChannel(ch);
    };
  }, [user?.id, qc]);

  const createCapture = useMutation({
    mutationFn: async (input: Partial<QuickCapture>) => {
      if (!user) throw new Error('not authenticated');
      const payload: Record<string, unknown> = {
        user_id: user.id,
        body_text: input.body_text ?? null,
        teeth: (input.teeth as object) ?? [],
        captured_at: input.captured_at ?? null,
        suggested_patient_id: input.suggested_patient_id ?? null,
        labels: input.labels ?? [],
        status: 'pending',
        event_name: input.event_name ?? null,
      };
      if (input.event_group_id) payload.event_group_id = input.event_group_id;
      const { data, error } = await supabase
        .from('quick_captures')
        .insert(payload as never)
        .select('*')
        .single();
      if (error) throw error;
      return data as unknown as QuickCapture;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quick_captures'] }),
  });

  const updateCapture = useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<QuickCapture> }) => {
      const { data, error } = await supabase
        .from('quick_captures')
        .update(patch as never)
        .eq('id', id)
        .select('*')
        .single();
      if (error) throw error;
      return data as unknown as QuickCapture;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quick_captures'] }),
  });

  const archiveCapture = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('quick_captures')
        .update({ status: 'archived' } as never)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quick_captures'] }),
  });

  const restoreCapture = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('quick_captures')
        .update({ status: 'pending', is_deleted: false } as never)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quick_captures'] }),
  });

  const deleteCapture = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('quick_captures')
        .update({ is_deleted: true } as never)
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['quick_captures'] }),
  });

  return {
    captures: query.data ?? [],
    isLoading: query.isLoading,
    refetch: query.refetch,
    createCapture,
    updateCapture,
    archiveCapture,
    restoreCapture,
    deleteCapture,
  };
}

/** Lightweight count hook for sidebar badge — own pending only. */
export function usePendingCaptureCount() {
  return useCaptureStatusCount('pending');
}

/** Count of the current user's captures in one status (drives inbox tab badges). */
export function useCaptureStatusCount(status: 'pending' | 'attached' | 'archived') {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['quick_captures_count', status, user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      if (!user) return 0;
      const { count, error } = await supabase
        .from('quick_captures')
        .select('id', { count: 'exact', head: true })
        .eq('is_deleted', false)
        .eq('status', status)
        .eq('user_id', user.id);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

function LEGACY_usePendingCaptureCount() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['quick_captures_count', user?.id],
    enabled: !!user,
    staleTime: 30_000,
    queryFn: async () => {
      const { count } = await supabase
        .from('quick_captures')
        .select('*', { count: 'exact', head: true })
        .eq('user_id', user!.id)
        .eq('status', 'pending')
        .eq('is_deleted', false);
      return count ?? 0;
    },
  });
}
