/**
 * Share-link PIN hashing.
 *
 * PINs are stored as `sha256:<hex>` so a database read never exposes the PIN
 * itself. Legacy rows stored the PIN in plaintext; `verifySharePin` still
 * accepts those (constant-time compare) so existing shared links keep working,
 * and callers may upgrade the stored value after a successful verification.
 */
const SALT = 'inkd-share-pin-v1';

export async function hashSharePin(pin: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${SALT}|${pin.trim()}`));
  const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return `sha256:${hex}`;
}

/** Length-independent, value-constant-time string compare. */
export function safeEqual(a: string, b: string): boolean {
  const av = new TextEncoder().encode(a);
  const bv = new TextEncoder().encode(b);
  let diff = av.length ^ bv.length;
  const len = Math.max(av.length, bv.length);
  for (let i = 0; i < len; i++) diff |= (av[i] ?? 0) ^ (bv[i] ?? 0);
  return diff === 0;
}

export function isHashedSharePin(stored: string | null | undefined): boolean {
  return typeof stored === 'string' && stored.startsWith('sha256:');
}

export async function verifySharePin(
  supplied: string | null | undefined,
  stored: string | null | undefined,
): Promise<boolean> {
  if (!stored) return true; // no PIN configured
  const pin = (supplied ?? '').trim();
  if (!pin) return false;
  if (isHashedSharePin(stored)) return safeEqual(await hashSharePin(pin), stored);
  return safeEqual(pin, stored.trim()); // legacy plaintext
}