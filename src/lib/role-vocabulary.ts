import type { AppRole } from '@/hooks/useRole';

export type RoleDefinition = {
  value: AppRole;
  label: string;
  description: string;
  group: 'External' | 'Internal staff' | 'Administration';
};

export const ROLE_DEFINITIONS: readonly RoleDefinition[] = [
  { value: 'user', label: 'User', description: 'General external collaborator', group: 'External' },
  { value: 'patient', label: 'Patient', description: 'Patient portal access only', group: 'External' },
  { value: 'doctor', label: 'Doctor / Dentist', description: 'Clinical care and treatment work', group: 'External' },
  { value: 'clinic', label: 'Clinic', description: 'Clinic operations and linked projects', group: 'External' },
  { value: 'lab', label: 'Lab', description: 'Partner lab work and linked projects', group: 'External' },
  { value: 'coordinator', label: 'Coordinator', description: 'Operational coordination across projects', group: 'Internal staff' },
  { value: 'receptionist', label: 'Receptionist', description: 'Appointments and front-desk work', group: 'Internal staff' },
  { value: 'customer_agent', label: 'Customer agent', description: 'Case and client support', group: 'Internal staff' },
  { value: 'accounts', label: 'Accounts', description: 'Billing and financial work', group: 'Internal staff' },
  { value: 'sales', label: 'Sales', description: 'CRM and sales work', group: 'Internal staff' },
  { value: 'production', label: 'Production', description: 'Manufacturing and production stages', group: 'Internal staff' },
  { value: 'dispatch', label: 'Dispatch', description: 'Shipping and logistics', group: 'Internal staff' },
  { value: 'designer', label: 'Designer', description: 'Design work and approvals', group: 'Internal staff' },
  { value: 'admin', label: 'Admin', description: 'Full platform administration', group: 'Administration' },
] as const;

export const ROLE_GROUPS = ['External', 'Internal staff', 'Administration'].map((label) => ({
  label,
  roles: ROLE_DEFINITIONS.filter((role) => role.group === label),
}));

export const PROVISIONABLE_ROLE_KEYS: readonly AppRole[] = [
  'user', 'clinic', 'lab', 'doctor', 'coordinator', 'production', 'dispatch',
  'designer', 'accounts', 'sales', 'customer_agent', 'admin',
];

/** Internal-team roles; never held by members of client (clinic/lab) organisations. */
export const INTERNAL_ROLE_KEYS: readonly AppRole[] = [
  'admin', 'coordinator', 'designer', 'production', 'dispatch', 'accounts', 'sales', 'customer_agent',
];

export const roleDefinition = (role: string) =>
  ROLE_DEFINITIONS.find((definition) => definition.value === role);

/** Record kind changes the records offered, never the roles offered. */
export const rolesForRecordKind = (_recordKind?: string | null) => ROLE_DEFINITIONS;

export const RECORD_KIND_ROLE_EXPLANATION =
  'The record kind changes which records you can attach, not which roles are available.';

/** Badge tints per role — shared so every people list reads the same. */
export const ROLE_COLORS: Record<string, string> = {
  admin: 'bg-destructive/10 text-destructive',
  coordinator: 'bg-primary/10 text-primary',
  receptionist: 'bg-primary/10 text-primary',
  production: 'bg-warning/10 text-warning',
  designer: 'bg-destructive/10 text-destructive',
  dispatch: 'bg-info/10 text-info',
  accounts: 'bg-success/10 text-success',
  sales: 'bg-info/10 text-info',
  customer_agent: 'bg-info/10 text-info',
  lab: 'bg-warning/10 text-warning',
  clinic: 'bg-success/10 text-success',
  doctor: 'bg-success/10 text-success',
  user: 'bg-muted text-muted-foreground',
};
