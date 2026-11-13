/**
 * nav-catalogue — static "where used" map + per-kind editor deep-links
 * for the Catalogue page. No queries; pure metadata so the Catalogue tabs
 * can explain what feeds off each row and where to fix it.
 */
import type { CatalogKind } from '@/lib/catalog-xlsx';

export interface KindNav {
  /** Modules that read from this catalogue kind. */
  usedBy: string[];
  /** One-line human description of the kind. */
  blurb: string;
  /** Where the user goes to create / edit individual rows. */
  editorPath: string;
  /** Label for the editor link. */
  editorLabel: string;
}

export const CATALOG_NAV: Record<CatalogKind, KindNav> = {
  icd10: {
    usedBy: ['Clinical findings picker', 'Treatment plans', 'Chart colour-coding'],
    blurb: 'ICD-10 diagnoses. specialty_group drives the chart palette.',
    editorPath: '/admin/catalog?tab=icd10',
    editorLabel: 'Open Catalogue · ICD-10',
  },
  procedure: {
    usedBy: ['Treatment plans', 'Procedure execution', 'Billing line defaults', 'BOM (auto-deducts inventory on completion)'],
    blurb: 'CDT procedures. unit_price is the default fee; map materials via BOM.',
    editorPath: '/admin/catalog?tab=procedure',
    editorLabel: 'Open Catalogue · Procedures',
  },
  service: {
    usedBy: ['Case requests', 'Lab work orders', 'Billing rollup'],
    blurb: 'Sellable services. linked_code rolls a service up to a procedure.',
    editorPath: '/admin/catalog?tab=service',
    editorLabel: 'Open Catalogue · Services',
  },
  fee: {
    usedBy: ['Invoice line defaults', 'Price list pickers'],
    blurb: 'Standalone fee rows (teleconsult, surcharges, etc.).',
    editorPath: '/admin/catalog?tab=fee',
    editorLabel: 'Open Catalogue · Fees',
  },
  tax: {
    usedBy: ['Invoice tax dropdowns'],
    blurb: 'Tax presets (GST / VAT) applied to invoice lines.',
    editorPath: '/admin/catalog?tab=tax',
    editorLabel: 'Open Catalogue · Taxes',
  },
  discount: {
    usedBy: ['Invoice discount dropdowns'],
    blurb: 'Discount presets selectable on invoices.',
    editorPath: '/admin/catalog?tab=discount',
    editorLabel: 'Open Catalogue · Discounts',
  },
  request_type: {
    usedBy: ['New Case form', 'Production routing', 'Kanban lanes'],
    blurb: 'Case-request templates that drive case submission and routing.',
    editorPath: '/admin/catalog?tab=request_type',
    editorLabel: 'Open Catalogue · Request Types',
  },
  work_order: {
    usedBy: ['Lab work-order creation', 'Production jobs'],
    blurb: 'Work-order templates linked from request types.',
    editorPath: '/admin/catalog?tab=work_order',
    editorLabel: 'Open Catalogue · Work Orders',
  },
  plan_preset: {
    usedBy: ['Treatment-plan creation', 'Plan editor templates'],
    blurb: 'Treatment-plan templates clinicians start a plan from.',
    editorPath: '/admin/catalog?tab=plan_preset',
    editorLabel: 'Open Catalogue · Plan Presets',
  },
  expense_item: {
    usedBy: ['Expense entry form', 'P&L reports'],
    blurb: 'Categories for expense entries (rent, salaries, supplies).',
    editorPath: '/admin/catalog?tab=expense_item',
    editorLabel: 'Open Catalogue · Expense Items',
  },
  tag: {
    usedBy: ['Patient / Case / Job / Plan filters', 'Kanban chips'],
    blurb: 'Workspace tag presets scoped by entity type.',
    editorPath: '/admin/catalog?tab=tag',
    editorLabel: 'Open Catalogue · Tags',
  },
  item: {
    usedBy: ['Procedure BOM (auto-deducts on completion)', 'Stock dashboard', 'Low-stock alerts', 'Vendor orders', 'Expense lines'],
    blurb: 'Stock-keeping items. Map them to procedures via the Procedures tab → Map BOM.',
    editorPath: '/inventory',
    editorLabel: 'Open Inventory',
  },
  consent: {
    usedBy: ['Plan signing flow', 'Patient portal consents', 'Print engine'],
    blurb: 'Printable consent templates. body_html supports placeholders.',
    editorPath: '/consent-forms',
    editorLabel: 'Open Consent Forms',
  },
  procedure_bom: {
    usedBy: ['Procedure execution (auto-deducts inventory)', 'Cost-of-procedure analytics'],
    blurb: 'Material links per procedure. Edit inline from the Procedures tab → Map BOM.',
    editorPath: '/admin/catalog?tab=procedure',
    editorLabel: 'Open Procedures tab',
  },
  organisation: {
    usedBy: ['Records', 'Projects', 'Circles', 'Billing (credit expiry)'],
    blurb: 'Organisations the workspace serves — clinic, lab or company.',
    editorPath: '/workspace-setup',
    editorLabel: 'Open Workspace Setup',
  },
  record: {
    usedBy: ['Projects', 'Case requests', 'Appointments', 'Invoices', 'Direct messages', 'Vendor orders'],
    blurb: 'Clinics, doctors, labs, companies and vendors — with or without a login.',
    editorPath: '/crm',
    editorLabel: 'Open Contacts',
  },
  circle: {
    usedBy: ['Project visibility', 'Team access', 'Workspace Network'],
    blurb: 'Groups that let a whole team see the same projects and people.',
    editorPath: '/workspace-setup',
    editorLabel: 'Open Workspace Setup',
  },
  lexicon: {
    usedBy: ['Dictation', 'Quick capture', 'Knowledge Engine search'],
    blurb: 'Words the app should recognise, with how people say them.',
    editorPath: '/knowledge-engine',
    editorLabel: 'Open Knowledge Engine',
  },
};
