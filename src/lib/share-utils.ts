/**
 * Share link utilities — ensures all public share URLs use the custom domain
 * instead of the preview/lovable domain.
 */

export const SHARE_BASE_URL = 'https://portal.snaponbraces.in';

/** For clipboard copy operations — always uses the production domain */
export function getShareUrl(path: string, token: string): string {
  return `${SHARE_BASE_URL}/${path}/${token}`;
}

/** For in-app navigation — uses current origin so it works in preview too */
export function getInAppShareUrl(path: string, token: string): string {
  return `/${path}/${token}`;
}
