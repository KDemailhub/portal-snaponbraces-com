/**
 * Deterministic thumbnail resolver for projects (patients) and case requests.
 *
 * Fallback chain (first non-empty wins):
 *   1. Asset with `is_thumbnail = true` (user-pinned)
 *   2. Asset tagged "Extraoral Frontal"
 *   3. Asset tagged "Lateral Cephalogram" / "Cephalometric"
 *   4. Asset tagged "Intraoral Frontal"
 *   5. Latest image asset on the entity
 *   6. null  -> caller should render initials
 */
import { supabase } from '@/integrations/supabase/client';
import { useQuery } from '@tanstack/react-query';
import { THUMBNAIL_FALLBACK_TAGS } from '@/lib/tag-presets';

const IMAGE_RX = /^image\//i;

type AssetRow = {
  id: string;
  case_id: string | null;
  file_url: string | null;
  file_type: string | null;
  tags: string[] | null;
  is_thumbnail: boolean | null;
  created_at: string;
};

function pick(rows: AssetRow[]): string | null {
  if (!rows.length) return null;
  const pinned = rows.find(r => r.is_thumbnail);
  if (pinned?.file_url) return pinned.file_url;
  for (const tag of THUMBNAIL_FALLBACK_TAGS) {
    const hit = rows.find(r => (r.tags || []).some(t => t.toLowerCase() === tag.toLowerCase()) && IMAGE_RX.test(r.file_type || ''));
    if (hit?.file_url) return hit.file_url;
  }
  const anyImg = rows.find(r => IMAGE_RX.test(r.file_type || ''));
  return anyImg?.file_url || null;
}

/** Batch-resolve thumbnails for many patient ids in a single round-trip. */
export async function resolveThumbnails(patientIds: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = {};
  const ids = [...new Set(patientIds.filter(Boolean))];
  if (ids.length === 0) return out;
  // 0. Explicit per-project override (admin pinned a custom thumbnail).
  const { data: pinnedRows } = await supabase
    .from('patients')
    .select('id, thumbnail_url')
    .in('id', ids);
  const pinnedMap: Record<string, string | null> = {};
  (pinnedRows || []).forEach((r: any) => { if (r?.thumbnail_url) pinnedMap[r.id] = r.thumbnail_url; });
  const { data, error } = await supabase
    .from('assets')
    .select('id, case_id, file_url, file_type, tags, is_thumbnail, created_at')
    .in('case_id', ids)
    .eq('is_deleted', false)
    .order('created_at', { ascending: false });
  if (error || !data) {
    ids.forEach(id => { out[id] = pinnedMap[id] ?? null; });
    return out;
  }
  const byCase: Record<string, AssetRow[]> = {};
  (data as any[]).forEach((r) => {
    if (!r.case_id) return;
    (byCase[r.case_id] ||= []).push(r as AssetRow);
  });
  ids.forEach(id => { out[id] = pinnedMap[id] ?? pick(byCase[id] || []); });
  return out;
}

/** React hook — batched per call. Pass a stable array of ids. */
export function useEntityThumbnails(patientIds: string[]) {
  const key = [...patientIds].filter(Boolean).sort().join(',');
  return useQuery({
    queryKey: ['entity-thumbnails', key],
    enabled: patientIds.length > 0,
    staleTime: 60_000,
    queryFn: () => resolveThumbnails(patientIds),
  });
}

/** Single entity convenience hook. */
export function useEntityThumbnail(patientId?: string | null) {
  const ids = patientId ? [patientId] : [];
  const q = useEntityThumbnails(ids);
  return { url: patientId ? (q.data?.[patientId] ?? null) : null, isLoading: q.isLoading };
}