/** Short-lived links for private shop-request photos (stored as paths). */
import { useEffect, useState } from 'react';
import { signShopRequestImages } from '@/lib/shop-item-request.functions';

export function useRequestImageUrls(paths: string[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = [...new Set(paths)].sort().join('|');
  useEffect(() => {
    if (!key) { setUrls({}); return; }
    let cancelled = false;
    signShopRequestImages({ data: { paths: key.split('|') } })
      .then((r) => { if (!cancelled) setUrls((r as { urls: Record<string, string> }).urls ?? {}); })
      .catch(() => { if (!cancelled) setUrls({}); });
    return () => { cancelled = true; };
  }, [key]);
  return urls;
}
