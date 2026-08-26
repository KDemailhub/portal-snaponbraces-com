/**
 * Ceph calibration unlock — a shared password gate, not authentication.
 *
 * It exists only to keep casual users out of the soft-tissue response ratios and
 * growth increment tables. The comparison happens on the server so no password
 * string ever ships in the browser bundle, and the answer is pass/fail only.
 */
import { createServerFn } from '@tanstack/react-start';
import { requireSupabaseAuth } from '@/integrations/supabase/auth-middleware';
import { createHash, timingSafeEqual } from 'node:crypto';

export const verifyCephUnlock = createServerFn({ method: 'POST' })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { password: string }) => ({ password: String(data?.password ?? '') }))
  .handler(({ data }) => {
    const expected = process.env['CEPH_ADMIN_PASSWORD'];
    if (!expected) return { ok: false as const, reason: 'unset' as const };
    // hash both sides first: timingSafeEqual throws on a length mismatch
    const a = createHash('sha256').update(data.password, 'utf8').digest();
    const b = createHash('sha256').update(expected, 'utf8').digest();
    return { ok: timingSafeEqual(a, b), reason: 'checked' as const };
  });
