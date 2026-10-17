import { beforeEach, describe, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({ patient: {} as Record<string, unknown>, writes: vi.fn(), signed: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client.server', () => ({ supabaseAdmin: {
  from: (table: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ['select','eq','not','order','limit']) q[m] = () => q;
    q.insert = q.update = (...args: unknown[]) => { f.writes(table, ...args); return q; };
    q.maybeSingle = q.single = async () => ({ data: table === 'patients' ? f.patient : table === 'patient_companion_records' ? { id: 'record', patient_id: 'patient', storage_path: 'patient/test.jpg' } : null, error: null });
    q.then = (resolve: (v: unknown) => unknown) => Promise.resolve({ data: null, error: null }).then(resolve);
    return q;
  },
  rpc: (...args: unknown[]) => f.rpc(...args),
  storage: { from: () => ({ createSignedUrl: f.signed, upload: f.writes }) },
} }));
vi.mock('@/lib/rate-limit.server', () => ({ guardPublicToken: async () => {}, checkRateLimit: async () => ({ ok: true }), registerFailedPin: async () => {} }));
vi.mock('@/lib/practice-tz.server', () => ({ getPracticeTz: async () => 'Asia/Kolkata' }));

import { handleGetCompanionAssetUrl } from './get-companion-asset-url.server';
import { handlePortalPhotoUpload, handlePortalSignPaths } from './portal-photo-upload.server';
import { handleAppointmentCompanionRequest } from './appointment-companion-request.server';
import { handleCompanionCounterRespond } from './appointment-companion-counter-respond.server';
import { handleMintCompanionBookingLink } from './appointment-companion-mint-booking-link.server';
import { requireCompanionAccess, requireCompanionBookingAccess } from './companion-access.server';

const calls = {
  'record signing': () => handleGetCompanionAssetUrl({ token: 'synthetic-token', record_id: 'record' }),
  'photo signing': () => handlePortalSignPaths({ token: 'synthetic-token', paths: ['patient/test.jpg'] }),
  'photo upload': () => handlePortalPhotoUpload({ token: 'synthetic-token', mime: 'image/jpeg', file_base64: 'YQ=='.repeat(30) }),
  'appointment request': () => handleAppointmentCompanionRequest({ token: 'synthetic-token', appointment_id: 'appointment', request_type: 'cancel', reason: 'Synthetic check' }),
  'counter response': () => handleCompanionCounterRespond({ token: 'synthetic-token', request_id: 'request', action: 'decline' }),
  'booking mint': () => handleMintCompanionBookingLink({ token: 'synthetic-token' }),
};

describe('companion guard on every server path', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    f.patient = { id: 'patient', archived_at: null, share_token_allow_self_booking: true };
    f.signed.mockResolvedValue({ data: { signedUrl: 'https://example.test/signed' }, error: null });
    f.rpc.mockImplementation(async (name: string) => {
      if (name === 'companion_access') {
        const error = f.patient.archived_at ? 'revoked' : f.patient.share_token_revoked_at ? 'revoked' : f.patient.share_token_expires_at ? 'expired' : f.patient.share_token_pin_hash ? 'pin_required' : null;
        return { data: error ? { error } : { patient_id: 'patient' }, error: null };
      }
      return { data: null, error: null };
    });
  });
  for (const [name, call] of Object.entries(calls)) {
    it(`${name} refuses an archived parent before side effects`, async () => {
      f.patient.archived_at = '2026-10-17T07:00:00Z';
      await expect(call()).rejects.toThrow('revoked');
      expect(f.writes).not.toHaveBeenCalled();
      expect(f.signed).not.toHaveBeenCalled();
    });
  }
  for (const name of ['record signing', 'photo signing', 'photo upload'] as const) {
    it(`${name} cannot bypass a required PIN`, async () => {
      f.patient.share_token_pin_hash = 'synthetic-hash';
      await expect(calls[name]()).rejects.toThrow('pin_required');
      expect(f.signed).not.toHaveBeenCalled();
      expect(f.writes).not.toHaveBeenCalled();
    });
  }
  it('the same active link can still sign its own photo', async () => {
    const result = await calls['photo signing']();
    expect(result.urls['patient/test.jpg']).toBe('https://example.test/signed');
  });
  for (const error of ['revoked', 'expired', 'pin_required', 'bad_pin']) {
    it(`propagates SQL ${error} without permitting companion access`, async () => {
      f.rpc.mockResolvedValue({ data: { error }, error: null });
      await expect(requireCompanionAccess('synthetic-token', '1234')).rejects.toThrow(error);
    });
    it(`derived booking cannot bypass parent ${error}`, async () => {
      f.rpc.mockResolvedValue({ data: { error }, error: null });
      await expect(requireCompanionBookingAccess({ scope: 'patient_companion', patient_id: 'patient', parent_companion_token_hash: 'original-token-hash' }, '1234')).rejects.toThrow(error);
    });
  }
  it('rejects legacy unbound companion bookings without guessing parent credentials', async () => {
    await expect(requireCompanionBookingAccess({ scope: 'patient_companion', patient_id: 'patient', parent_companion_token_hash: null })).rejects.toThrow('revoked');
    expect(f.rpc).not.toHaveBeenCalled();
  });
  it('passes the current PIN and exact parent binding to the SQL booking check', async () => {
    f.rpc.mockResolvedValue({ data: { patient_id: 'patient' }, error: null });
    await requireCompanionBookingAccess({ scope: 'patient_companion', patient_id: 'patient', parent_companion_token_hash: 'original-token-hash' }, '1234');
    expect(f.rpc).toHaveBeenCalledWith('companion_booking_access', { _patient_id: 'patient', _parent_hash: 'original-token-hash', _pin: '1234' });
  });
  it('does not apply companion credentials to independent provider bookings', async () => {
    await requireCompanionBookingAccess({ scope: 'provider', patient_id: null, parent_companion_token_hash: null });
    expect(f.rpc).not.toHaveBeenCalled();
  });
  it('fails closed on a database error', async () => {
    f.rpc.mockResolvedValue({ data: null, error: { message: 'unavailable' } });
    await expect(requireCompanionAccess('synthetic-token')).rejects.toThrow('lookup_failed');
  });
});