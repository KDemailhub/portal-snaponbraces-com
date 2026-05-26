/**
 * useAssetPolicy — resolves the current user's effective asset-access policy
 * (per-user override > role default > conservative fallback) via the
 * get_asset_access_policy RPC. Cached for the session.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';

export interface AssetPolicy {
  view_own: boolean;
  view_others: boolean;
  download_own: boolean;
  download_others: boolean;
  force_watermark_on_download: boolean;
}

const FALLBACK: AssetPolicy = {
  view_own: true,
  view_others: false,
  download_own: false,
  download_others: false,
  force_watermark_on_download: true,
};

let cache: { uid: string; pol: AssetPolicy } | null = null;

export function useAssetPolicy(): { policy: AssetPolicy; loading: boolean } {
  const { user } = useAuth();
  const [policy, setPolicy] = useState<AssetPolicy>(cache?.uid === user?.id ? cache!.pol : FALLBACK);
  const [loading, setLoading] = useState(!cache || cache.uid !== user?.id);

  useEffect(() => {
    if (!user?.id) { setPolicy(FALLBACK); setLoading(false); return; }
    if (cache?.uid === user.id) { setPolicy(cache.pol); setLoading(false); return; }
    let alive = true;
    (async () => {
      const { data, error } = await supabase.rpc('get_asset_access_policy', { _user_id: user.id });
      if (!alive) return;
      if (!error && data && data.length > 0) {
        const pol = data[0] as AssetPolicy;
        cache = { uid: user.id, pol };
        setPolicy(pol);
      }
      setLoading(false);
    })();
    return () => { alive = false; };
  }, [user?.id]);

  return { policy, loading };
}

export function clearAssetPolicyCache() { cache = null; }
