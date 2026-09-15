/**
 * useAssetPolicy — resolves the current user's effective asset-access policy
 * (per-user override > role default > conservative fallback) via the
 * get_asset_access_policy RPC. Cached for the session.
 *
 * Layer 3 of the access work: "Download files" is now a switch in the
 * Roles & Permissions grid (`assets.download`). The grid switch is applied on
 * top of the asset policy here, so every download decision in the app
 * (previews, bulk zip, pickers) honours it without each call site knowing.
 * Both must allow it: the grid says whether the role may download at all, the
 * asset policy says whose files and whether a watermark is forced.
 */
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from './useAuth';
import { usePermissions } from './usePermissions';

export interface AssetPolicy {
  view_own: boolean;
  view_others: boolean;
  download_own: boolean;
  download_others: boolean;
  force_watermark_on_download: boolean;
}

const FALLBACK: AssetPolicy = {
  view_own: true,
  view_others: true,
  download_own: false,
  download_others: false,
  force_watermark_on_download: true,
};

let cache: { uid: string; pol: AssetPolicy } | null = null;

export function useAssetPolicy(): { policy: AssetPolicy; loading: boolean } {
  const { user } = useAuth();
  const { can, loading: permsLoading } = usePermissions();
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

  // While permissions are still loading we do not claim download rights.
  const roleMayDownload = permsLoading ? false : can('assets', 'download');
  const effective: AssetPolicy = roleMayDownload
    ? policy
    : { ...policy, download_own: false, download_others: false };

  return { policy: effective, loading: loading || permsLoading };
}

export function clearAssetPolicyCache() { cache = null; }
