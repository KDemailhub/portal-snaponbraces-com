/**
 * upload-errors — one place that turns an upload failure into a sentence a
 * clinician can act on.
 *
 * Why this exists: iOS Safari hands the page a *reference* to a photo, not the
 * bytes. If the bytes are read later (e.g. only when the form is submitted) the
 * reference may already be invalid, and WebKit throws a DOMException whose
 * message is the storage-sounding "The object can not be found here." That
 * string was reaching users verbatim. Nothing here should ever surface an
 * internal lookup name.
 */

/** True when the failure is the browser losing the picked file's bytes. */
export function isUnreadableFileError(err: unknown): boolean {
  const e = err as { name?: string; message?: string } | null;
  const name = e?.name ?? '';
  const msg = String(e?.message ?? err ?? '');
  return (
    name === 'NotFoundError' ||
    name === 'NotReadableError' ||
    /can ?not be found here/i.test(msg) ||
    /could not be read|file could not be read|NotReadableError|NotFoundError/i.test(msg)
  );
}

/**
 * Returns a user-facing message for a failed upload of `name`.
 * Always ends with what to do next.
 */
export function friendlyUploadError(err: unknown, name?: string | null): string {
  const label = name ? `“${name}”` : 'That file';
  const e = err as { message?: string; status?: number; statusCode?: string } | null;
  const msg = String(e?.message ?? err ?? '');

  if (isUnreadableFileError(err)) {
    return `${label} could no longer be read from your device. Remove it and pick it again.`;
  }
  if (/network|failed to fetch|load failed|timeout|aborted/i.test(msg)) {
    return `${label} didn’t finish uploading — check your connection and tap Retry.`;
  }
  if (/413|larger than|maximum allowed size|too large|is \d+ MB/i.test(msg)) {
    // Size messages from upload-limits are already actionable; pass through.
    return /limit for a/i.test(msg) ? msg : `${label} is too large to upload here.`;
  }
  if (/415|mime|not accepted|not supported|not an accepted file type/i.test(msg)) {
    return /not accepted here/i.test(msg) ? msg : `${label} isn’t a file type accepted here.`;
  }
  if (/not signed in|jwt|401|403|permission denied|unauthorized|row-level security/i.test(msg)) {
    return `You don’t have permission to attach ${label} here — sign in again, then retry.`;
  }
  return `${label} couldn’t be uploaded. Tap Retry.`;
}

/**
 * Reads a picked file's bytes immediately and returns a memory-backed copy.
 *
 * Do this the moment a file is chosen: after this returns, the upload can never
 * fail because the device released the original reference. Throws a
 * friendly-worded error when the file is already unreadable.
 */
export async function snapshotPickedFile(file: File): Promise<File> {
  try {
    const bytes = await file.arrayBuffer();
    return new File([bytes], file.name, {
      type: file.type || 'application/octet-stream',
      lastModified: file.lastModified,
    });
  } catch (err) {
    throw new Error(friendlyUploadError(err, file.name));
  }
}
