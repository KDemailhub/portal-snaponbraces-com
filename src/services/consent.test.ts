import { beforeEach, describe, expect, it, vi } from 'vitest';
const db = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: db }));
import { finalizeConsent } from './consent';
describe('atomic consent finalisation', () => {
  beforeEach(() => vi.clearAllMocks());
  it('uses one transaction for verification, signature and draft state', async () => {
    db.rpc.mockResolvedValue({ data: { id: 'signature-1' }, error: null });
    const payload = { consent_id: 'draft-1', patient_id: 'project-1', otp_id: 'challenge-1', code: '123456' };
    expect(await finalizeConsent(payload)).toBe('signature-1');
    expect(db.rpc).toHaveBeenCalledWith('finalize_consent_signature', { _payload: payload });
  });
  it('does not report a signature after a rejected transaction', async () => {
    db.rpc.mockResolvedValue({ data: null, error: { message: 'Guardian required' } });
    await expect(finalizeConsent({})).rejects.toThrow('Guardian required');
  });
});