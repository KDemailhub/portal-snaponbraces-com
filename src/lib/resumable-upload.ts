/**
 * resumable-upload — one upload path for large clinical files.
 *
 * Why: a plain storage upload sends the whole file and only THEN learns the
 * bucket rejected it (HTTP 413). On a 200 MB CBCT over clinic wifi that is a
 * ten-minute wait for a failure. A resumable (TUS) upload declares the size and
 * content type in its creation request, so an oversize or wrong-type file is
 * refused before a single byte of content is sent — and an interrupted upload
 * resumes instead of restarting.
 *
 * Small files still take the plain path: TUS costs an extra round trip and the
 * app-level check in upload-limits.ts already rejects them instantly.
 */
import { supabase } from '@/integrations/supabase/client';
import { assertUpload } from '@/lib/upload-limits';

/** Above this, use resumable. Matches Supabase's own guidance (~6 MB). */
export const RESUMABLE_THRESHOLD = 6 * 1024 * 1024;

const ENDPOINT = `${import.meta.env['VITE_SUPABASE_URL']}/storage/v1/upload/resumable`;

export interface UploadOpts {
  contentType?: string;
  upsert?: boolean;
  cacheControl?: string;
  onProgress?: (sent: number, total: number) => void;
}

/**
 * Uploads `file` to `bucket/path`. Enforces the app-level policy first (instant,
 * no transfer), then picks plain or resumable by size. Throws on failure.
 */
export async function uploadFile(bucket: string, path: string, file: File | Blob, opts: UploadOpts = {}): Promise<void> {
  const name = (file as File).name ?? path.split('/').pop() ?? 'file';
  const contentType = opts.contentType ?? file.type ?? 'application/octet-stream';
  assertUpload(bucket, { size: file.size, type: contentType, name });

  if (file.size < RESUMABLE_THRESHOLD) {
    const { error } = await supabase.storage.from(bucket).upload(path, file, {
      cacheControl: opts.cacheControl ?? '3600',
      upsert: opts.upsert ?? false,
      contentType,
    });
    if (error) throw error;
    opts.onProgress?.(file.size, file.size);
    return;
  }

  const { data: { session } } = await supabase.auth.getSession();
  const token = session?.access_token;
  if (!token) throw new Error('Not signed in');

  const { Upload } = await import('tus-js-client');
  await new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: ENDPOINT,
      retryDelays: [0, 1000, 3000, 6000, 12000],
      headers: {
        authorization: `Bearer ${token}`,
        'x-upsert': String(opts.upsert ?? false),
      },
      uploadDataDuringCreation: false,
      removeFingerprintOnSuccess: true,
      metadata: {
        bucketName: bucket,
        objectName: path,
        contentType,
        cacheControl: opts.cacheControl ?? '3600',
      },
      chunkSize: 6 * 1024 * 1024,
      onError: (err) => {
        const msg = String((err as any)?.message ?? err);
        // The creation request carries the declared size, so these arrive
        // before the bytes do. Translate them into plain language.
        if (/413|exceeded the maximum allowed size|too large/i.test(msg)) {
          reject(new Error(`“${name}” is larger than this library allows. Nothing was uploaded.`));
        } else if (/415|mime type|not supported/i.test(msg)) {
          reject(new Error(`“${name}” is not an accepted file type here. Nothing was uploaded.`));
        } else {
          reject(new Error(`Upload of “${name}” failed: ${msg}`));
        }
      },
      onProgress: (sent, total) => opts.onProgress?.(sent, total),
      onSuccess: () => resolve(),
    });
    upload.findPreviousUploads().then((prev) => {
      if (prev.length) upload.resumeFromPreviousUpload(prev[0]);
      upload.start();
    }).catch(() => upload.start());
  });
}