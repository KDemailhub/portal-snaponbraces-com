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
