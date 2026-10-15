import { describe, it, expect } from 'vitest';
import { decideAdminAal } from './admin-aal';

describe('decideAdminAal', () => {
  it('admin with enrolled code but session not stepped up is challenged when enforced', () => {
    expect(decideAdminAal({ isAdmin: true, enforce: true, currentLevel: 'aal1', hasVerifiedFactor: true })).toBe('challenge');
  });
  it('the same admin is NOT blocked while enforcement is off', () => {
    expect(decideAdminAal({ isAdmin: true, enforce: false, currentLevel: 'aal1', hasVerifiedFactor: true })).toBe('would_challenge');
  });
  it('admin with no authenticator is sent to enrol when enforced', () => {
    expect(decideAdminAal({ isAdmin: true, enforce: true, currentLevel: 'aal1', hasVerifiedFactor: false })).toBe('enroll');
  });
  it('stepped-up admin session passes', () => {
    expect(decideAdminAal({ isAdmin: true, enforce: true, currentLevel: 'aal2', hasVerifiedFactor: true })).toBe('ok');
  });
  it('non-admins are never gated', () => {
    expect(decideAdminAal({ isAdmin: false, enforce: true, currentLevel: 'aal1', hasVerifiedFactor: false })).toBe('ok');
  });
});
