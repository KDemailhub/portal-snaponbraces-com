/**
 * upload-limits — one place that defines what may be uploaded to each bucket.
 *
 * ENFORCEMENT TODAY: client-side pre-upload check ONLY. Storage buckets do not
 * yet have `allowed_mime_types` configured, so a direct API call that skips
 * this table is NOT refused by storage on file type. Treat this as a usability
 * check, not a security control, until bucket allowlists are configured. When
 * they are, keep both in step — this table must never be more permissive than
 * the bucket.
 *
 * Limits apply to new uploads only — existing files are untouched.
 */

const IMAGE = [
  'image/jpeg', 'image/jpg', 'image/png', 'image/webp',
  'image/heic', 'image/heif', 'image/gif',
];

const DOC = [
  'application/pdf', 'text/plain', 'text/markdown', 'text/csv',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/json',
];

const ARCHIVE = ['application/zip', 'application/x-zip-compressed', 'application/gzip', 'application/x-tar'];

/** 3D scan/print formats a lab actually receives. octet-stream stays because
 *  scanners and DICOM exporters frequently send files with no type at all. */
const SCAN_3D = [
  'model/stl', 'application/sla', 'model/obj', 'application/vnd.ms-pki.stl',
  'model/ply', 'application/ply',
  'model/3mf', 'application/vnd.ms-package.3dmanufacturing-3dmodel+xml',
  'model/vnd.collada+xml',
  'application/octet-stream',
];

/** CBCT and radiography exports. */
const DICOM = ['application/dicom', 'application/dicom+json', 'image/dicom', 'image/dicom-rle'];

const MEDIA = [
  'audio/webm', 'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/ogg',
  'video/mp4', 'video/webm', 'video/quicktime',
];

const MB = 1024 * 1024;

/** Never accepted in any bucket: renders as a web page or runs as a program. */
const BLOCKED_EXTENSIONS = new Set([
  'html', 'htm', 'xhtml', 'shtml', 'svg', 'svgz', 'xml', 'js', 'mjs', 'cjs',
  'exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'ps1', 'vbs', 'sh', 'app', 'dmg',
  'jar', 'apk', 'dll', 'php', 'py', 'pl', 'hta',
]);
const BLOCKED_MIMES = new Set(['text/html', 'application/xhtml+xml', 'image/svg+xml', 'text/javascript', 'application/javascript', 'application/x-msdownload', 'application/x-sh']);

function extensionOf(name: string | null | undefined): string {
  const n = (name || '').toLowerCase().trim();
  const i = n.lastIndexOf('.');
  return i > 0 ? n.slice(i + 1) : '';
}

export interface BucketPolicy {
  /** Max bytes for a single file. */
  maxBytes: number;
  /** Allowed MIME types. Empty means "any". */
  mimes: string[];
  /** Human label used in error messages. */
  label: string;
  /** When set, the file name must end in one of these extensions. */
  extensions?: string[];
}

export const BUCKET_POLICIES: Record<string, BucketPolicy> = {
  'patient-portal-photos': { maxBytes: 50 * MB, mimes: [...IMAGE, 'image/tiff', 'image/x-adobe-dng'], label: 'patient photo' },
  'case-files': {
    maxBytes: 200 * MB,
    mimes: [
      ...IMAGE, 'image/tiff', 'image/bmp',
      'image/cr2', 'image/x-canon-cr2', 'image/x-adobe-dng',
      ...DOC, ...ARCHIVE, ...SCAN_3D, ...DICOM, ...MEDIA,
    ],
    label: 'case file',
    extensions: [
      // 3D scans and CBCT
      'stl', 'ply', 'obj', '3mf', 'dcm', 'zip', 'gz', 'tar',
      // clinical photography
      'jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'gif', 'tif', 'tiff', 'bmp', 'cr2', 'dng',
      // referral letters, lab sheets, notes
      'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'md',
      // treatment videos and voice notes
      'mp4', 'mov', 'webm', 'mp3', 'wav', 'm4a', 'ogg',
    ],
  },
  'product-images': { maxBytes: 10 * MB, mimes: [...IMAGE], label: 'product image' },
  branding: { maxBytes: 5 * MB, mimes: [...IMAGE, 'image/x-icon'], label: 'branding image' },
  'kb-assets': { maxBytes: 25 * MB, mimes: [...IMAGE, ...DOC], label: 'knowledge base file' },
  assets: { maxBytes: 25 * MB, mimes: [...IMAGE, ...DOC], label: 'knowledge base file' },
  tools: { maxBytes: 25 * MB, mimes: [...IMAGE, ...DOC, ...ARCHIVE], label: 'tool file' },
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
  const ext = extensionOf(input.name);
  const label = input.name ? `“${input.name}”` : 'That file type';
  if (BLOCKED_EXTENSIONS.has(ext) || BLOCKED_MIMES.has(normalizeMime(input.type))) {
    return `${label} is not accepted — web pages, SVG and program files cannot be uploaded.`;
  }
  if (policy.extensions && !policy.extensions.includes(ext)) {
    return `${label} is not accepted here. Allowed: ${policy.extensions.map((e) => '.' + e).join(', ')}.`;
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
