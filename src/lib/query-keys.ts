/**
 * Centralized React Query key factory.
 *
 * Conventions:
 *  - Project-scoped queries: ['patient', patientId, slice, ...]
 *  - Module-scoped lists:    [module, 'list', filterObj?]
 *  - Single entity:          [module, 'detail', id]
 *  - User-scoped:            ['me', slice, ...]
 *
 * Why a factory?
 *  - One place to change a key shape without grepping the codebase.
 *  - Stable invalidation: `qk.patient.all(id)` invalidates every slice
 *    of a project in one call.
 *  - Type-safe: `as const` preserves tuple inference for queryClient.
 *
 * Migration note: existing string-array keys keep working; adopt the
 * factory incrementally on edits.
 */

export const qk = {
  // ── Project (patient_id IS the universal project id) ────────────────
  patient: {
    all: (patientId: string) => ['patient', patientId] as const,
    detail: (patientId: string) => ['patient', patientId, 'detail'] as const,
    plans: (patientId: string) => ['patient', patientId, 'plans'] as const,
    plan: (patientId: string, planId: string) =>
      ['patient', patientId, 'plan', planId] as const,
    phases: (patientId: string, planId: string) =>
      ['patient', patientId, 'plan', planId, 'phases'] as const,
    journey: (patientId: string) => ['patient', patientId, 'journey'] as const,
    journeySteps: (patientId: string) =>
      ['patient', patientId, 'journey', 'steps'] as const,
    cases: (patientId: string) => ['patient', patientId, 'cases'] as const,
    jobs: (patientId: string) => ['patient', patientId, 'jobs'] as const,
    invoices: (patientId: string) => ['patient', patientId, 'invoices'] as const,
    receipts: (patientId: string) => ['patient', patientId, 'receipts'] as const,
    appointments: (patientId: string) =>
      ['patient', patientId, 'appointments'] as const,
    files: (patientId: string) => ['patient', patientId, 'files'] as const,
    events: (patientId: string) => ['patient', patientId, 'events'] as const,
    comms: (patientId: string) => ['patient', patientId, 'comms'] as const,
    clinical: (patientId: string) => ['patient', patientId, 'clinical'] as const,
  },

  // ── Module list/detail keys ─────────────────────────────────────────
  billing: {
    list: (filter?: Record<string, unknown>) =>
      filter ? (['billing', 'list', filter] as const) : (['billing', 'list'] as const),
    detail: (id: string) => ['billing', 'detail', id] as const,
  },
  estimates: {
    list: (filter?: Record<string, unknown>) =>
      filter ? (['estimates', 'list', filter] as const) : (['estimates', 'list'] as const),
    detail: (id: string) => ['estimates', 'detail', id] as const,
  },
  catalog: {
    list: (filter?: Record<string, unknown>) =>
      filter ? (['catalog', 'list', filter] as const) : (['catalog', 'list'] as const),
    detail: (id: string) => ['catalog', 'detail', id] as const,
  },
  production: {
    list: (filter?: Record<string, unknown>) =>
      filter ? (['production', 'list', filter] as const) : (['production', 'list'] as const),
    detail: (id: string) => ['production', 'detail', id] as const,
    kanban: (filter?: Record<string, unknown>) =>
      filter ? (['production', 'kanban', filter] as const) : (['production', 'kanban'] as const),
  },
  inventory: {
    list: (filter?: Record<string, unknown>) =>
      filter ? (['inventory', 'list', filter] as const) : (['inventory', 'list'] as const),
    detail: (id: string) => ['inventory', 'detail', id] as const,
    transactions: (itemId: string) =>
      ['inventory', 'detail', itemId, 'transactions'] as const,
  },
  crm: {
    list: (entity: string, filter?: Record<string, unknown>) =>
      filter
        ? (['crm', entity, 'list', filter] as const)
        : (['crm', entity, 'list'] as const),
    detail: (entity: string, id: string) => ['crm', entity, 'detail', id] as const,
  },
  cases: {
    list: (filter?: Record<string, unknown>) =>
      filter ? (['cases', 'list', filter] as const) : (['cases', 'list'] as const),
    detail: (id: string) => ['cases', 'detail', id] as const,
  },
  appointments: {
    list: (filter?: Record<string, unknown>) =>
      filter ? (['appointments', 'list', filter] as const) : (['appointments', 'list'] as const),
    range: (from: string, to: string) =>
      ['appointments', 'range', from, to] as const,
  },
  expenses: {
    list: (filter?: Record<string, unknown>) =>
      filter ? (['expenses', 'list', filter] as const) : (['expenses', 'list'] as const),
  },
  notifications: {
    list: () => ['notifications', 'list'] as const,
    counts: () => ['notifications', 'counts'] as const,
  },

  // ── Per-user / session ─────────────────────────────────────────────
  me: {
    inbox: () => ['me', 'inbox'] as const,
    actions: () => ['me', 'actions'] as const,
    captures: () => ['me', 'captures'] as const,
    nav: () => ['me', 'nav-counts'] as const,
    permissions: () => ['me', 'permissions'] as const,
    role: () => ['me', 'role'] as const,
  },

  // ── Admin / global ─────────────────────────────────────────────────
  admin: {
    audit: (filter?: Record<string, unknown>) =>
      filter ? (['admin', 'audit', filter] as const) : (['admin', 'audit'] as const),
    health: () => ['admin', 'health'] as const,
    shareViews: () => ['admin', 'share-views'] as const,
  },
} as const;

export type QueryKey = ReturnType<
  | typeof qk.patient.all
  | typeof qk.patient.detail
>;
