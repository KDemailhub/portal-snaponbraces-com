/**
 * Setup templates: the default way to say "what kind of person is this".
 * A template only pre-fills the base role and organisation role; it grants
 * nothing new. Freehand roles remain available below the templates.
 */
import type { AppRole } from '@/hooks/useRole';
import { INTERNAL_ROLE_KEYS } from '@/lib/role-vocabulary';

export type OrgRoleKey = 'viewer' | 'member' | 'admin' | 'owner';

export type RoleTemplate = {
  key: string;
  label: string;
  description: string;
  audience: 'client' | 'internal';
  globalRole: AppRole;
  orgRole: OrgRoleKey;
};

export const ROLE_TEMPLATES: readonly RoleTemplate[] = [
  { key: 'client_owner', label: 'Clinic owner', description: 'Runs the practice account; can add their own people', audience: 'client', globalRole: 'clinic', orgRole: 'owner' },
  { key: 'client_admin', label: 'Clinic administrator', description: 'Manages requests, tracking and patient links for the practice', audience: 'client', globalRole: 'clinic', orgRole: 'admin' },
  { key: 'client_doctor', label: 'Doctor', description: 'Clinical work on the practice’s own projects', audience: 'client', globalRole: 'doctor', orgRole: 'member' },
  { key: 'client_front_desk', label: 'Front desk', description: 'Appointments, requests and patient links', audience: 'client', globalRole: 'clinic', orgRole: 'member' },
  { key: 'staff_coordinator', label: 'Coordinator', description: 'Internal case coordination', audience: 'internal', globalRole: 'coordinator', orgRole: 'member' },
  { key: 'staff_designer', label: 'Designer', description: 'Internal planning and design', audience: 'internal', globalRole: 'designer', orgRole: 'member' },
  { key: 'staff_production', label: 'Production', description: 'Internal manufacturing', audience: 'internal', globalRole: 'production', orgRole: 'member' },
  { key: 'staff_dispatch', label: 'Dispatch', description: 'Internal shipping', audience: 'internal', globalRole: 'dispatch', orgRole: 'member' },
  { key: 'staff_accounts', label: 'Accounts', description: 'Internal billing', audience: 'internal', globalRole: 'accounts', orgRole: 'member' },
  { key: 'staff_sales', label: 'Sales', description: 'Sales and client contacts', audience: 'internal', globalRole: 'sales', orgRole: 'member' },
];

/** Client organisations (clinic/lab) get client templates; others get internal ones. */
export const isClientOrgKind = (kind?: string | null) => ['clinic', 'lab'].includes((kind ?? '').toLowerCase());

export const templatesForOrgKind = (kind?: string | null) =>
  ROLE_TEMPLATES.filter((t) => (isClientOrgKind(kind) ? t.audience === 'client' : t.audience === 'internal'));

export const roleAllowedForOrgKind = (role: string, kind?: string | null) =>
  !(isClientOrgKind(kind) && INTERNAL_ROLE_KEYS.includes(role as AppRole));
