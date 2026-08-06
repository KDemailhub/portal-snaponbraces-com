/**
 * capture-naming — deterministic, searchable file names for Quick Capture media.
 *
 * Names look like `PREFIX_SERIES_YYYYMMDD-HHMM_01.jpg` so every shot from one
 * session sorts together and the prefix (usually a patient/project name) can be
 * typed straight into Inbox / Global Assets search later.
 *
 * The same helpers are reused when a capture is finally attached to a real
 * project, so files can be renamed to the canonical project prefix without a
 * re-upload (storage paths are never touched).
 */

/** Filesystem/URL-safe token: alphanumerics + dash, collapsed, trimmed. */
export function slugToken(input: string | null | undefined): string {
  return (input ?? '')
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

/** Split "photo.final.jpg" → ["photo.final", "jpg"]. */
export function splitExt(name: string): { base: string; ext: string } {
  const idx = name.lastIndexOf('.');
  if (idx <= 0 || idx === name.length - 1) return { base: name, ext: '' };
  return { base: name.slice(0, idx), ext: name.slice(idx + 1) };
}

/** `20260806-1935` stamp used inside capture file names. */
export function stampFor(date: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}`;
}

export interface CaptureNameOpts {
  prefix?: string | null;
  series?: string | null;
  /** 1-based position inside the batch. */
  index?: number;
  date?: Date;
  /** Keep the original base name as a suffix (default false — cleaner names). */
  keepOriginal?: boolean;
}

/**
 * Build the stored file name for one capture attachment.
 * Falls back to the original name when no prefix/series is given.
 */
export function buildCaptureFileName(originalName: string, opts: CaptureNameOpts = {}): string {
  const { base, ext } = splitExt(originalName || 'capture');
  const parts = [slugToken(opts.prefix), slugToken(opts.series)].filter(Boolean);
  if (!parts.length) return originalName || 'capture';
  parts.push(stampFor(opts.date ?? new Date()));
  if (typeof opts.index === 'number') parts.push(String(opts.index).padStart(2, '0'));
  if (opts.keepOriginal) parts.push(slugToken(base));
  const stem = parts.join('_');
  return ext ? `${stem}.${ext}` : stem;
}

/** Wrap a File with a new name, preserving type/lastModified. */
export function renameFile(file: File, nextName: string): File {
  if (nextName === file.name) return file;
  return new File([file], nextName, { type: file.type, lastModified: file.lastModified });
}

/**
 * Re-prefix an already-stored file name (used at attach time).
 * Existing capture-style prefixes are replaced, not stacked.
 */
export function reprefixFileName(currentName: string, prefix: string, series?: string | null): string {
  const token = slugToken(prefix);
  if (!token) return currentName;
  const { base, ext } = splitExt(currentName || 'capture');
  // Strip a leading `<something>_YYYYMMDD-HHMM(_NN)?` block if present.
  const stripped = base.replace(/^.*?_(?=\d{8}-\d{4}(_\d+)?$)/, '');
  const tail = /^\d{8}-\d{4}(_\d+)?$/.test(stripped) ? stripped : base;
  const parts = [token, slugToken(series), tail].filter(Boolean);
  const stem = parts.join('_');
  return ext ? `${stem}.${ext}` : stem;
}

/** Prefix a download file name, de-duplicating with an index when needed. */
export function prefixDownloadName(originalName: string, prefix: string, taken: Set<string>): string {
  const token = slugToken(prefix);
  const safeOriginal = (originalName || 'file').replace(/[\\/:*?"<>|]+/g, '_');
  let candidate = token ? `${token}_${safeOriginal}` : safeOriginal;
  if (!taken.has(candidate)) { taken.add(candidate); return candidate; }
  const { base, ext } = splitExt(candidate);
  let i = 2;
  while (taken.has(candidate)) {
    candidate = ext ? `${base}-${i}.${ext}` : `${base}-${i}`;
    i += 1;
  }
  taken.add(candidate);
  return candidate;
}
