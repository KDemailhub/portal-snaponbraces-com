import { supabase } from '@/integrations/supabase/client';

const MEDIA_SECTION_TYPES = new Set(['image', 'video', 'audio']);

/**
 * Check if a URL is a temporary blob URL or invalid for permanent storage.
 */
export const isTemporaryUrl = (url: string | null | undefined): boolean =>
  !url || url.startsWith('blob:') || !/^https?:\/\//i.test(url);

/**
 * Given a section from plan_sections, resolve its media URL:
 * 1. Use file_url if it's a valid permanent URL
 * 2. Fall back to data_json.storage_path if present
 * 3. Return null if no valid URL can be resolved
 */
export function resolveMediaUrl(section: {
  section_type: string;
  file_url: string | null;
  data_json: any;
}): string | null {
  if (!MEDIA_SECTION_TYPES.has(section.section_type)) return section.file_url;

  // 1. Valid permanent URL
  if (section.file_url && !isTemporaryUrl(section.file_url)) {
    return section.file_url;
  }

  // 2. Stored storage_path in data_json
  const storagePath = section.data_json?.storage_path;
  if (storagePath && typeof storagePath === 'string') {
    const { data } = supabase.storage.from('case-files').getPublicUrl(storagePath);
    return data.publicUrl;
  }

  return null;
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

  const ext = fileUrl.split('.').pop()?.toLowerCase() || '';
  const fileType = ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext) ? `image/${ext}`
    : ['mp4', 'mov', 'webm'].includes(ext) ? `video/${ext}`
    : ['mp3', 'wav', 'ogg', 'webm'].includes(ext) ? `audio/${ext}`
    : 'application/octet-stream';

  // Auto-generate context tags
  const autoTags = new Set<string>(tags || []);
  if (planName) autoTags.add(planName);
  if (sectionType) autoTags.add(sectionType);
  const tagArray = [...autoTags].filter(Boolean);

  // Upsert: check if asset with this media_key already exists
  const { data: existing } = await supabase
    .from('assets')
    .select('id')
    .eq('related_id', `media:${mediaKey}`)
    .maybeSingle();

  if (existing) {
    // Update URL if changed
    await supabase.from('assets').update({
      file_url: fileUrl,
      original_name: fileName || `${sectionType} — ${planName}`,
      is_deleted: false,
      tags: tagArray,
    } as any).eq('id', existing.id);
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
 * Soft-delete asset rows for media keys that are no longer in the plan.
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

  if (!existingAssets) return;

  const currentKeySet = new Set(currentMediaKeys.map(k => `media:${k}`));
  const toDelete = existingAssets.filter(a => a.related_id && !currentKeySet.has(a.related_id));

  if (toDelete.length > 0) {
    await supabase
      .from('assets')
      .update({ is_deleted: true })
      .in('id', toDelete.map(a => a.id));
  }
}
