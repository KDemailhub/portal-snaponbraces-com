/**
 * React hook wrapper around `getAssetUrl` — resolves a private case-files path
 * (or legacy public URL) into a signed URL suitable for <img>/<a>/<video>.
 * Signed links are renewed before expiry and on window focus so a page left
 * open does not retain a dead media URL.
 */
import { useEffect, useState } from 'react';
import { getAssetUrl } from '@/lib/asset-url';

function renewalDelay(ttl: number) {
  const ms = Math.max(1, ttl) * 1000;
  return Math.max(30_000, Math.min(ms * 0.8, ms - 15_000));
}

export function useAssetUrl(input: string | null | undefined, ttl = 300): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    if (!input) {
      setUrl(null);
      return;
    }
    // Never show the previous file while a new reference is resolving.
    setUrl(null);
    const resolve = async () => {
      try {
        const next = await getAssetUrl(input, ttl);
        if (alive) setUrl(next);
      } catch {
        if (alive) setUrl(null);
      }
    };
    void resolve();
    timer = setInterval(() => { void resolve(); }, renewalDelay(ttl));
    window.addEventListener('focus', resolve);
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
      window.removeEventListener('focus', resolve);
    };
  }, [input, ttl]);

  return url;
}

/** Resolved variant with explicit loading/error state. */
export interface ResolvedAsset {
  url: string | null;
  loading: boolean;
  error: boolean;
}

export function useResolvedAssetUrl(input: string | null | undefined, ttl = 300): ResolvedAsset {
  const [state, setState] = useState<ResolvedAsset>({ url: null, loading: !!input, error: false });

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setInterval> | undefined;
    if (!input) {
      setState({ url: null, loading: false, error: false });
      return;
    }
    setState({ url: null, loading: true, error: false });
    const resolve = async (initial = false) => {
      try {
        const next = await getAssetUrl(input, ttl);
        if (alive) setState({ url: next, loading: false, error: !next });
      } catch {
        if (alive) setState({ url: null, loading: false, error: true });
      }
      if (initial && !alive) return;
    };
    void resolve(true);
    const onFocus = () => { void resolve(); };
    timer = setInterval(() => { void resolve(); }, renewalDelay(ttl));
    window.addEventListener('focus', onFocus);
    return () => {
      alive = false;
      if (timer) clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [input, ttl]);

  return state;
}
