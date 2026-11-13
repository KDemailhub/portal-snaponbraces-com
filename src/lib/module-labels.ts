/**
 * module-labels — the plain names people see for each part of the app.
 *
 * Display only: the keys are the permission/organisation switch keys and are
 * never changed here. Unknown keys fall back to their words ("foo_bar" →
 * "Foo bar") so a new area still reads sensibly.
 */
const MODULE_LABELS: Record<string, string> = {
  clinical: 'Clinical records',
  design: 'Design',
  production: 'Production',
  dispatch: 'Dispatch',
  invoicing: 'Billing',
  finance: 'Finance',
  crm: 'Contacts',
  communications: 'Messages',
  assets: 'Files',
  kanban: 'Status Board',
  audit: 'Activity history',
  settings: 'Settings',
  presets: 'Forms & lists',
  kiosk: 'Check-in kiosk',
  inventory: 'Inventory',
  knowledge: 'Knowledge base',
  vendor: 'Vendors',
  analytics: 'Reports',
  appointments: 'Appointments',
  tools: 'Tools',
  critical_transitions: 'Important status changes',
  storefront: 'Shop',
  sharing: 'Sharing links',
  delegation: 'Handing over work',
  aligner_tracking: 'Aligner tracking',
  case_planning: 'Case requests & plans',
  aligner_manufacturing: 'Aligner making',
  route: 'Pages',
};

export function moduleLabel(key: string | null | undefined): string {
  if (!key) return 'This area';
  const known = MODULE_LABELS[key];
  if (known) return known;
  const words = key.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'This area';
}
