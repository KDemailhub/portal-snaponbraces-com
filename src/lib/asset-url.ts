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

/**
 * Buckets this resolver can sign. `case-files` is the historic default, so a
 * bare path with no bucket prefix still resolves against it. Patient-supplied
 * media lives in `patient-portal-photos`, which is now private too, so those
 * paths are stored bucket-qualified (`patient-portal-photos/<uuid>/<file>`).
 */
const SIGNABLE_BUCKETS = ['case-files', 'patient-portal-photos'] as const;
const DEFAULT_BUCKET = 'case-files';

const OBJECT_URL_RE = new RegExp(
  `/object/(?:public|sign)/(${SIGNABLE_BUCKETS.join('|')})/([^?]+)`,
  'i',
);

export interface AssetRef { bucket: string; path: string }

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

/** Resolve any stored reference into { bucket, path }. */
export function extractAssetRef(url: string | null | undefined): AssetRef | null {
  if (!url) return null;
  if (url.startsWith('blob:') || url.startsWith('data:')) return null;
  if (!/^https?:\/\//i.test(url)) {
    const clean = url.replace(/^\/+/, '');
    const bucket = SIGNABLE_BUCKETS.find((b) => clean.startsWith(`${b}/`));
    return bucket
      ? { bucket, path: clean.slice(bucket.length + 1) }
      : { bucket: DEFAULT_BUCKET, path: clean };
  }
  const m = url.match(OBJECT_URL_RE);
  if (!m) return null;
  let path = m[2];
  try { path = decodeURIComponent(path); } catch { /* keep raw */ }
  return { bucket: m[1].toLowerCase(), path };
}

/** Back-compat: path only (bucket-qualified when not the default bucket). */
export function extractCaseFilesPath(url: string | null | undefined): string | null {
  const ref = extractAssetRef(url);
  if (!ref) return null;
  return ref.bucket === DEFAULT_BUCKET ? ref.path : `${ref.bucket}/${ref.path}`;
}

/** Resolve a storage path or legacy public/signed URL to a fresh signed URL. */
export async function getAssetUrl(input: string | null | undefined, ttl = 300): Promise<string | null> {
  if (!input) return null;

  // Local previews for newly selected files use blob:/data: URLs. These are
  // valid only in the current browser session and must not be treated as
  // private storage paths, otherwise createSignedUrl receives `blob:...` and
  // the editor shows an empty PDF/image/video preview before Save.
  if (input.startsWith('blob:') || input.startsWith('data:')) return input;

  const ref = extractAssetRef(input);
  if (!ref) {
    // Not a case-files URL — return as-is (could be an external image, blob:, etc.)
    return /^https?:\/\//i.test(input) || input.startsWith('blob:') || input.startsWith('data:')
      ? input
      : null;
  }
  const { bucket } = ref;
  const cacheKey = `${bucket}/${ref.path}`;

  const now = Date.now();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt - 30_000 > now) return cached.url;

  if (inflight.has(cacheKey)) return inflight.get(cacheKey)!;

  const p = (async () => {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrl(ref.path, ttl);
    if (error || !data?.signedUrl) {
      inflight.delete(cacheKey);
      if (import.meta.env?.DEV) {
        // Surface the exact failing path so we can pinpoint RLS/URL-shape gaps.
        // eslint-disable-next-line no-console
        console.warn('[asset-url] createSignedUrl failed', { bucket, path: ref.path, error: error?.message, input });
      }
      // Anonymous shared pages cannot call storage directly; they receive a
      // fresh signed URL from the edge function. Preserve only still-live
      // signed URLs; never pass through expired persisted asset URLs.
      return /^https?:\/\//i.test(input) && /[?&]token=/.test(input) && signedUrlStillLive(input) ? input : null;
    }
    cache.set(cacheKey, { url: data.signedUrl, expiresAt: now + ttl * 1000 });
    inflight.delete(cacheKey);
    return data.signedUrl;
  })();

  inflight.set(cacheKey, p);
  return p;
}

/** Batch resolver — convenience for grids. Order is preserved; failures map to null. */
export async function getAssetUrls(inputs: Array<string | null | undefined>, ttl = 300): Promise<Array<string | null>> {
  return Promise.all(inputs.map((i) => getAssetUrl(i, ttl)));
}

/** Force-refresh on demand (e.g. after re-upload to the same path). */
export function invalidateAssetUrl(input: string | null | undefined) {
  const ref = extractAssetRef(input);
  if (ref) cache.delete(`${ref.bucket}/${ref.path}`);
}
