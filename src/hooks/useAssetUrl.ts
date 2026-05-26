/**
 * React hook wrapper around `getAssetUrl` — resolves a private case-files path
 * (or legacy public URL) into a signed URL suitable for <img>/<a>/<video>.
 */
import { useEffect, useState } from 'react';
import { getAssetUrl } from '@/lib/asset-url';

export function useAssetUrl(input: string | null | undefined, ttl = 300): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (!input) {
      setUrl(null);
      return;
    }
    getAssetUrl(input, ttl).then((u) => {
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
    };
  }, [input, ttl]);

  return url;
}

/**
 * Resolved variant that exposes loading/error state, so consumers (e.g. the
 * preview modal) can render a spinner or an explicit "no access" message
 * instead of silently rendering a broken <img>.
 */
export interface ResolvedAsset {
  url: string | null;
  loading: boolean;
  error: boolean;
}

export function useResolvedAssetUrl(input: string | null | undefined, ttl = 300): ResolvedAsset {
  const [state, setState] = useState<ResolvedAsset>({ url: null, loading: !!input, error: false });

  useEffect(() => {
    let alive = true;
    if (!input) {
      setState({ url: null, loading: false, error: false });
      return;
    }
    setState({ url: null, loading: true, error: false });
    getAssetUrl(input, ttl)
      .then((u) => { if (alive) setState({ url: u, loading: false, error: !u }); })
      .catch(() => { if (alive) setState({ url: null, loading: false, error: true }); });
    return () => { alive = false; };
  }, [input, ttl]);

  return state;
}
