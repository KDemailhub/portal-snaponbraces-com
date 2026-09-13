import { describe, it, expect } from 'vitest';
import { canOpenRoute } from './route-access';

describe('canOpenRoute', () => {
  it('admin can open anything', () => {
    expect(canOpenRoute('admin', '/appointments')).toBe(true);
    expect(canOpenRoute('admin', '/admin/health')).toBe(true);
  });

  it('blocks the clinic dead ends we found live', () => {
    expect(canOpenRoute('clinic', '/appointments')).toBe(false);
    expect(canOpenRoute('clinic', '/appointments?request_id=abc')).toBe(false);
    expect(canOpenRoute('clinic', '/kanban')).toBe(false);
    expect(canOpenRoute('clinic', '/crm')).toBe(false);
  });

  it('keeps what the role really has', () => {
    expect(canOpenRoute('clinic', '/billing')).toBe(true);
    expect(canOpenRoute('clinic', '/assets')).toBe(true);
    expect(canOpenRoute('doctor', '/appointments')).toBe(true);
  });

  it('matches id segments', () => {
    expect(canOpenRoute('clinic', '/patient/9f0b')).toBe(true);
    expect(canOpenRoute('clinic', '/plan/9f0b')).toBe(false);
    expect(canOpenRoute('doctor', '/plan/9f0b')).toBe(true);
  });

  it('never blocks pages it does not know, and never allows admin areas', () => {
    expect(canOpenRoute('lab', '/profile')).toBe(true);
    expect(canOpenRoute('lab', '/admin/roles')).toBe(false);
  });

  it('no role means no link', () => {
    expect(canOpenRoute(null, '/billing')).toBe(false);
  });
});
