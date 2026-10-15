/**
 * Admin sign-in strength decision (AAL2 = password/Google/link PLUS a passed
 * authenticator code in THIS session). Pure, so it can be tested.
 *
 * - enforce=false  → never blocks; reports 'would_challenge' / 'would_enroll'
 *                    so the check can be observed before it is switched on.
 * - enforce=true   → 'challenge' (has a verified factor, session not stepped up)
 *                    or 'enroll' (no verified factor at all).
 */
export type AalLevel = 'aal1' | 'aal2' | null | undefined;

export type AdminAalDecision =
  | 'ok'
  | 'challenge'
  | 'enroll'
  | 'would_challenge'
  | 'would_enroll';

export function decideAdminAal(input: {
  isAdmin: boolean;
  enforce: boolean;
  currentLevel: AalLevel;
  hasVerifiedFactor: boolean;
}): AdminAalDecision {
  if (!input.isAdmin) return 'ok';
  if (input.currentLevel === 'aal2') return 'ok';
  const need = input.hasVerifiedFactor ? 'challenge' : 'enroll';
  if (!input.enforce) return need === 'challenge' ? 'would_challenge' : 'would_enroll';
  return need;
}
