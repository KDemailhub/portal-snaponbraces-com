/**
 * Billing UX permission helpers.
 *
 * Single source of truth for who can do what with invoices in the UI.
 * RLS remains the security boundary on the server; this controls visibility
 * of buttons / menu items so users don't see actions they can't perform.
 *
 * Used by:
 *   - BillingList (kebab menu on each invoice row)
 *   - ClinicalWorkflowPanel "Procedures & Ledger" billing strip
 *   - RecordPaymentDialog (final guard before insert)
 */
import type { AppRole } from '@/hooks/useRole';

type Role = AppRole | null | undefined;

const isAdmin       = (r: Role) => r === 'admin';
const isAccounts    = (r: Role) => r === 'accounts';
const isReception   = (r: Role) => r === 'receptionist';
const isDoctor      = (r: Role) => r === 'doctor';
const isCoordinator = (r: Role) => r === 'coordinator';
const isAgent       = (r: Role) => r === 'customer_agent';
const isClinic      = (r: Role) => r === 'clinic';

/** Who can VIEW invoices in the UI. RLS still scopes which rows they see. */
export function canViewInvoice(role: Role): boolean {
  return (
    isAdmin(role) || isAccounts(role) || isReception(role) ||
    isDoctor(role) || isCoordinator(role) || isAgent(role) || isClinic(role)
  );
}

/** Who can record a payment / receipt against an invoice. */
export function canRecordPayment(role: Role): boolean {
  return isAdmin(role) || isAccounts(role) || isReception(role);
}

/** Who can edit invoice header / lines. */
export function canEditInvoice(role: Role): boolean {
  return isAdmin(role) || isAccounts(role) || isReception(role);
}

/** Who can soft-delete an invoice. */
export function canDeleteInvoice(role: Role): boolean {
  return isAdmin(role) || isAccounts(role);
}

/** Print is allowed for anyone who can view. */
export function canPrintInvoice(role: Role): boolean {
  return canViewInvoice(role);
}

/**
 * Who can forward a procedure / visit from clinical into the
 * reception "Pending Invoices" queue.
 */
export function canForwardToInvoicing(role: Role): boolean {
  return isAdmin(role) || isDoctor(role) || isCoordinator(role) || isAgent(role) || isReception(role) || isAccounts(role);
}