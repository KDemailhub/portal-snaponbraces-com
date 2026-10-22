import { describe, expect, it, vi } from 'vitest';
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {} }));
vi.mock('@/lib/send-transactional-email.server', () => ({ handleSendTransactionalEmail: vi.fn() }));
import { validateSendConsentOtp, handleSendConsentOtp } from './send-consent-otp.server';
describe('consent verification authority', () => {
  it('rejects SMS instead of pretending to deliver a code', () => {
    expect(() => validateSendConsentOtp({ patientId: 'project', channel: 'sms', destination: '+255123', signerName: 'Signer', renderedHtml: 'Document' })).toThrow('Email verification only');
  });
  it('requires the exact document and signer for the challenge', () => {
    expect(() => validateSendConsentOtp({ patientId: 'project', channel: 'email', destination: 'test@example.com' })).toThrow('Document and signer are required');
  });
  it('fails closed when the caller cannot access the project', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: false, error: null });
    await expect(handleSendConsentOtp({ patientId: 'project', channel: 'email', destination: 'test@example.com', signerName: 'Signer', renderedHtml: 'Document' }, { userId: 'doctor', supabase: { rpc } as never })).rejects.toThrow('Consent signing is not permitted');
  });
});