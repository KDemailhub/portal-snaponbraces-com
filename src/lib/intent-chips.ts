/**
 * Role-scoped default chip suggestions for the Fluidic Command Hub.
 * Maps a logical role bucket to an ordered list of intent chips.
 * Chips can be glow-decorated by `useProactiveNudge` based on agent_alerts.
 */
export interface IntentChip {
  key: string;            // matches an INTENT_WIDGETS key when projectable
  label: string;
  hint?: string;          // utterance to send to classifier when clicked
  icon?: string;          // lucide icon name (resolved in component)
}

export const ROLE_CHIPS: Record<string, IntentChip[]> = {
  clinical: [
    { key: 'add_patient',             label: 'Add Patient',         hint: 'add a new patient',                           icon: 'UserPlus' },
    { key: 'log_finding',             label: 'Log Finding',         hint: 'log a clinical finding',                      icon: 'Stethoscope' },
    { key: 'check_schedule',          label: 'Check Schedule',      hint: 'show today schedule',                         icon: 'Calendar' },
    { key: 'start_aligner_treatment', label: 'Start Aligners',      hint: 'start aligner treatment',                     icon: 'Activity' },
    { key: 'brain_query',             label: 'Resources',           hint: 'search resources',                            icon: 'Brain' },
  ],
  patient: [
    { key: 'aligner_progress',        label: 'My Aligners',         hint: 'show my aligner progress',                    icon: 'Activity' },
    { key: 'brain_query',             label: 'Resources',           hint: 'search resources',                            icon: 'Brain' },
  ],
  production: [
    { key: 'asset_check',     label: 'Asset Check',     hint: 'check inventory',             icon: 'Package' },
    { key: 'capacity_view',   label: 'Load Heatmap',    hint: 'show production load',        icon: 'Activity' },
    { key: 'update_job_status', label: 'Update Status', hint: 'update job status',           icon: 'Workflow' },
    { key: 'brain_query',     label: 'Resources',       hint: 'search resources',            icon: 'Brain' },
  ],
  accounts: [
    { key: 'create_invoice',  label: 'Draft Invoice',   hint: 'create a new invoice',        icon: 'Receipt' },
    { key: 'view_full',       label: 'Aging Invoices',  hint: 'show overdue invoices',       icon: 'AlertTriangle' },
    { key: 'report_build',    label: 'Reports',         hint: 'report invoices last month',  icon: 'BarChart3' },
    { key: 'brain_query',     label: 'Resources',       hint: 'search resources',            icon: 'Brain' },
  ],
  admin: [
    { key: 'brain_query',     label: 'Resources',       hint: 'search resources',            icon: 'Brain' },
    { key: 'capacity_view',   label: 'Pulse Feed',      hint: 'show pulse feed',             icon: 'Activity' },
    { key: 'report_build',    label: 'Reports',         hint: 'report invoices last month',  icon: 'BarChart3' },
    { key: 'open_graph',      label: 'Connections Map', hint: 'show connections',                  icon: 'Network' },
    { key: 'add_patient',     label: 'Add Patient',     hint: 'add a new patient',           icon: 'UserPlus' },
    { key: 'create_invoice',  label: 'Draft Invoice',   hint: 'create a new invoice',        icon: 'Receipt' },
  ],
};

/** Buckets a granular role into a chip-bucket. */
export function roleBucket(role?: string | null): keyof typeof ROLE_CHIPS {
  if (!role) return 'clinical';
  if (['admin'].includes(role)) return 'admin';
  if (['accounts', 'sales'].includes(role)) return 'accounts';
  if (['production', 'designer', 'dispatch'].includes(role)) return 'production';
  if (['patient'].includes(role)) return 'patient';
  return 'clinical';
}

export function getRoleChips(role?: string | null): IntentChip[] {
  return ROLE_CHIPS[roleBucket(role)];
}
