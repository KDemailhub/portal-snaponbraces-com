

# Plan: Invoice View Mode, Receipt Print Layout, Seed Presets, and Expense Preset Picker

## 1. Invoice Opens in View Mode by Default

**Problem**: Clicking an invoice from BillingList opens it in edit mode. Should open in view mode first.

**Changes**:
- **BillingList.tsx** (lines 355, 391, 430): Change all `navigate(`/billing/${inv.id}`)` to `navigate(`/billing/${inv.id}?view=true`)`. New invoices (`/billing/new`) remain editable.
- **Billing.tsx**: Already supports `?view=true` via `forceView` state and shows "Switch to Edit" button for admins. No changes needed here.

## 2. Receipt Print Layout

**Problem**: The print CSS at `index.css` line 175 hides ALL `button, input, select, textarea` elements, which destroys the invoice layout since line items are rendered inside `<Input>` components. The receipt/invoice print output is unusable.

**Changes**:
- **Billing.tsx**: Add a dedicated print-friendly section that renders invoice data as plain text/table (not form inputs). This section is hidden on screen (`hidden print:block`) and the form section is hidden in print (`print:hidden`). Structure:
  - Company header with merchant name/address
  - Invoice number, date, due date, GST number
  - Client name, address, email
  - Line items as a proper HTML `<table>` with columns: Description, HSN, Qty, Rate, Disc%, GST%, Amount
  - Subtotal, discount, taxable amount, GST, grand total
  - Amount in words
  - Payment history (receipts list)
  - Balance due / credit balance
- **index.css**: Keep existing print styles but refine — remove the blanket `button, input, select, textarea { display: none }` rule since we'll use `print:hidden` on interactive sections instead.

## 3. Default Seed Presets for Tags and Expense Items

**Changes**:
- **Migration SQL**: Insert seed presets into the `presets` table:
  - **Tags** (`category = 'tag'`): Insert the clinical tag presets from `tag-presets.ts` — Intraoral Frontal, Right Buccal, Left Buccal, Upper Occlusal, Lower Occlusal, Extraoral Frontal, Extraoral Lateral, Panoramic, Cephalometric, CBCT, 3D Upper, 3D Lower, Document, Consent Form.
  - **Expense Items** (`category = 'expense_item'`): Insert common lab expense presets — Material Cost, Shipping/Courier, Outsource Lab Fee, Equipment Maintenance, Packaging, Design Fee, Rush Fee.
  - Use `ON CONFLICT` or check to avoid duplicates if already seeded.

## 4. Expense Preset Picker in Billing.tsx Expense Form

**Problem**: The expense form inside `Billing.tsx` (lines 1009-1036) has no preset picker. The standalone `ExpensesList.tsx` already has one.

**Changes**:
- **Billing.tsx**: 
  - Load expense presets alongside existing presets (add `.eq('category', 'expense_item')` query).
  - Add a "Apply Preset" dropdown above the expense form fields (same pattern as `ExpensesList.tsx` line 134-140).
  - When a preset is selected, auto-fill vendor, description, amount, category.

## File Change Summary

| File | Change |
|---|---|
| `src/pages/BillingList.tsx` | Navigate with `?view=true` on invoice click |
| `src/pages/Billing.tsx` | Add print-friendly static section; load expense presets; add preset picker to expense form |
| `src/index.css` | Remove blanket input/button hide in print; refine print styles |
| Migration SQL | Seed tag and expense_item presets |

