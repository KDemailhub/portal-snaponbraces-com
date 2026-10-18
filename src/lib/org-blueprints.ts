/**
 * Starting module sets for the guided organisation setup. A blueprint is only a
 * pre-ticked suggestion the administrator reviews; the saved set is exactly what
 * was ticked. Business kind never grants anything by itself.
 */
export type OrgKind = 'clinic' | 'lab' | 'company';

export const SETUP_MODULES: Array<{ key: string; label: string; hint: string }> = [
  { key: 'clinical', label: 'Clinical records', hint: 'Patients, notes, procedures' },
  { key: 'appointments', label: 'Appointments', hint: 'Diary and bookings' },
  { key: 'case_planning', label: 'Case planning', hint: 'Send cases, view plans' },
  { key: 'aligner_manufacturing', label: 'Aligner manufacturing', hint: 'Order aligners, see production status' },
  { key: 'aligner_tracking', label: 'Aligner tracking', hint: 'Wear schedule, patient link' },
  { key: 'storefront', label: 'Shop', hint: 'Buy products from Snapon Braces' },
  { key: 'invoicing', label: 'Billing', hint: 'Bills and estimates' },
  { key: 'inventory', label: 'Stock', hint: 'Own stockroom' },
  { key: 'communications', label: 'Messages', hint: '' },
  { key: 'assets', label: 'Files', hint: '' },
  { key: 'kanban', label: 'Task board', hint: '' },
  { key: 'presets', label: 'Price lists and templates', hint: '' },
  { key: 'terminology', label: 'Terminology', hint: '' },
  { key: 'tools', label: 'Tools', hint: '' },
  { key: 'kiosk', label: 'Check-in kiosk', hint: '' },
  { key: 'audit', label: 'Activity log', hint: '' },
  { key: 'vendor', label: 'Vendors', hint: '' },
  { key: 'production', label: 'Production (internal lab work)', hint: 'Only for labs that make things' },
  { key: 'design', label: 'Design (internal)', hint: 'Only for labs that design' },
  { key: 'dispatch', label: 'Dispatch', hint: '' },
];

const BASE = ['communications', 'assets', 'kanban', 'presets', 'terminology', 'invoicing'];

export const BLUEPRINTS: Record<OrgKind, string[]> = {
  clinic: [...BASE, 'clinical', 'appointments', 'case_planning', 'aligner_manufacturing', 'aligner_tracking', 'storefront', 'inventory'],
  lab: [...BASE, 'case_planning', 'aligner_manufacturing', 'storefront'],
  company: [...BASE, 'storefront'],
};

export const KIND_LABEL: Record<OrgKind, string> = {
  clinic: 'Clinic — treats patients',
  lab: 'Lab / planning client — sends cases for plans or aligners',
  company: 'Company / distributor — buys products only',
};

export function blueprintFor(kind: OrgKind): string[] {
  return [...BLUEPRINTS[kind]];
}

/** Errors that block saving; empty array = ready. */
export function validateSetup(v: { name: string; modules: string[]; currency: string; prefix: string }): string[] {
  const errs: string[] = [];
  if (!v.name.trim()) errs.push('Name is required.');
  if (v.modules.length === 0) errs.push('Choose at least one module.');
  if (v.currency && !/^[A-Z]{3}$/.test(v.currency.trim().toUpperCase())) errs.push('Currency must be a 3-letter code such as USD, INR or TZS.');
  if (v.prefix && !/^[A-Z0-9]{2,8}$/.test(v.prefix.trim().toUpperCase())) errs.push('Bill prefix must be 2–8 letters or digits.');
  return errs;
}
