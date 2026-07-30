/**
 * Permission resource registry — declares optional sub-module resources
 * for each (module, action) tuple. Modules without an entry stay compact
 * in the matrix UI; their permissions remain module-wide only.
 *
 * Keep this file as the single source of truth for the UI; the server-side
 * `has_permission(_user, _module, _action, _resource)` mirrors the precedence
 * (resource deny > module deny > resource grant > module grant).
 */
import type { PermModule, PermAction } from '@/hooks/usePermissions';

export interface ResourceDef {
  key: string;
  label: string;
}

type Key = `${PermModule}.${PermAction}`;

export const PERMISSION_RESOURCES: Partial<Record<Key, ResourceDef[]>> = {
  'invoicing.approve': [
    { key: 'invoice', label: 'Invoice' },
    { key: 'estimate', label: 'Estimate' },
    { key: 'expense', label: 'Expense' },
    { key: 'receipt', label: 'Receipt' },
    { key: 'credit_note', label: 'Credit note' },
  ],
  'invoicing.edit': [
    { key: 'invoice', label: 'Invoice' },
    { key: 'estimate', label: 'Estimate' },
    { key: 'catalog', label: 'Product catalog' },
    { key: 'expense', label: 'Expense' },
    { key: 'receipt', label: 'Receipt' },
  ],
  'clinical.edit': [
    { key: 'findings', label: 'Findings' },
    { key: 'notes', label: 'Notes' },
    { key: 'procedures', label: 'Procedures' },
    { key: 'consents', label: 'Consents' },
  ],
  'production.edit': [
    { key: 'job', label: 'Production job' },
    { key: 'dispatch', label: 'Dispatch' },
    { key: 'inventory', label: 'Inventory' },
  ],
  'production.view': [
    { key: 'report', label: 'Diagnostic report' },
    { key: 'design', label: 'Raw design files' },
  ],
  'production.approve': [
    { key: 'report', label: 'Approve report → request production' },
  ],
  'production.create': [
    { key: 'request', label: 'Submit production request' },
  ],
  'settings.administer': [
    { key: 'presets', label: 'Presets' },
    { key: 'templates', label: 'Templates' },
    { key: 'users', label: 'Users' },
    { key: 'manual', label: 'Help manual' },
  ],
};

export function getResourcesFor(module: PermModule, action: PermAction): ResourceDef[] {
  return PERMISSION_RESOURCES[`${module}.${action}` as Key] ?? [];
}

export function hasResources(module: PermModule, action: PermAction): boolean {
  return getResourcesFor(module, action).length > 0;
}
