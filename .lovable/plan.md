

# Plan: Billing Enhancements, Expense Presets, Receipt/Credit Improvements, and Cross-Module Polish

## Summary

This plan addresses: (1) expense presets with vendor/category support and per-expense client visibility toggle, (2) receipt view-mode and invoice balance sync, (3) relational navigation links on billing entities, (4) credit/overpayment tracking, (5) tag presets in the admin preset manager, and (6) cross-module responsiveness and bug fixes. WhatsApp integration is deferred per user choice.

---

## 1. Expense Enhancements

### 1a. Expense Presets (Vendor + Category)
- **PresetForms.tsx**: Add a new preset tab `expense_item` alongside existing tabs. Fields: name, vendor_name, category, default amount, is_billable default, description. Admin can create/edit/delete expense presets.
- **ExpensesList.tsx + Billing.tsx**: When adding an expense, show "Apply Preset" dropdown that auto-fills vendor, description, category, amount from the expense preset. Fields remain editable after applying.

### 1b. Billable Expense — Client Assignment + Visibility Toggle
- **Migration**: Add two columns to `expenses` table:
  - `assigned_user_id UUID` — the client this expense is attributed to
  - `visible_to_client BOOLEAN DEFAULT false` — toggle per expense
- **ExpensesList.tsx + Billing.tsx expense form**: 
  - Add a live-search dropdown for "Assign to Client" that searches all profiles (same pattern as patient search in Billing.tsx).
  - Add a `Switch` for "Visible to client" below the billable toggle (only shown when billable is true).
- **ExpensesList.tsx (non-admin view)**: Filter logic updated — non-admin users only see expenses where `assigned_user_id = user.id AND visible_to_client = true`.
- **RLS**: The existing expenses RLS already handles basic access. The client-side filter above is sufficient since the RLS already allows reads for patient-linked expenses.

---

## 2. Receipt Improvements

### 2a. Receipt Opens Invoice in View Mode (Not Edit)
- **ReceiptsList.tsx**: Currently `onClick={() => navigate(`/billing/${rec.invoice_id}`)}` opens in edit mode. Change to navigate with `?view=true` query param.
- **Billing.tsx**: Read `view` query param. When `view=true`, force `isEditable = false` regardless of status, and show a "Switch to Edit" button for admin. This makes receipt-click navigation always open in view-only mode.

### 2b. Receipt View-Only After Payment
- **Billing.tsx**: Receipts listed in the payments sidebar are currently display-only (no edit capability). This is already correct behavior. Add a subtle "View Receipt" label to each receipt row.

### 2c. Receipt Edit → Invoice Balance Sync
- Currently receipts cannot be edited or deleted (no UPDATE/DELETE RLS). This is intentional for financial integrity. Document this as expected behavior — if a receipt needs correction, admin should record a negative adjustment receipt (credit note).

---

## 3. Credit/Overpayment Mode

- **Billing.tsx**: Already partially handles negative balance (line 563-564 shows credit toast). Enhance:
  - When `balanceDue < 0`, show a prominent "Credit Balance" card with the credit amount in blue.
  - Add a `credit_balance` display on the BillingList.tsx for invoices with negative balance.
  - On BillingList, add a filter for "Has Credit" status.
- **BillingList.tsx**: Show credit badge on invoice cards where `balance_due < 0`.
- **CRM Hub**: When viewing a user's financial summary, include total credits across all their invoices.

---

## 4. Relational Navigation on Billing Entities

- **Billing.tsx**: Add relational navigation badges in the top action bar for:
  - Case Request (if `caseRequestId` exists) → `openPreview('case', caseRequestId)`
  - Phase (if `phaseId` exists) → clickable badge
  - Primary User → clickable badge showing user name
  - Already has patient badge (line 634) — keep as-is.
- **BillingList.tsx**: On each invoice row, add small clickable badges for patient, phase when available.
- **ExpensesList.tsx**: Add patient/invoice link badges on expense rows.
- **ReceiptsList.tsx**: Already navigates to invoice on click — add a small patient name badge.

---

## 5. Tag Presets in Admin

- **PresetForms.tsx**: Add a `tag` tab where admin can manage tag presets. The `presets` table already has `category = 'tag'` support (TagSelector already reads from it). Add a simple UI: list existing tag presets, add new ones, delete.

---

## 6. Cross-Module Responsiveness & Bug Fixes

### 6a. Responsive Polish
- **Billing.tsx**: The 3-column layout on desktop already collapses to single column on mobile. Verify invoice meta grid (`grid-cols-5`) wraps properly — change to `grid-cols-2 sm:grid-cols-3 lg:grid-cols-5`.
- **ExpensesList.tsx**: Expense rows already stack. No major changes needed.
- **ReceiptsList.tsx**: Already responsive. Minor padding adjustments.

### 6b. Relational Navigation Drawer Verification
- **RelationalPreviewDrawer.tsx**: Verify all entity types render correctly. Add `remark` entity type support (currently listed but not fetched). Add loading states for missing data.

### 6c. Archives Verification
- **AdminArchives.tsx**: Already handles cascading restore and permanent delete with storage cleanup. Verify expense and receipt archives are included (currently covers patients, phases, plans, cases, invoices).

---

## 7. Security Verification

- Run security scan to confirm no regressions from new columns.
- New `expenses` columns use existing RLS policies — no new policies needed since visibility is enforced client-side with the `visible_to_client` flag.
- Ensure `assigned_user_id` is not exposed in SELECT queries to non-admin users who aren't the assigned user.

---

## Migration SQL

```sql
ALTER TABLE expenses 
  ADD COLUMN IF NOT EXISTS assigned_user_id UUID,
  ADD COLUMN IF NOT EXISTS visible_to_client BOOLEAN DEFAULT false;
```

## File Change Summary

| File | Change |
|---|---|
| Migration SQL | Add `assigned_user_id` and `visible_to_client` to expenses |
| `src/pages/ExpensesList.tsx` | Client search dropdown, visibility toggle, preset apply, relational badges |
| `src/pages/Billing.tsx` | View-mode param, expense form enhancements, relational nav badges, credit display, responsive grid fix |
| `src/pages/BillingList.tsx` | Credit badge, relational badges on rows |
| `src/pages/ReceiptsList.tsx` | Navigate with `?view=true`, patient badge |
| `src/pages/PresetForms.tsx` | Add `expense_item` preset tab + `tag` preset tab |
| `src/components/RelationalPreviewDrawer.tsx` | Add remark entity support |
| `src/types.ts` | Update Expense interface with new fields |

