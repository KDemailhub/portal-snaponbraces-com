/**
 * upload-limits — one place that defines what may be uploaded to each bucket.
 *
 * Supabase bucket-level `file_size_limit` / `allowed_mime_types` cannot be set
 * from a migration in this environment, so the same rules are enforced in code
 * on every upload path. Server-side paths (companion links, aligner confirm)
 * enforce the *same* table, so an anonymous caller cannot bypass the UI check.
 *
 * Limits apply to new uploads only — existing files are untouched.
 */

const IMAGE = [
  'image/jpeg', 'image/jpg', 'image/png', 'image/webp',
  'image/heic', 'image/heif', 'image/gif',
];

const DOC = [
  'application/pdf', 'text/plain', 'text/markdown', 'text/csv', 'text/html',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/json',
];

const ARCHIVE = ['application/zip', 'application/x-zip-compressed'];

const SCAN_3D = ['model/stl', 'application/sla', 'model/obj', 'application/vnd.ms-pki.stl', 'application/octet-stream'];

const MEDIA = [
  'audio/webm', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg',
  'video/mp4', 'video/webm', 'video/quicktime',
];

const MB = 1024 * 1024;

export interface BucketPolicy {
  /** Max bytes for a single file. */
  maxBytes: number;
  /** Allowed MIME types. Empty means "any". */
  mimes: string[];
  /** Human label used in error messages. */
  label: string;
}

export const BUCKET_POLICIES: Record<string, BucketPolicy> = {
  'patient-portal-photos': { maxBytes: 15 * MB, mimes: IMAGE, label: 'patient photo' },
  'case-files': {
    maxBytes: 50 * MB,
    mimes: [...IMAGE, 'image/tiff', 'image/bmp', 'image/svg+xml', ...DOC, ...ARCHIVE, ...SCAN_3D, ...MEDIA],
    label: 'case file',
  },
  'product-images': { maxBytes: 10 * MB, mimes: [...IMAGE, 'image/svg+xml'], label: 'product image' },
  branding: { maxBytes: 5 * MB, mimes: [...IMAGE, 'image/svg+xml', 'image/x-icon'], label: 'branding image' },
  'kb-assets': { maxBytes: 25 * MB, mimes: [...IMAGE, ...DOC], label: 'knowledge base file' },
  assets: { maxBytes: 25 * MB, mimes: [...IMAGE, ...DOC], label: 'knowledge base file' },
  tools: { maxBytes: 25 * MB, mimes: [...IMAGE, 'image/svg+xml', ...DOC, ...ARCHIVE], label: 'tool file' },
};

const FALLBACK: BucketPolicy = { maxBytes: 25 * MB, mimes: [], label: 'file' };

export function bucketPolicy(bucket: string): BucketPolicy {
  return BUCKET_POLICIES[bucket] ?? FALLBACK;
}

export function formatBytes(bytes: number): string {
  if (bytes >= MB) return `${Math.round(bytes / MB)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

function normalizeMime(mime: string | null | undefined): string {
  return (mime || '').toLowerCase().split(';')[0].trim();
}

/**
 * Returns null when the upload is allowed, or a user-facing message when it is
 * not. Never throws, so callers can toast the message as-is.
 */
export function checkUpload(
  bucket: string,
  input: { size: number; type?: string | null; name?: string | null },
): string | null {
  const policy = bucketPolicy(bucket);
  if (input.size > policy.maxBytes) {
    return `${input.name ? `“${input.name}” is` : 'This file is'} ${formatBytes(input.size)} — the limit for a ${policy.label} is ${formatBytes(policy.maxBytes)}.`;
  }
  if (policy.mimes.length) {
    const type = normalizeMime(input.type);
    // Unknown/empty types are allowed only where octet-stream is permitted
    // (3D scans and similar often arrive without a type from the OS).
    const effective = type || 'application/octet-stream';
    if (!policy.mimes.includes(effective)) {
      return `${input.name ? `“${input.name}”` : 'That file type'} is not accepted here${type ? ` (${type})` : ''}.`;
    }
  }
  return null;
}

/** Throwing variant for service/server code. */
export function assertUpload(
  bucket: string,
  input: { size: number; type?: string | null; name?: string | null },
): void {
  const problem = checkUpload(bucket, input);
  if (problem) throw new Error(problem);
}
