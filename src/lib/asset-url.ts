/**
 * asset-url — uniform resolver for files in the (now private) `case-files` bucket.
 *
 * - Accepts either a storage path (e.g. `userId/planId/foo.jpg`) or a legacy
 *   public URL of the shape `…/object/public/case-files/<path>`; from the
 *   latter we extract the path and re-sign.
 * - Caches results in memory keyed by path; TTL = expiresAt − 30s.
 * - For public-share viewers (no auth), the server-side `get-shared-report`
 *   edge function mints signed URLs. We still try to extract/re-sign first for
 *   authenticated app views, then fall back to the supplied signed URL so
 *   anonymous shared links keep working.
 */
import { supabase } from '@/integrations/supabase/client';

interface CacheEntry {
  url: string;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<string | null>>();

const PUBLIC_PATH_RE = /\/object\/(?:public|sign)\/case-files\/([^?]+)/i;

function signedUrlStillLive(input: string): boolean {
  try {
    const token = new URL(input).searchParams.get('token');
    if (!token) return false;
    const [, payload] = token.split('.');
    if (!payload) return false;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
    return typeof json.exp === 'number' && json.exp * 1000 > Date.now() + 30_000;
  } catch {
    return false;
  }
}

/** Pull the storage path out of a Supabase public/signed URL. */
export function extractCaseFilesPath(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('blob:') || url.startsWith('data:')) return null;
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

/** Resolve a storage path or legacy public/signed URL to a fresh signed URL. */
export async function getAssetUrl(input: string | null | undefined, ttl = 300): Promise<string | null> {
  if (!input) return null;

  // Local previews for newly selected files use blob:/data: URLs. These are
  // valid only in the current browser session and must not be treated as
  // private storage paths, otherwise createSignedUrl receives `blob:...` and
  // the editor shows an empty PDF/image/video preview before Save.
  if (input.startsWith('blob:') || input.startsWith('data:')) return input;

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
      if (import.meta.env?.DEV) {
        // Surface the exact failing path so we can pinpoint RLS/URL-shape gaps.
        // eslint-disable-next-line no-console
        console.warn('[asset-url] createSignedUrl failed', { path, error: error?.message, input });
      }
      // Anonymous shared pages cannot call storage directly; they receive a
      // fresh signed URL from the edge function. Preserve only still-live
      // signed URLs; never pass through expired persisted asset URLs.
      return /^https?:\/\//i.test(input) && /[?&]token=/.test(input) && signedUrlStillLive(input) ? input : null;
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
