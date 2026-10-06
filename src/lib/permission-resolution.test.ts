import { describe, expect, it } from 'vitest';
import { resolvePermissionKeys } from './permission-resolution';

describe('saved permission exception precedence', () => {
  it('specific allow overrides a general deny, matching the database', () => {
    expect(resolvePermissionKeys(new Set(), new Map([
      ['invoicing.edit', false], ['invoicing.edit.invoice', true],
    ]), 'invoicing', 'edit', 'invoice')).toBe(true);
  });
  it('specific deny overrides a general allow', () => {
    expect(resolvePermissionKeys(new Set(), new Map([
      ['invoicing.edit', true], ['invoicing.edit.invoice', false],
    ]), 'invoicing', 'edit', 'invoice')).toBe(false);
  });
  it('general deny overrides a resource grant that is not an exception', () => {
    expect(resolvePermissionKeys(new Set(['invoicing.edit.invoice']),
      new Map([['invoicing.edit', false]]), 'invoicing', 'edit', 'invoice')).toBe(false);
  });
  it('general allow overrides absence of a role grant', () => {
    expect(resolvePermissionKeys(new Set(), new Map([['invoicing.edit', true]]), 'invoicing', 'edit', 'invoice')).toBe(true);
  });
  it('role resource grant does not grant the entire module', () => {
    expect(resolvePermissionKeys(new Set(['invoicing.edit.invoice']), new Map(), 'invoicing', 'edit')).toBe(false);
  });
  it('combines general and resource role grants when no exceptions exist', () => {
    expect(resolvePermissionKeys(new Set(['invoicing.edit']), new Map(), 'invoicing', 'edit', 'invoice')).toBe(true);
    expect(resolvePermissionKeys(new Set(['invoicing.edit.invoice']), new Map(), 'invoicing', 'edit', 'invoice')).toBe(true);
  });
  it('denies unknown permissions', () => {
    expect(resolvePermissionKeys(new Set(), new Map(), 'finance', 'edit')).toBe(false);
  });
});