/**
 * workflow-lanes — declarative config for Round 6 Batch 4 Kanban lanes.
 *
 * Each lane defines:
 *  - source table + fields
 *  - status field & ordered columns
 *  - allowed transitions (forward-only by default; admins bypass)
 *  - permission gate (module + action)
 *
 * Used by GlobalKanban to render Clinical / Design / Production / Dispatch
 * boards in addition to the existing Plans / Cases / Aligners views.
 */
import type { PermModule, PermAction } from '@/hooks/usePermissions';

export interface LaneColumn {
  id: string;
  title: string;
  color: string; // tailwind bg class
}

export interface WorkflowLane {
  id: 'clinical' | 'design' | 'production' | 'dispatch' | 'invoices' | 'appointments';
  label: string;
  /** Permission required to view the lane at all. */
  view: { module: PermModule; action: PermAction };
  /** Permission required to drag cards (state mutation). */
  edit: { module: PermModule; action: PermAction };
  table: 'production_jobs' | 'clinical_findings' | 'invoices' | 'appointments' | 'shipments';
  statusField: string;
  columns: LaneColumn[];
}

export const WORKFLOW_LANES: WorkflowLane[] = [
  {
    id: 'clinical',
    label: 'Clinical',
    view: { module: 'clinical', action: 'view' },
    edit: { module: 'clinical', action: 'edit' },
    table: 'clinical_findings',
    statusField: 'status',
    columns: [
      { id: 'active', title: 'Active Findings', color: 'bg-yellow-500' },
      { id: 'plan_pending', title: 'Plan Pending', color: 'bg-orange-500' },
      { id: 'plan_approved', title: 'Plan Approved', color: 'bg-blue-500' },
      { id: 'in_treatment', title: 'In Treatment', color: 'bg-primary' },
      { id: 'completed', title: 'Completed', color: 'bg-purple-500' },
    ],
  },
  {
    id: 'design',
    label: 'Design',
    view: { module: 'design', action: 'view' },
    edit: { module: 'design', action: 'edit' },
    table: 'production_jobs',
    statusField: 'current_stage',
    columns: [
      // Aligned with production_jobs.current_stage values used by ProductionDashboard.
      { id: 'scan_received', title: 'Scan Received', color: 'bg-muted-foreground' },
      { id: 'design', title: 'In Design', color: 'bg-blue-500' },
      { id: 'design_approval', title: 'Design Approval', color: 'bg-orange-500' },
    ],
  },
  {
    id: 'production',
    label: 'Production',
    view: { module: 'production', action: 'view' },
    edit: { module: 'production', action: 'edit' },
    table: 'production_jobs',
    statusField: 'current_stage',
    columns: [
      // Aligned with production_jobs.current_stage values used by ProductionDashboard.
      { id: 'printing', title: 'Printing', color: 'bg-muted-foreground' },
      { id: 'thermoforming', title: 'Thermoforming', color: 'bg-blue-500' },
      { id: 'trimming', title: 'Trimming', color: 'bg-indigo-500' },
      { id: 'qc', title: 'QC', color: 'bg-yellow-500' },
      { id: 'packing', title: 'Packing', color: 'bg-orange-500' },
      { id: 'ready_dispatch', title: 'Ready for Dispatch', color: 'bg-primary' },
      { id: 'dispatched', title: 'Dispatched', color: 'bg-green-500' },
    ],
  },
  {
    id: 'dispatch',
    label: 'Dispatch',
    view: { module: 'dispatch', action: 'view' },
    edit: { module: 'dispatch', action: 'edit' },
    // Dispatch operates on the shipments table, NOT production_jobs.current_stage.
    // Without this the dispatch Kanban silently corrupts production stage values.
    table: 'shipments',
    statusField: 'status',
    columns: [
      { id: 'pending', title: 'Pending', color: 'bg-muted-foreground' },
      { id: 'packed', title: 'Packed', color: 'bg-blue-500' },
      { id: 'shipped', title: 'Shipped', color: 'bg-primary' },
      { id: 'delivered', title: 'Delivered', color: 'bg-green-500' },
      { id: 'returned', title: 'Returned', color: 'bg-destructive' },
    ],
  },
  {
    id: 'invoices',
    label: 'Invoices',
    view: { module: 'invoicing', action: 'view' },
    edit: { module: 'invoicing', action: 'edit' },
    table: 'invoices',
    statusField: 'status',
    columns: [
      { id: 'draft', title: 'Draft', color: 'bg-muted-foreground' },
      { id: 'pending', title: 'Pending', color: 'bg-yellow-500' },
      { id: 'partially_paid', title: 'Partially Paid', color: 'bg-orange-500' },
      { id: 'paid', title: 'Paid', color: 'bg-green-500' },
      { id: 'overdue', title: 'Overdue', color: 'bg-destructive' },
      { id: 'cancelled', title: 'Cancelled', color: 'bg-muted-foreground' },
    ],
  },
  {
    id: 'appointments',
    label: 'Appointments',
    view: { module: 'crm', action: 'view' },
    edit: { module: 'crm', action: 'edit' },
    table: 'appointments',
    statusField: 'status',
    columns: [
      { id: 'scheduled', title: 'Scheduled', color: 'bg-blue-500' },
      { id: 'confirmed', title: 'Confirmed', color: 'bg-primary' },
      { id: 'checked_in', title: 'Checked In', color: 'bg-yellow-500' },
      { id: 'completed', title: 'Completed', color: 'bg-green-500' },
      { id: 'no_show', title: 'No Show', color: 'bg-orange-500' },
      { id: 'cancelled', title: 'Cancelled', color: 'bg-destructive' },
    ],
  },
];

export const getLane = (id: string) => WORKFLOW_LANES.find((l) => l.id === id);
