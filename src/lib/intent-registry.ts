/**
 * Generative widget registry. Maps intents to lazy-loaded React components
 * so we can "project" existing modular forms without route navigation.
 * Components receive `entities` (from classify-intent) and an `onDone` callback.
 */
import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export interface WidgetProps {
  entities?: Record<string, unknown>;
  onDone?: () => void;
}

type WidgetComponent = LazyExoticComponent<ComponentType<WidgetProps>>;

export const INTENT_WIDGETS: Record<string, WidgetComponent> = {
  brain_query:              lazy(() => import('@/components/hub/BrainQueryWidget')),
  capacity_view:            lazy(() => import('@/components/hub/CapacityWidget')),
  add_patient:              lazy(() => import('@/components/hub/AddPatientWidget')),
  log_finding:              lazy(() => import('@/components/hub/LogFindingWidget')),
  check_schedule:           lazy(() => import('@/components/hub/ScheduleWidget')),
  create_invoice:           lazy(() => import('@/components/hub/InvoiceWidget')),
  update_job_status:        lazy(() => import('@/components/hub/JobStatusWidget')),
  asset_check:              lazy(() => import('@/components/hub/AssetCheckWidget')),
  start_aligner_treatment:  lazy(() => import('@/components/hub/AlignerStartWidget')),
  aligner_progress:         lazy(() => import('@/components/hub/AlignerProgressWidget')),
  aligner_manage:           lazy(() => import('@/components/hub/AlignerManageWidget')),
  report_build:             lazy(() => import('@/components/hub/ReportBuilderWidget')),
};

/** Routes for "view full module" handoff when the user wants the classic page. */
export const INTENT_ROUTES: Record<string, string> = {
  add_patient:       '/case-submission',
  log_finding:       '/clinical-notes',
  check_schedule:    '/appointments',
  create_invoice:    '/billing/new',
  update_job_status: '/production',
  asset_check:       '/inventory',
  capacity_view:     '/production',
  // brain_query handled in-widget; admin-only deep-link to /agent/ingest from inside the widget itself
  view_full:         '/',
  open_graph:        '/graph',
  report_build:      '/finance',
};

export function hasWidget(intent: string): boolean {
  return Object.prototype.hasOwnProperty.call(INTENT_WIDGETS, intent);
}
