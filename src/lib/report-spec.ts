/**
 * report-spec — Schema-locked, AI-safe report specification.
 *
 * The AI returns a JSON spec matching `ReportSpec` (validated by Zod).
 * Only entities/columns in the allowlist below are accepted; anything else
 * is rejected before a query is built. Read-only — never mutates data.
 */
import { z } from 'zod';

// ─── Allowlist: entity → columns the report builder may select on ────────
export const REPORT_ENTITIES = {
  invoices: {
    label: 'Invoices',
    columns: ['display_id', 'patient_name', 'amount_usd', 'balance_due', 'status', 'created_at', 'due_date', 'currency_local'] as const,
    date_field: 'created_at',
    numeric_fields: ['amount_usd', 'balance_due'] as const,
    group_fields: ['status', 'currency_local', 'patient_name'] as const,
  },
  expenses: {
    label: 'Expenses',
    columns: ['vendor_name', 'category', 'amount', 'currency', 'created_at', 'is_billable'] as const,
    date_field: 'created_at',
    numeric_fields: ['amount'] as const,
    group_fields: ['vendor_name', 'category', 'currency'] as const,
  },
  patients: {
    label: 'Patients',
    columns: ['patient_name', 'patient_age', 'patient_sex', 'clinic_name', 'doctor_name', 'country', 'created_at'] as const,
    date_field: 'created_at',
    numeric_fields: ['patient_age'] as const,
    group_fields: ['clinic_name', 'doctor_name', 'patient_sex', 'country'] as const,
  },
  production_jobs: {
    label: 'Production Jobs',
    columns: ['display_id', 'job_type', 'status', 'priority', 'arch', 'current_stage', 'created_at', 'expected_ship_date'] as const,
    date_field: 'created_at',
    numeric_fields: [] as const,
    group_fields: ['status', 'priority', 'job_type', 'current_stage', 'arch'] as const,
  },
  appointments: {
    label: 'Appointments',
    columns: ['appointment_date', 'start_time', 'status', 'type', 'provider_name', 'duration_minutes'] as const,
    date_field: 'appointment_date',
    numeric_fields: ['duration_minutes'] as const,
    group_fields: ['status', 'type', 'provider_name'] as const,
  },
} as const;

export type ReportEntity = keyof typeof REPORT_ENTITIES;
export const REPORT_ENTITY_KEYS = Object.keys(REPORT_ENTITIES) as ReportEntity[];

// ─── Zod schema enforced both client-side and on AI return ───────────────
export const ReportSpecSchema = z.object({
  entity: z.enum(REPORT_ENTITY_KEYS as [ReportEntity, ...ReportEntity[]]),
  title: z.string().min(2).max(120),
  columns: z.array(z.string()).min(1).max(12),
  group_by: z.string().optional(),
  aggregate: z.enum(['count', 'sum', 'avg']).optional(),
  aggregate_field: z.string().optional(),
  date_from: z.string().optional(),  // ISO date
  date_to: z.string().optional(),
  filters: z.array(z.object({
    field: z.string(),
    op: z.enum(['eq', 'neq', 'gt', 'lt', 'in']),
    value: z.union([z.string(), z.number(), z.array(z.string()), z.array(z.number())]),
  })).max(8).optional(),
  chart: z.enum(['bar', 'line', 'pie', 'table']).default('table'),
  limit: z.number().int().min(1).max(500).default(100),
});

export type ReportSpec = z.infer<typeof ReportSpecSchema>;

/**
 * Hardens an AI-returned spec: rejects unknown columns/group_by/filter fields.
 * Returns sanitised spec, or throws with a human-readable reason.
 */
export function sanitiseReportSpec(raw: unknown): ReportSpec {
  const parsed = ReportSpecSchema.parse(raw);
  const meta = REPORT_ENTITIES[parsed.entity];
  const allowed = new Set<string>(meta.columns as readonly string[]);

  parsed.columns = parsed.columns.filter((c) => allowed.has(c));
  if (parsed.columns.length === 0) parsed.columns = [meta.columns[0]];

  if (parsed.group_by && !allowed.has(parsed.group_by)) parsed.group_by = undefined;
  if (parsed.aggregate_field && !allowed.has(parsed.aggregate_field)) parsed.aggregate_field = undefined;
  if (parsed.filters) parsed.filters = parsed.filters.filter((f) => allowed.has(f.field));

  return parsed;
}

/** Surface the schema to the AI so it never invents columns. */
export function schemaForAi(): string {
  return Object.entries(REPORT_ENTITIES)
    .map(([k, v]) => `- ${k} (${v.label}): cols [${v.columns.join(', ')}], group_by [${v.group_fields.join(', ')}], date_field=${v.date_field}`)
    .join('\n');
}
