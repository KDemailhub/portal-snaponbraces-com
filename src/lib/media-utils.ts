import { supabase } from '@/integrations/supabase/client';
import { getAssetUrl, extractCaseFilesPath } from '@/lib/asset-url';

const MEDIA_SECTION_TYPES = new Set(['image', 'video', 'audio', 'model_analysis', 'cephalometric', 'pdf_doc', 'html_doc', 'file', 'form']);

/**
 * Check if a URL is a temporary blob URL or invalid for permanent storage.
 */
export const isTemporaryUrl = (url: string | null | undefined): boolean =>
  !url || url.startsWith('blob:');

/**
 * Given a section from plan_sections, resolve its media into a usable URL.
 *
 * The `case-files` bucket is private; this returns the storage path or a
 * legacy public URL (which `getAssetUrl` will then re-sign on the client).
 * Use `resolveMediaUrlSigned` to get a ready-to-render signed URL.
 */
export function resolveMediaUrl(section: {
  section_type: string;
  file_url: string | null;
  data_json: any;
}): string | null {
  if (!MEDIA_SECTION_TYPES.has(section.section_type)) return section.file_url;

  // If the caller (e.g. get-shared-report edge fn) has already resolved this
  // section to a fresh signed URL and placed it in `file_url`, prefer it —
  // otherwise we'd hand a bare storage_path to <video>/<img> in public share
  // mode where the client has no auth to sign it itself.
  if (
    section.file_url &&
    /^https?:\/\//i.test(section.file_url) &&
    !isTemporaryUrl(section.file_url) &&
    /[?&](token|X-Amz-Signature)=/.test(section.file_url)
  ) {
    return section.file_url;
  }

  // Prefer storage_path — stable identity, signed on demand
  const storagePath = section.data_json?.storage_path;
  if (storagePath && typeof storagePath === 'string') return storagePath;
  const valueStoragePath = section.data_json?.value?.storage_path || section.data_json?.value?.path || section.data_json?.element?.storage_path;
  if (valueStoragePath && typeof valueStoragePath === 'string') return valueStoragePath;

  // Fallback: legacy public URL — return it; getAssetUrl can extract & re-sign.
  if (section.file_url && !isTemporaryUrl(section.file_url)) {
    return extractCaseFilesPath(section.file_url) || section.file_url;
  }
  const valueUrl = typeof section.data_json?.value === 'string'
    ? section.data_json.value
    : section.data_json?.value?.url || section.data_json?.value?.file_url;
  if (typeof valueUrl === 'string' && !isTemporaryUrl(valueUrl)) return extractCaseFilesPath(valueUrl) || valueUrl;

  return null;
}

/** Async variant — returns a fresh signed URL ready for an <img>/<video>. */
export async function resolveMediaUrlSigned(section: {
  section_type: string;
  file_url: string | null;
  data_json: any;
}): Promise<string | null> {
  const ref = resolveMediaUrl(section);
  if (!ref) return null;
  return getAssetUrl(ref);
}

/**
 * Generate a stable, unique storage path for a media section.
 * Uses a media_key (UUID) stored in data_json to ensure identity stability.
 */
export function getStableStoragePath(
  userId: string,
  planId: string,
  sectionType: string,
  mediaKey: string,
  fileName: string,
): string {
  const ext = fileName.split('.').pop() || 'bin';
  return `${userId}/${planId}/${sectionType}_${mediaKey}.${ext}`;
}

/**
 * Ensure a section has a stable media_key in its data_json.
 * Returns the updated data_json with media_key.
 */
export function ensureMediaKey(dataJson: any): { data_json: any; media_key: string } {
  const existing = dataJson?.media_key;
  if (existing && typeof existing === 'string') {
    return { data_json: dataJson, media_key: existing };
  }
  const media_key = crypto.randomUUID();
  return {
    data_json: { ...(dataJson || {}), media_key },
    media_key,
  };
}

/**
 * Mirror a plan section's media into the assets table.
 * Uses media_key as related_id for deduplication.
 */
export async function syncMediaToAssets(params: {
  fileUrl: string;
  fileName: string;
  sectionType: string;
  mediaKey: string;
  planId: string;
  patientId: string;
  planName: string;
  tags?: string[];
}) {
  const { fileUrl, fileName, sectionType, mediaKey, planId, patientId, planName, tags } = params;
  if (isTemporaryUrl(fileUrl)) return;

  const ext = fileUrl.split('?')[0].split('#')[0].split('.').pop()?.toLowerCase() || '';
  const fileType = sectionType === 'image' ? (ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : ext === 'gif' ? 'image/gif' : 'image/jpeg')
    : sectionType === 'video' ? (ext === 'webm' ? 'video/webm' : ext === 'mov' ? 'video/quicktime' : 'video/mp4')
    : sectionType === 'audio' ? (ext === 'wav' ? 'audio/wav' : ext === 'ogg' ? 'audio/ogg' : 'audio/mpeg')
    : sectionType === 'model_analysis' || sectionType === 'pdf_doc' || ext === 'pdf' ? 'application/pdf'
    : sectionType === 'cephalometric' || sectionType === 'html_doc' || ext === 'html' || ext === 'htm' ? 'text/html'
    : ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext) ? `image/${ext === 'jpg' ? 'jpeg' : ext}`
    : ['mp4', 'mov', 'webm'].includes(ext) ? (ext === 'mov' ? 'video/quicktime' : `video/${ext}`)
    : ['mp3', 'wav', 'ogg'].includes(ext) ? (ext === 'mp3' ? 'audio/mpeg' : `audio/${ext}`)
    : 'application/octet-stream';

  // Auto-generate context tags
  const autoTags = new Set<string>(tags || []);
  if (planName) autoTags.add(planName);
  if (sectionType) autoTags.add(sectionType);
  const tagArray = [...autoTags].filter(Boolean);

  // Upsert: check if asset with this media_key already exists. If not, reuse
  // the just-uploaded generic asset row for this same URL when possible so the
  // project asset list is not cluttered with duplicates.
  const { data: existing } = await supabase
    .from('assets')
    .select('id, tags')
    .eq('related_id', `media:${mediaKey}`)
    .maybeSingle();

  let targetId = existing?.id as string | undefined;
  let existingTags = Array.isArray((existing as any)?.tags) ? (existing as any).tags as string[] : [];
  if (!targetId) {
    const { data: urlMatch } = await supabase
      .from('assets')
      .select('id, case_id, tags')
      .eq('file_url', fileUrl)
      .eq('is_deleted', false)
      .or(`case_id.is.null,case_id.eq.${patientId}`)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    targetId = urlMatch?.id as string | undefined;
    existingTags = Array.isArray((urlMatch as any)?.tags) ? (urlMatch as any).tags as string[] : [];
  }

  if (targetId) {
    // Update URL/type if changed. Older uploads could leave video plan assets
    // as application/octet-stream, which made asset grids show only a file card.
    await supabase.from('assets').update({
      file_url: fileUrl,
      file_type: fileType,
      case_id: patientId,
      related_id: `media:${mediaKey}`,
      original_name: fileName || `${sectionType} — ${planName}`,
      is_deleted: false,
      tags: [...new Set([...existingTags, ...tagArray])],
    } as any).eq('id', targetId);
  } else {
    await supabase.from('assets').insert({
      file_url: fileUrl,
      file_type: fileType,
      category: 'Plan Section',
      original_name: fileName || `${sectionType} — ${planName}`,
      case_id: patientId,
      related_id: `media:${mediaKey}`,
      is_deleted: false,
      tags: tagArray,
    } as any);
  }
}

/**
 * Soft-delete asset rows for media keys that are no longer in ANY of the
 * patient's plans. Previously this scoped only by the current plan's keys,
 * which meant saving plan B nuked plan A's media. We now collect media keys
 * across every plan_section for the patient before deciding what to drop.
 */
export async function softDeleteRemovedMedia(
  currentMediaKeys: string[],
  patientId: string,
) {
  // Get all media assets for this patient
  const { data: existingAssets } = await supabase
    .from('assets')
    .select('id, related_id')
    .eq('case_id', patientId)
    .eq('is_deleted', false)
    .like('related_id', 'media:%');

  if (!existingAssets || existingAssets.length === 0) return;

  // Pull every media_key currently referenced by any plan section for this patient.
  const { data: phases } = await supabase
    .from('phases')
    .select('id')
    .eq('patient_id', patientId);
  const phaseIds = (phases ?? []).map((p) => p.id);
  const { data: plans } = phaseIds.length
    ? await supabase.from('treatment_plans').select('id').in('phase_id', phaseIds)
    : { data: [] as { id: string }[] };
  const planIds = (plans ?? []).map((p) => p.id);

  const liveKeys = new Set(currentMediaKeys);
  if (planIds.length > 0) {
    const { data: sections } = await supabase
      .from('plan_sections')
      .select('data_json')
      .in('plan_id', planIds);
    for (const s of sections ?? []) {
      const k = (s as any)?.data_json?.media_key;
      if (k && typeof k === 'string') liveKeys.add(k);
    }
  }

  const liveRefs = new Set(Array.from(liveKeys).map((k) => `media:${k}`));
  const toDelete = existingAssets.filter((a) => a.related_id && !liveRefs.has(a.related_id));

  if (toDelete.length > 0) {
    await supabase
      .from('assets')
      .update({ is_deleted: true })
      .in('id', toDelete.map((a) => a.id));
  }
}
