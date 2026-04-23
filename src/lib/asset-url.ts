/**
 * asset-url — uniform resolver for files in the (now private) `case-files` bucket.
 *
 * - Accepts either a storage path (e.g. `userId/planId/foo.jpg`) or a legacy
 *   public URL of the shape `…/object/public/case-files/<path>`; from the
 *   latter we extract the path and re-sign.
 * - Caches results in memory keyed by path; TTL = expiresAt − 30s.
 * - For the public-share viewers (no auth), the server-side `get-shared-report`
 *   edge function continues to mint signed URLs with the service role and
 *   embeds them directly in the payload — those URLs are passed through here
 *   unchanged.
 */
import { supabase } from '@/integrations/supabase/client';

interface CacheEntry {
  url: string;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string | null>>();

const PUBLIC_PATH_RE = /\/object\/(?:public|sign)\/case-files\/([^?]+)/i;

/** Pull the storage path out of a Supabase public/signed URL. */
export function extractCaseFilesPath(url: string | null | undefined): string | null {
  if (!url) return null;
  // Already a bare path
  if (!/^https?:\/\//i.test(url)) return url.replace(/^\/+/, '');
  const m = url.match(PUBLIC_PATH_RE);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/** Resolve a storage path or legacy public URL to a fresh signed URL (or null on denial). */
export async function getAssetUrl(input: string | null | undefined, ttl = 300): Promise<string | null> {
  if (!input) return null;

  // If it's an already-signed URL with a token query param, just pass it through —
  // it was minted server-side (typically by get-shared-report) for public viewers.
  if (/^https?:\/\//i.test(input) && /[?&]token=/.test(input)) return input;

  const path = extractCaseFilesPath(input);
  if (!path) {
    // Not a case-files URL — return as-is (could be an external image, blob:, etc.)
    return /^https?:\/\//i.test(input) || input.startsWith('blob:') || input.startsWith('data:')
      ? input
      : null;
  }

  const now = Date.now();
  const cached = cache.get(path);
  if (cached && cached.expiresAt - 30_000 > now) return cached.url;

  if (inflight.has(path)) return inflight.get(path)!;

  const p = (async () => {
    const { data, error } = await supabase.storage.from('case-files').createSignedUrl(path, ttl);
    if (error || !data?.signedUrl) {
      inflight.delete(path);
      return null;
    }
    cache.set(path, { url: data.signedUrl, expiresAt: now + ttl * 1000 });
    inflight.delete(path);
    return data.signedUrl;
  })();

  inflight.set(path, p);
  return p;
}

/** Batch resolver — convenience for grids. Order is preserved; failures map to null. */
export async function getAssetUrls(inputs: Array<string | null | undefined>, ttl = 300): Promise<Array<string | null>> {
  return Promise.all(inputs.map((i) => getAssetUrl(i, ttl)));
}

/** Force-refresh on demand (e.g. after re-upload to the same path). */
export function invalidateAssetUrl(input: string | null | undefined) {
  const path = extractCaseFilesPath(input);
  if (path) cache.delete(path);
}
