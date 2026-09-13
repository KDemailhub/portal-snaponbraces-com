import { describe, expect, it } from 'vitest';
import {
  PROVISIONABLE_ROLE_KEYS,
  RECORD_KIND_ROLE_EXPLANATION,
  ROLE_DEFINITIONS,
  rolesForRecordKind,
} from './role-vocabulary';

describe('shared role vocabulary', () => {
  it('defines every role once', () => {
    const keys = ROLE_DEFINITIONS.map((role) => role.value);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('never derives or filters roles from record kind', () => {
    const baseline = rolesForRecordKind().map((role) => role.value);
    for (const kind of ['clinic', 'lab', 'company', 'doctor', 'vendor']) {
      expect(rolesForRecordKind(kind).map((role) => role.value)).toEqual(baseline);
    }
  });

  it('keeps every provisionable role in the shared vocabulary', () => {
    const known = new Set(ROLE_DEFINITIONS.map((role) => role.value));
    expect(PROVISIONABLE_ROLE_KEYS.every((role) => known.has(role))).toBe(true);
  });

  it('states the record-kind rule plainly', () => {
    expect(RECORD_KIND_ROLE_EXPLANATION).toContain('not which roles are available');
  });
});