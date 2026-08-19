/**
 * assets.ts — unified asset upload + linking service.
 *
 * Goal: one physical file = one row in `assets` (deduped by SHA-256),
 * with N rows in `asset_links` for every context it appears in
 * (message, plan section, patient, invoice, progress photo, capture, …).
 *
 * Existing surfaces that already write their own domain rows (e.g.
 * `plan_sections`, `quick_capture_attachments`, `aligner_progress_photos`)
 * can call `uploadAsset` to get a deduped storage path + asset_id, then
 * call `linkAssetTo` to register the relationship. The domain row keeps
 * its existing FK shape — no migration needed at the call site.
 */
import { supabase } from '@/integrations/supabase/client';
import { assertUpload } from '@/lib/upload-limits';
import { uploadFile } from '@/lib/resumable-upload';

export type AssetContextType =
  | 'message' | 'plan' | 'patient' | 'invoice'
  | 'case_request' | 'progress' | 'capture' | 'tool' | 'generic';

export interface UploadedAsset {
  asset_id: string;
  storage_path: string;
  file_url: string;
  mime: string;
  size: number;
  name: string;
  reused: boolean;
}

async function sha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function extractPath(url: string | null): string | null {
  if (!url) return null;
  if (!/^https?:\/\//i.test(url)) return url.replace(/^\/+/, '');
  const m = url.match(/\/object\/(?:public|sign)\/case-files\/([^?]+)/i);
  if (!m) return null;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

function guessCategory(mime: string | null): string {
  const m = (mime || '').toLowerCase();
  if (m.startsWith('image/')) return 'Image';
  if (m.startsWith('video/')) return 'Video';
  if (m.startsWith('audio/')) return 'Audio';
  if (m.includes('pdf')) return 'Document';
  return 'Document';
}

/**
 * Upload (or reuse) a file in `case-files` storage and register it in `assets`.
 * Returns the asset id, storage path, and a fresh signed URL.
 */
export async function uploadAsset(
  file: File,
  opts: {
    context: AssetContextType;
    caseId?: string | null;
    folder?: string;            // e.g. 'plans/<plan_id>' — defaults to '<context>/<caseId|global>'
    tags?: string[];
    category?: string;
  },
): Promise<UploadedAsset> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  const caseId = opts.caseId ?? null;
  assertUpload('case-files', file);
  const sha = await sha256Hex(file);

  // 1) Lookup by sha
  const { data: existingRows } = await supabase
    .from('assets')
    .select('id, file_url, file_type, file_size, original_name, case_id, tags')
    .contains('tags', [`sha:${sha}`])
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })
    .limit(5);

  const reuse = existingRows && existingRows.length
    ? (caseId ? existingRows.find(a => a.case_id === caseId) : null) ?? existingRows[0]
    : null;

  if (reuse) {
    // Merge any new tags into the existing row.
    const merged = Array.from(new Set([...(reuse.tags || []), ...(opts.tags || []), opts.context]));
    if (merged.length !== (reuse.tags?.length || 0)) {
      await supabase.from('assets').update({ tags: merged } as never).eq('id', reuse.id);
    }
    return {
      asset_id: reuse.id,
      storage_path: extractPath(reuse.file_url) || reuse.file_url || '',
      file_url: extractPath(reuse.file_url) || reuse.file_url,
      mime: reuse.file_type || file.type || 'application/octet-stream',
      size: reuse.file_size || file.size,
      name: reuse.original_name || file.name,
      reused: true,
    };
  }

  // 2) Upload new
  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : 'bin';
  const folder = opts.folder ?? `${opts.context}/${caseId ?? user.id}`;
  const path = `${folder}/${sha}.${ext}`;

  // Resumable above ~6 MB: oversize/wrong-type files are refused before the
  // bytes transfer, and an interrupted upload resumes.
  await uploadFile('case-files', path, file, { upsert: true, contentType: file.type || undefined });

  const fileUrl = path;

  const tags = Array.from(new Set([...(opts.tags || []), opts.context, `sha:${sha}`]));
  const { data: asset, error: insErr } = await supabase
    .from('assets')
    .insert({
      case_id: caseId,
      file_url: fileUrl,
      file_type: file.type || 'application/octet-stream',
      file_size: file.size,
      original_name: file.name,
      category: opts.category ?? guessCategory(file.type),
      uploaded_by: user.id,
      tags,
    } as never)
    .select('id')
    .single();
  if (insErr || !asset) throw insErr || new Error('Asset insert failed');

  return {
    asset_id: asset.id,
    storage_path: path,
    file_url: fileUrl,
    mime: file.type || 'application/octet-stream',
    size: file.size,
    name: file.name,
    reused: false,
  };
}

/**
 * Link an existing asset to another record (message, plan, invoice, …).
 * Idempotent via the (asset_id, related_id) unique constraint.
 */
export async function linkAssetTo(
  assetId: string,
  relatedType: AssetContextType,
  relatedId: string,
): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('asset_links').upsert(
    { asset_id: assetId, related_id: `${relatedType}:${relatedId}`, created_by: user.id } as never,
    { onConflict: 'asset_id,related_id' },
  );
}
