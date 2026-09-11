# Invoice combining and payer statements — verified recommendation

## Verified overpayments: no change required

- `INV-2026-0025` has a calculated surplus of **50.00** and one active credit lot for **50.00**.
- `INV-2026-0027` has a calculated surplus of **43.34** and one active credit lot for **43.34**.
- The two lots total **93.34**, remain fully available, are not void, and have no applications against them.
- Both lots are marked `backfill` and point to their source invoices. They intentionally have no source-receipt link because they captured overpayments that already existed when credit-lot tracking was introduced.
- This is correct behavior. The overpayment report is surfacing deliberate client credit, not reconciliation drift. **Do not alter either invoice, receipt, credit note, or lot.**

## Draft invoice combining

### Recommendation

Build this later as one atomic, audited **Combine drafts** action, but only after tightening the eligibility rules below. It is safe in principle, but the present architecture makes two assumptions in the question unsafe:

1. Drafts already consume invoice numbers in this application. All nine current standard drafts are numbered. A source draft must therefore be retained as a soft-retired “combined into …” record; it must not be hard-deleted or disappear without an audit trail.
2. Procedure links do not move automatically. `bill_procedures` prevents double-billing, but it deliberately ignores procedures that already have an invoice. The existing rebill trigger also blocks directly changing a procedure from one invoice to another. Combining therefore needs its own controlled database operation.

### Eligibility

Allow combining only when every selected invoice is:

- a standard, active, unlocked draft;
- for the same canonical payer record, not merely the same typed payer name;
- in the same currency, exchange-rate basis, tax treatment, place of supply, and billing organisation;
- free of receipts, credit notes, credit applications, credit lots, contribution postings, and external payment activity;
- not already combined, cancelled, shared externally, or being edited by another combine/payment action.

If payer identity is missing, ambiguous, or only stored as text, require the administrator to resolve it before combining.

### Atomic operation

- Lock every source draft and the surviving draft in a stable order.
- Re-check all eligibility inside the transaction.
- Combine and deduplicate line items while retaining each line’s source invoice and source object.
- Repoint procedure links through an explicit privileged merge path that preserves the no-double-billing rule.
- Repoint linked expenses and any other permitted draft-only references.
- Recalculate tax, totals, balance, and frozen exchange-rate values from the resulting lines.
- Keep one surviving draft; soft-retire every source with `combined_into_invoice_id` and a visible audit reason.
- Emit money-domain events and an immutable audit record containing before/after snapshots.
- Re-run reconciliation and contribution-ledger synchronization, then prove no duplicate procedure or expense link exists.

## Expenses

Draft-only combining still requires expense handling. `expenses.invoice_id` points directly to one invoice and currently allows reassignment, so expenses on a source draft would otherwise remain attached to the retired draft or be lost by a hard delete.

Recommended rule:

- move eligible expenses to the surviving draft inside the same combine transaction;
- preserve their project, production-job, currency, FX, and source details;
- refuse the combine if an expense state cannot be moved safely;
- audit every reassignment.

`bill_procedures` is sufficient to stop a procedure being billed twice during ordinary billing, but it does **not** perform draft-to-draft reassignment. The combine operation needs a narrow audited exception to the rebill trigger; it must not weaken that trigger generally.

## Issued or paid invoices

The reasoning is correct: **never merge, replace, renumber, or deactivate issued/paid invoices merely to consolidate collection.** Each remains the document the client received, with its GST/tax number, date, history, receipts, credits, and audit trail intact. Corrections continue through credit notes and receipts rather than rewriting history.

## Payer statement

### Current state

- There is no payer-statement table, document type, allocation function, or statement screen today.
- A receipt currently belongs to exactly one invoice through a required `invoice_id`.
- There is no payment-allocation table, so one receipt cannot presently be distributed across several invoices.
- Invoices have share-token fields, but the current public sharing experience is built around estimates and other shared records; there is no complete payer-statement sharing flow.

### Recommended model

A statement should be a **collection document**, not another invoice type and not part of the invoice/GST number sequence.

- Create a statement snapshot containing the payer, currency, cutoff date, selected invoice IDs, each invoice’s number/date/original amount/credits/payments/balance, and the total due.
- Give it its own statement reference and lifecycle: draft, sent, partially paid, paid, expired/cancelled.
- Reuse the existing secure share-link building blocks—opaque token, expiry, revocation, access logging, optional PIN—but provide a dedicated statement view rather than overloading the estimate page.
- Preserve the exact sent snapshot for audit while showing clearly if later payments or credits changed the live balance.

### Paying once across invoices

Introduce a parent payment/remittance record plus immutable allocation rows:

```text
One payer payment
  ├─ allocation → Invoice A
  ├─ allocation → Invoice B
  └─ unapplied remainder → Credit lot
```

Allocation should default oldest-due-first, allow an authorised manual override, and be atomic and idempotent. The current one-invoice receipt rows can remain as the invoice-level accounting entries, but they should share the parent payment ID so one bank transaction is not presented as several unrelated payments.

### Systems affected

- **Reconciliation:** each allocation must update only its underlying invoice; the statement total is derived and must never become a second receivable.
- **Credit lots:** only the unallocated remainder after all selected balances are satisfied becomes credit, once. Never create one surplus lot per allocated invoice.
- **Contribution ledger:** postings remain invoice-specific and are created from allocated receipt amounts. The parent payment itself must not create a second posting.
- **Credit notes:** statement balances must include them without moving or duplicating them.
- **Currencies:** one payment should not silently span currencies. Use one statement per currency unless explicit, frozen conversion rules are designed.
- **Payer identity:** grouping must use a canonical payer record. Name/email matching is too weak, and current invoices can have a missing `client_entity_id`.
- **Partial payment:** allocation ordering, rounding, reversals, refunds, failed payments, and chargebacks need explicit rules.
- **Concurrency:** invoice payments, credit notes, and statement payment must lock and re-check balances together.
- **Audit/tax:** retain the sent statement snapshot and allocation history; do not let a statement look like a replacement tax invoice.
- **Permissions/privacy:** statement access must require access to the payer and every included invoice; never leak another organisation’s invoice through shared payer names.

## Suggested scope decision

If pursued, split this into two deliberate money turns:

1. **Draft combining:** eligibility preview, atomic combine function, audit, reconciliation/self-tests, and UI selection.
2. **Payer statements and multi-invoice payments:** statement snapshots/share view, parent payments, allocations, credit remainder, contribution postings, reversals, and end-to-end financial tests.

Both turns should begin and end with reconciliation, credit-lot, contribution-ledger, numbering, and access-parity proofs. Issued invoice merging remains explicitly forbidden.
