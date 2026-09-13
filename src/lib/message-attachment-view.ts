/**
 * Message attachments have been written in two shapes over the life of this
 * project:
 *
 *   A) chat/case composer  → { name, url, type, size }
 *   B) direct-message composer (MessageAttachmentsBar / message-attachments.ts)
 *      → { asset_id, name, mime, size, storage_path }
 *
 * The thread renderer only ever understood shape (A), so opening a message
 * carrying shape (B) threw "Cannot read properties of undefined (reading
 * 'startsWith')" on `att.type.startsWith('image/')` and took the whole thread
 * view down with it.
 *
 * This normaliser accepts anything, never throws, and reports honestly when a
 * row carries no usable pointer so the message text can still be shown with
 * the attachment marked unavailable.
 */
export interface NormalisedAttachment {
  key: string;
  name: string;
  /** MIME type, '' when the stored row never recorded one. */
  type: string;
  size: number;
  /** Direct URL when stored, else null. */
  url: string | null;
  /** Storage path (needs signing) when stored, else null. */
  path: string | null;
  /** Asset row id, when known — last-resort way to find the file. */
  assetId: string | null;
  /** True when neither a URL nor a path is available — nothing to open. */
  unavailable: boolean;
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v : null;
}

export function normaliseAttachment(raw: unknown, index: number): NormalisedAttachment {
  const a = (raw ?? {}) as Record<string, unknown>;
  const url = str(a['url']) ?? str(a['file_url']) ?? str(a['signed_url']);
  const path = str(a['storage_path']) ?? str(a['path']);
  const name = str(a['name']) ?? str(a['original_name']) ?? str(a['file_name']) ?? 'Attachment';
  const type = str(a['type']) ?? str(a['mime']) ?? str(a['mime_type']) ?? str(a['file_type']) ?? '';
  const sizeRaw = a['size'] ?? a['file_size'];
  const size = typeof sizeRaw === 'number' && Number.isFinite(sizeRaw) ? sizeRaw : 0;
  const assetId = str(a['asset_id']);
  const key = assetId ?? url ?? path ?? `att-${index}`;
  // Some historical rows recorded an empty storage_path (the dedup-reuse branch
  // could not extract a path from the signed URL) but did record asset_id, so
  // the file is still findable — only a row with none of the three is lost.
  return { key, name, type, size, url, path, assetId, unavailable: !url && !path && !assetId };
}

export function normaliseAttachments(raw: unknown): NormalisedAttachment[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((r, i) => normaliseAttachment(r, i));
}

export function attachmentKind(type: string): 'image' | 'video' | 'pdf' | 'file' {
  const t = (type || '').toLowerCase();
  if (t.startsWith('image/')) return 'image';
  if (t.startsWith('video/')) return 'video';
  if (t === 'application/pdf' || t.includes('pdf')) return 'pdf';
  return 'file';
}
