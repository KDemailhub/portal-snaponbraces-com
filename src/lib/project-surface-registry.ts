/**
 * Project Surface Registry
 *
 * Single source of truth for every "project" surface in the app.
 * A "project" === a `patient_id` row (the universal project key — see
 * mem://architecture/patient-as-project-id).
 *
 * Each surface declares:
 *  - module key (used for analytics / module accent)
 *  - canonical route template (uses :patientId)
 *  - the React-Query key prefix it owns (so invalidation stays consistent)
 *  - whether it must mount via `useRealtimePatient` (project-scoped pages)
 *  - which `services/*` module it MUST write through (no inline supabase mutations)
 *
 * Add new project surfaces here. The companion lint script
 * (`scripts/lint-project-surfaces.mjs`) grep-fails any new direct
 * `supabase.from(...).insert|update|delete` call inside these files —
 * mutations must go through the declared service.
 */

export type ProjectSurface = {
  id: string;
  module:
    | 'clinical'
    | 'plan'
    | 'production'
    | 'dispatch'
    | 'billing'
    | 'crm'
    | 'inventory'
    | 'comms'
    | 'journey'
    | 'graph'
    | 'ledger'
    | 'calendar';
  route: string;            // canonical route, ":patientId" placeholder allowed
  queryKeyPrefix: readonly unknown[];
  realtime: boolean;        // must mount via useRealtimePatient
  service: string | null;   // services/<file>.ts that owns mutations
};

export const PROJECT_SURFACES: readonly ProjectSurface[] = [
  { id: 'patient-detail',     module: 'clinical',   route: '/patients/:patientId',                 queryKeyPrefix: ['patient'],            realtime: true,  service: 'services/clinical.ts' },
  { id: 'clinical-notes',     module: 'clinical',   route: '/patients/:patientId/notes',           queryKeyPrefix: ['patient', 'notes'],   realtime: true,  service: 'services/clinical.ts' },
  { id: 'procedure-exec',     module: 'clinical',   route: '/patients/:patientId/exec/:phaseId',   queryKeyPrefix: ['patient', 'exec'],    realtime: true,  service: 'services/clinical.ts' },
  { id: 'plan-editor',        module: 'plan',       route: '/plans/:planId',                       queryKeyPrefix: ['patient', 'plan'],    realtime: true,  service: 'services/clinical.ts' },
  { id: 'work-order',         module: 'production', route: '/production/jobs/:jobId',              queryKeyPrefix: ['patient', 'job'],     realtime: true,  service: 'services/production.ts' },
  { id: 'production-board',   module: 'production', route: '/production',                          queryKeyPrefix: ['production'],         realtime: false, service: 'services/production.ts' },
  { id: 'dispatch',           module: 'dispatch',   route: '/dispatch',                            queryKeyPrefix: ['dispatch'],           realtime: false, service: 'services/production.ts' },
  { id: 'billing-list',       module: 'billing',    route: '/billing',                             queryKeyPrefix: ['billing'],            realtime: false, service: 'services/billing.ts' },
  { id: 'patient-ledger',     module: 'ledger',     route: '/patients/:patientId/ledger',          queryKeyPrefix: ['patient', 'ledger'],  realtime: true,  service: 'services/billing.ts' },
  { id: 'journey',            module: 'journey',    route: '/journey/:patientId',                  queryKeyPrefix: ['patient', 'journey'], realtime: true,  service: null },
  { id: 'case-graph',         module: 'graph',      route: '/graph/:patientId',                    queryKeyPrefix: ['patient', 'graph'],   realtime: true,  service: null },
  { id: 'crm-hub',            module: 'crm',        route: '/crm',                                 queryKeyPrefix: ['crm'],                realtime: false, service: null },
  { id: 'appointments',       module: 'calendar',   route: '/appointments',                        queryKeyPrefix: ['appointments'],       realtime: false, service: null },
  { id: 'inventory',          module: 'inventory',  route: '/inventory',                           queryKeyPrefix: ['inventory'],          realtime: false, service: null },
  { id: 'messages',           module: 'comms',      route: '/messages',                            queryKeyPrefix: ['messages'],           realtime: false, service: null },
] as const;

export const surfaceForRoute = (pathname: string) =>
  PROJECT_SURFACES.find((s) => {
    const re = new RegExp('^' + s.route.replace(/:[^/]+/g, '[^/]+') + '$');
    return re.test(pathname);
  }) ?? null;

export const surfacesForModule = (module: ProjectSurface['module']) =>
  PROJECT_SURFACES.filter((s) => s.module === module);
