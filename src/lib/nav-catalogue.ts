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
    editorPath: '/preset-forms?tab=icd10',
    editorLabel: 'Open Presets · ICD-10',
  },
  procedure: {
    usedBy: ['Treatment plans', 'Procedure execution', 'Billing line defaults', 'BOM (auto-deducts inventory on completion)'],
    blurb: 'CDT procedures. unit_price is the default fee; map materials via BOM.',
    editorPath: '/preset-forms?tab=procedure',
    editorLabel: 'Open Presets · Procedures',
  },
  service: {
    usedBy: ['Case requests', 'Lab work orders', 'Billing rollup'],
    blurb: 'Sellable services. linked_code rolls a service up to a procedure.',
    editorPath: '/preset-forms?tab=service',
    editorLabel: 'Open Presets · Services',
  },
  fee: {
    usedBy: ['Invoice line defaults', 'Price list pickers'],
    blurb: 'Standalone fee rows (teleconsult, surcharges, etc.).',
    editorPath: '/preset-forms?tab=fee',
    editorLabel: 'Open Presets · Fees',
  },
  tax: {
    usedBy: ['Invoice tax dropdowns'],
    blurb: 'Tax presets (GST / VAT) applied to invoice lines.',
    editorPath: '/preset-forms?tab=tax',
    editorLabel: 'Open Presets · Taxes',
  },
  discount: {
    usedBy: ['Invoice discount dropdowns'],
    blurb: 'Discount presets selectable on invoices.',
    editorPath: '/preset-forms?tab=discount',
    editorLabel: 'Open Presets · Discounts',
  },
  request_type: {
    usedBy: ['New Case form', 'Production routing', 'Kanban lanes'],
    blurb: 'Case-request templates that drive case submission and routing.',
    editorPath: '/preset-forms?tab=request_type',
    editorLabel: 'Open Presets · Request Types',
  },
  work_order: {
    usedBy: ['Lab work-order creation', 'Production jobs'],
    blurb: 'Work-order templates linked from request types.',
    editorPath: '/preset-forms?tab=work_order',
    editorLabel: 'Open Presets · Work Orders',
  },
  plan_preset: {
    usedBy: ['Treatment-plan creation', 'Plan editor templates'],
    blurb: 'Treatment-plan templates clinicians start a plan from.',
    editorPath: '/preset-forms?tab=plan_preset',
    editorLabel: 'Open Presets · Plan Presets',
  },
  expense_item: {
    usedBy: ['Expense entry form', 'P&L reports'],
    blurb: 'Categories for expense entries (rent, salaries, supplies).',
    editorPath: '/preset-forms?tab=expense_item',
    editorLabel: 'Open Presets · Expense Items',
  },
  tag: {
    usedBy: ['Patient / Case / Job / Plan filters', 'Kanban chips'],
    blurb: 'Workspace tag presets scoped by entity type.',
    editorPath: '/preset-forms?tab=tag',
    editorLabel: 'Open Presets · Tags',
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
};
