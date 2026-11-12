import type { AppRole } from '@/hooks/useRole';

export type RoleDefinition = {
  value: AppRole;
  label: string;
  description: string;
  group: 'External' | 'Internal staff' | 'Administration';
};

export const ROLE_DEFINITIONS: readonly RoleDefinition[] = [
  { value: 'user', label: 'User', description: 'Outside helper with limited access', group: 'External' },
  { value: 'patient', label: 'Patient', description: 'Sees only their own care through the patient portal', group: 'External' },
  { value: 'doctor', label: 'Doctor / Dentist', description: 'Clinical care and treatment work', group: 'External' },
  { value: 'clinic', label: 'Clinic', description: 'Runs the clinic and its projects', group: 'External' },
  { value: 'lab', label: 'Lab', description: 'Partner lab and its projects', group: 'External' },
  { value: 'coordinator', label: 'Coordinator', description: 'Keeps projects moving and organised', group: 'Internal staff' },
  { value: 'receptionist', label: 'Receptionist', description: 'Appointments and front-desk work', group: 'Internal staff' },
  { value: 'customer_agent', label: 'Customer agent', description: 'Case and client support', group: 'Internal staff' },
  { value: 'accounts', label: 'Accounts', description: 'Billing and financial work', group: 'Internal staff' },
  { value: 'sales', label: 'Sales', description: 'Sales and client contacts', group: 'Internal staff' },
  { value: 'production', label: 'Production', description: 'Makes the lab work, stage by stage', group: 'Internal staff' },
  { value: 'dispatch', label: 'Dispatch', description: 'Packing, sending and delivery', group: 'Internal staff' },
  { value: 'designer', label: 'Designer', description: 'Design work and approvals', group: 'Internal staff' },
  { value: 'admin', label: 'Admin', description: 'Full control of the whole system', group: 'Administration' },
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

/** Friendly display name for a role key ("customer_agent" → "Customer agent"). */
export const roleLabel = (role: string | null | undefined): string => {
  if (!role) return 'User';
  const known = roleDefinition(role)?.label;
  if (known) return known;
  const words = role.replace(/[_-]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : 'User';
};

/** Record kind changes the records offered, never the roles offered. */
export const rolesForRecordKind = (_recordKind?: string | null) => ROLE_DEFINITIONS;

export const RECORD_KIND_ROLE_EXPLANATION =
  'The type of record only changes what you can link to, not which roles are available.';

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
