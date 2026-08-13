/**
 * upload-limits — client/server side size + type guard for storage uploads.
 *
 * Supabase bucket-level limits are not settable from this workspace, so the
 * app enforces the same contract before any `storage.from(...).upload()`.
 * Applies to new uploads only; existing objects are untouched.
 */

const IMAGES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif'];

export type UploadBucket =
  | 'patient-portal-photos'
  | 'case-files'
  | 'kb-assets'
  | 'assets'
  | 'branding'
  | 'product-images'
  | 'tools';

export const UPLOAD_LIMITS: Record<UploadBucket, { maxBytes: number; mime: string[] | null; label: string }> = {
  'patient-portal-photos': { maxBytes: 10 * 1024 * 1024, mime: IMAGES, label: 'Patient photos' },
  'case-files': {
    maxBytes: 25 * 1024 * 1024,
    mime: [...IMAGES, 'application/pdf'],
    label: 'Case files',
  },
  'kb-assets': {
    maxBytes: 25 * 1024 * 1024,
    mime: [
      ...IMAGES,
      'application/pdf',
      'text/plain',
      'text/markdown',
      'text/csv',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    ],
    label: 'Knowledge files',
  },
  assets: {
    maxBytes: 25 * 1024 * 1024,
    mime: null,
    label: 'Knowledge files',
  },
  branding: {
    maxBytes: 5 * 1024 * 1024,
    mime: [...IMAGES, 'image/svg+xml', 'image/x-icon'],
    label: 'Logos',
  },
  'product-images': { maxBytes: 10 * 1024 * 1024, mime: IMAGES, label: 'Product images' },
  tools: {
    maxBytes: 10 * 1024 * 1024,
    mime: [
      'text/html',
      'text/css',
      'text/javascript',
      'application/javascript',
      'application/json',
      'application/zip',
      ...IMAGES,
      'image/svg+xml',
    ],
    label: 'Tool files',
  },
};

function mb(bytes: number) {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

/** Throws a human-readable Error when the file is too big or the wrong type. */
export function assertUploadAllowed(
  bucket: UploadBucket,
  file: { size: number; type?: string; name?: string },
) {
  const rule = UPLOAD_LIMITS[bucket];
  if (!rule) return;
  if (file.size > rule.maxBytes) {
    throw new Error(
      `${file.name || 'This file'} is ${mb(file.size)} — ${rule.label} must be ${mb(rule.maxBytes)} or smaller.`,
    );
  }
  const type = (file.type || '').toLowerCase().split(';')[0].trim();
  if (rule.mime && type && !rule.mime.includes(type)) {
    throw new Error(`${type} files are not allowed here (${rule.label}).`);
  }
}