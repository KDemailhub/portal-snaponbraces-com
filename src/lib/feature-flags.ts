/**
 * Feature flag helper (Bimodal Agentic — M1)
 * Reads from public.app_feature_flags. Cached in module scope
 * for the session; call refreshFlags() to bust the cache.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

let cache: Record<string, boolean> | null = null;
let inflight: Promise<Record<string, boolean>> | null = null;

async function load(): Promise<Record<string, boolean>> {
  const { data } = await supabase.from('app_feature_flags').select('name, enabled');
  const map: Record<string, boolean> = {};
  for (const row of data ?? []) map[row.name] = !!row.enabled;
  cache = map;
  return map;
}

export async function getFlags(): Promise<Record<string, boolean>> {
  if (cache) return cache;
  if (!inflight) inflight = load().finally(() => (inflight = null));
  return inflight;
}

export async function isEnabled(flag: string): Promise<boolean> {
  const flags = await getFlags();
  return !!flags[flag];
}

export function refreshFlags(): void {
  cache = null;
}

/**
 * React hook for reading a single feature flag.
 * Optimistically returns the cached value, then updates on resolve.
 */
export function useFeatureFlag(name: string): boolean {
  const [enabled, setEnabled] = useState<boolean>(() => !!cache?.[name]);
  useEffect(() => {
    let cancelled = false;
    isEnabled(name).then((v) => { if (!cancelled) setEnabled(v); });
    return () => { cancelled = true; };
  }, [name]);
  return enabled;
}
