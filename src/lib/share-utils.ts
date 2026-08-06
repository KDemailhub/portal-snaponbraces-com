/**
 * Share link utilities — ensures all public share URLs use the custom domain
 * instead of the preview/lovable domain.
 *
 * Base URL is sourced from `VITE_PUBLIC_SHARE_BASE_URL` so a workspace
 * transfer / rebrand only needs to update one env var (not grep-replace).
 */

const ENV_BASE = (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_PUBLIC_SHARE_BASE_URL) as string | undefined;

// Production custom domain currently published at inkd.snaponbraces.com.
// Override via VITE_PUBLIC_SHARE_BASE_URL when switching to a new domain
// (e.g. secure.snaponbraces.com) — no code change required.
export const SHARE_BASE_URL = (ENV_BASE && ENV_BASE.trim()) || 'https://inkd.snaponbraces.com';

/**
 * Returns the public-facing base URL for any link given to a patient or
 * external recipient. Uses the production custom domain everywhere except
 * when running on localhost (developer machine), so QR stickers, share
 * dialogs, and notification emails never expose `*.lovableproject.com` /
 * `*.lovable.app` URLs (which would force the recipient through the editor's
 * "Request access" screen).
 */
const LOVABLE_HOST_RE = /(^|\.)(lovable\.app|lovableproject\.com|lovable\.dev)$/i;

/** True for hosts we must never hand to a patient / external recipient. */
export function isEditorHost(host: string): boolean {
  return LOVABLE_HOST_RE.test(host);
}

export function getPublicBaseUrl(): string {
  if (typeof window === 'undefined') return SHARE_BASE_URL;
  const host = window.location.hostname;
  // Developer machine — keep localhost so local flows work.
  if (host === 'localhost' || host === '127.0.0.1') return window.location.origin;
  // Any real custom domain the app is actually served from wins, so moving the
  // app to a new domain needs no code or env change.
  if (!isEditorHost(host)) return window.location.origin;
  // Preview / editor hosts fall back to the configured production domain.
  return SHARE_BASE_URL;
}

/** For clipboard copy operations — always uses the production domain */
export function getShareUrl(path: string, token: string): string {
  return `${SHARE_BASE_URL}/${path}/${token}`;
}

/** Build a full public URL (custom domain) for any in-app path. */
export function getPublicUrl(path: string): string {
  const clean = path.startsWith('/') ? path : `/${path}`;
  return `${getPublicBaseUrl()}${clean}`;
}

/** For in-app navigation — uses current origin so it works in preview too */
export function getInAppShareUrl(path: string, token: string): string {
  return `/${path}/${token}`;
}
