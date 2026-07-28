## What I verified first

Queried the actual rows for `EST-2026-0003` / `INV-2026-0024`:

- The converted invoice **does exist** (`type: standard`, `status: sent`, `is_deleted: false`, `amount_base: 180`) and is **not** excluded by the invoice list query (which only excludes `type = 'estimate'`).
- Its `items` are stored in **estimate shape** — `{ name, qty, unit_price, freight_per_unit, tax_rate, description, images, product_id }`.
- `src/pages/Billing.tsx` reads `inv.items` as **invoice shape** — `{ description, hsn, qty, rate, disc_pct, gst_pct }` and computes totals from `qty * rate`.

That mismatch is the confirmed root cause of the blank particulars and ₹0/$0 totals when opening the converted invoice. `unit_price` is never read, so every line renders empty with amount 0.

The print layout in the attached screenshot is the `/estimate/:token` page: line rows use a `md:grid-cols-[...]` grid. A print page is ~794px wide, below the `md` (768px+ with margins) breakpoint, so every column stacks vertically — which is exactly the broken stack in the screenshot.

## Plan

### 1. One canonical invoice line shape (root fix)

- Add `src/lib/invoice-lines.ts` with `normalizeInvoiceLines(items)` — accepts either shape and returns the invoice shape, carrying `description`, `hsn`, `qty`, `rate`, `disc_pct`, `gst_pct`, plus preserved extras (`images`, `product_id`, `variant_id`, `freight_per_unit`, long `description` as a sub-line).
- `estimate-decide` writes invoice-shaped lines on conversion (name → description title, unit_price → rate, tax_rate → gst_pct, freight folded into the line), keeping the estimate's own `items` untouched.
- `Billing.tsx` runs every loaded invoice through `normalizeInvoiceLines`, so already-converted invoices (like `INV-2026-0024`) render correctly with no data migration required.
- Data backfill migration to rewrite existing converted invoices into the canonical shape so totals/exports/ledger agree.

### 2. Estimates register: finalised state

- On an approved estimate, replace the "Open invoice" button with a clear **"Finalised → converted to invoice"** state plus a navigable `RelationalChip` (invoice number) that opens `/billing/:id`.
- The reverse link too: the invoice detail shows a "Converted from EST-xxxx" chip back to the estimate.
- Rejected estimates show a terminal state with no invoice affordance.

### 3. Invoice visibility check

After the line-shape fix, verify in the browser that the converted invoice appears in `/billing` with the correct amount and status, and that KPI totals (billed / outstanding) pick it up. If the record is present in data but filtered out of the UI for non-admin roles, fix the scope filter in the same pass.

### 4. Proper printable invoice document

Rebuild the print output (used by both `/billing/:id` print view and the public `/estimate/:token` invoice view) as a real `<table>` so print never collapses:

```text
#  Particulars (name + description, optional thumbnail)  HSN  Qty  Rate  Disc  Tax  Amount
```

with: merchant block + logo, invoice no/date/due, Bill-To block, per-line subtotal, freight, tax summary, grand total, **amount in words**, bank/payment details, T&Cs from org profile, page footer. Print CSS pinned to A4 with fixed column widths and no responsive breakpoints. Applied consistently to invoice, estimate and receipt printing so all three read as one document family.

### 5. Shared-link plan section order

`PlanContentTabs` already sorts by the preset's `orderedTitles`; the shared link passes `presetFieldsByPlan` from `get-shared-report`. I'll trace the specific journey in your screenshot (`Images / Model Analysis / Feasibility`) against its preset to see whether the preset row is resolving at all for that plan, and fix the resolution (rather than the ordering code) so shared order matches preset order exactly.

### 6. Cross-module sweep (no gaps)

- Ledger, receipts, financial dashboard and exports all read the same normalized line shape.
- Inventory consumption on approval already writes `inventory_transactions`; confirm the invoice detail surfaces those linked stock movements.
- Notification/email triggers for `estimate.approved` → `invoice.created` fire once each, no duplicates.

## Suggestions worth folding in (same pass)

- **Estimate revisions**: instead of duplicate-and-rename, a "Revise" action creating `EST-xxxx-R2` chained to the original, so the register shows a version history.
- **Estimate validity + auto-expire**: a nightly sweep flipping past-validity estimates to `expired` so the register is truthful without opening each one.
- **Deposit on approval**: optionally convert an approved estimate into an invoice with a configured advance % due immediately, which is the usual next step for lab work.
- **Estimate → production**: approved lines that map to catalog products can auto-open production jobs, closing the loop with the production module.

Tell me if you want any of the four suggestions in scope; otherwise I'll build items 1–6.

## Technical notes

Files touched: `src/lib/invoice-lines.ts` (new), `src/pages/Billing.tsx`, `src/pages/BillingList.tsx`, `src/pages/EstimatesList.tsx`, `src/pages/PublicEstimate.tsx`, `supabase/functions/estimate-decide/index.ts`, plus one data-backfill migration and a unit test covering both line shapes through `normalizeInvoiceLines`.
