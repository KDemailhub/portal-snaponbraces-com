import { describe, it, expect } from 'vitest';
import { canOpenRoute, routeKeyFor, canOpenRouteWithGrants } from './route-access';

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

describe('grid-backed page access', () => {
  it('maps a concrete path to its grid key', () => {
    expect(routeKeyFor('/billing/9f0b-1234')).toBe('/billing/$invoiceId');
    expect(routeKeyFor('/billing/expenses')).toBe('/billing/expenses');
    expect(routeKeyFor('/billing/expenses/')).toBe('/billing/expenses');
    expect(routeKeyFor('/profile')).toBeNull();
  });

  it('asks the saved grid, not the role table', () => {
    const granted = new Set(['/billing/expenses']);
    const isGranted = (k: string) => granted.has(k);
    // clinic has no expenses row in ROUTE_ROLES, but a saved switch decides.
    expect(canOpenRouteWithGrants('clinic', '/billing/expenses', isGranted)).toBe(true);
    expect(canOpenRouteWithGrants('accounts', '/billing/receipts', isGranted)).toBe(false);
  });

  it('keeps admin areas and unknown pages behaving as before', () => {
    const none = () => false;
    expect(canOpenRouteWithGrants('accounts', '/admin/ai-usage', none)).toBe(false);
    expect(canOpenRouteWithGrants('admin', '/billing/expenses', none)).toBe(true);
    expect(canOpenRouteWithGrants('clinic', '/profile', none)).toBe(true);
  });
});

import { describe as d2, it as i2, expect as e2 } from 'vitest';
import { canOpenRoute as cor } from './route-access';
d2('clinical notes list', () => {
  i2('clinic users cannot open the clinical notes list', () => {
    e2(cor('clinic', '/clinical-notes')).toBe(false);
  });
});
