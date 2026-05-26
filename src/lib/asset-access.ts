/**
 * asset-access — single source of truth for per-asset view/download/watermark
 * decisions. Combines the user's resolved AssetPolicy with per-asset ownership
 * (uploaded_by). Admin always bypasses.
 */
import type { AssetPolicy } from '@/hooks/useAssetPolicy';

export interface AssetAccessInput {
  uploaded_by?: string | null;
}

export interface AssetAccess {
  isOwner: boolean;
  canView: boolean;
  canDownload: boolean;
  mustWatermark: boolean;
}

export function resolveAssetAccess(
  asset: AssetAccessInput | null | undefined,
  currentUserId: string | null | undefined,
  policy: AssetPolicy,
  isAdmin: boolean,
): AssetAccess {
  if (isAdmin) {
    return { isOwner: true, canView: true, canDownload: true, mustWatermark: false };
  }
  const isOwner = !!(currentUserId && asset?.uploaded_by && asset.uploaded_by === currentUserId);
  const canView = isOwner ? policy.view_own : policy.view_others;
  const canDownload = isOwner ? policy.download_own : policy.download_others;
  const mustWatermark = policy.force_watermark_on_download || !isOwner;
  return { isOwner, canView, canDownload, mustWatermark };
}