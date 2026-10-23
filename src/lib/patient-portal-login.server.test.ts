import { describe, it, expect } from 'vitest';
import { assertCanCreatePatientLogin } from './patient-portal-login.server';

function sb(r: { admin?: boolean; clinical?: boolean; access?: boolean }) {
  return { rpc: async (fn: string) => ({ data: fn === 'has_role' ? !!r.admin : fn === 'has_permission' ? !!r.clinical : !!r.access, error: null }) } as any;
}
const P = '14e77d1b-cb82-4fdd-a1d0-4cb01932753c';

describe('who may create a patient login', () => {
  it('admin may', async () => { await expect(assertCanCreatePatientLogin(sb({ admin: true }), 'u', P)).resolves.toBeUndefined(); });
  it('staff with clinical access to the project may', async () => {
    await expect(assertCanCreatePatientLogin(sb({ clinical: true, access: true }), 'u', P)).resolves.toBeUndefined();
  });
  it('staff without clinical permission may not', async () => {
    await expect(assertCanCreatePatientLogin(sb({ access: true }), 'u', P)).rejects.toThrow();
  });
  it('clinical staff who cannot see the project may not', async () => {
    await expect(assertCanCreatePatientLogin(sb({ clinical: true }), 'u', P)).rejects.toThrow();
  });
});
