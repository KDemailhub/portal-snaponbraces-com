/**
 * Message attachments helpers.
 *
 * One physical file = one row in `assets`. Linking the same file to
 * additional records (messages, plans, patients) goes through `asset_links`
 * so that surfaces like GlobalAssets / patient timelines / CRM never show
 * duplicate entries.
 *
 * Dedup key: SHA-256 of the file bytes. Tagged on the asset as
 * `sha:<hex>` so the lookup is a single GIN-indexed `tags @> ['sha:…']`
 * query (no schema change required).
 */
import { supabase } from '@/integrations/supabase/client';
import { assertUpload } from '@/lib/upload-limits';
import { uploadFile } from '@/lib/resumable-upload';

export interface MessageAttachment {
  asset_id: string;
  name: string;
  mime: string;
  size: number;
  storage_path: string;
}

async function sha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Find an existing asset with the same sha-256 tag (returns null if none). */
async function findAssetBySha(sha: string, caseId: string | null): Promise<{ id: string; file_url: string; file_type: string | null; file_size: number | null; original_name: string | null } | null> {
  const q = supabase
    .from('assets')
    .select('id, file_url, file_type, file_size, original_name, case_id')
    .contains('tags', [`sha:${sha}`])
    .eq('is_deleted', false)
    .order('created_at', { ascending: true })
    .limit(5);
  const { data } = await q;
  if (!data || data.length === 0) return null;
  // Prefer one in the same case scope if present, else the first global one.
  const inScope = caseId ? data.find(a => a.case_id === caseId) : null;
  return (inScope || data[0]) as any;
}

/**
 * Upload a new file (or reuse an existing identical asset) and return an
 * attachment descriptor ready to be embedded in `communications.attachments`.
 *
 * @param file       Browser File from the composer.
 * @param opts.caseId   Patient/project id this message belongs to. null for direct messages.
 * @param opts.tags     Extra tags to attach (e.g. ['message','doctor']).
 */
export async function uploadMessageAttachment(
  file: File,
  opts: { caseId: string | null; tags?: string[] },
): Promise<MessageAttachment> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('Not signed in');

  assertUpload('case-files', file);
  const sha = await sha256Hex(file);
  const existing = await findAssetBySha(sha, opts.caseId);
  if (existing) {
    // Reuse — extract storage path from the URL for client signing later.
    return {
      asset_id: existing.id,
      name: existing.original_name || file.name,
      mime: existing.file_type || file.type || 'application/octet-stream',
      size: existing.file_size || file.size,
      storage_path: extractPath(existing.file_url) || '',
    };
  }

  const ext = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase() : 'bin';
  const folder = opts.caseId ? `messages/${opts.caseId}` : `messages/global`;
  const path = `${folder}/${sha}.${ext}`;

  // Large files go resumable so an oversize/wrong-type file is refused before
  // the bytes transfer, and a dropped connection resumes.
  await uploadFile('case-files', path, file, { upsert: true, contentType: file.type || undefined });

  // Build a signed URL just so the assets row has a working file_url; consumers
  // re-sign on demand via useAssetUrl.
  const { data: signed } = await supabase.storage.from('case-files').createSignedUrl(path, 60 * 60 * 24 * 7);
  const fileUrl = signed?.signedUrl ?? path;

  const tags = Array.from(new Set([...(opts.tags || []), 'message', `sha:${sha}`]));
  const { data: asset, error: insErr } = await supabase
    .from('assets')
    .insert({
      case_id: opts.caseId,
      file_url: fileUrl,
      file_type: file.type || 'application/octet-stream',
      file_size: file.size,
      original_name: file.name,
      category: guessCategory(file.type),
      uploaded_by: user.id,
      tags,
    })
    .select('id')
    .single();
  if (insErr || !asset) throw insErr || new Error('Asset insert failed');

  return {
    asset_id: asset.id,
    name: file.name,
    mime: file.type || 'application/octet-stream',
    size: file.size,
    storage_path: path,
  };
}

/** Link an existing asset to a message (so it shows up in message-scoped queries). */
export async function linkAssetToMessage(assetId: string, messageId: string): Promise<void> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return;
  await supabase.from('asset_links').upsert(
    { asset_id: assetId, related_id: `message:${messageId}`, created_by: user.id },
    { onConflict: 'asset_id,related_id' },
  );
}

function extractPath(url: string | null): string | null {
  if (!url) return null;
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