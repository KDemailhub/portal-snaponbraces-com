## Goals

1. Clinical view: keep "Procedures & Ledger" as the merged surface but remove the in-clinic billing strip. Billing context belongs only in the Billing module.
2. Billing list: keep the per-row kebab (View / Edit / Record Payment / Print / Delete) gated by `billing-permissions`, and make sure it appears on **every** row (including project-grouped grid view) and on mobile.
3. Notifications: make the Billing tab actually populate.
4. Navigation: show a red badge with the count of open invoices (`sent`, `partially_paid`, `overdue`) on the Billing entry, RBAC-aware (hidden for roles without `canViewInvoice`).
5. Full wiring & realtime so badges/lists update without refresh; no regressions to existing RBAC.

## Changes

### 1. `src/components/clinical/ProceduresAndLedgerPanel.tsx`
- Delete the entire "Billing strip" block (totals, invoice rows, kebab, `RecordPaymentDialog`, invoice fetch + realtime, permission imports).
- Keep only the procedure-execution list (with the ad-hoc add row) **and** the `PatientNotesLedger` underneath, in that order — this restores the layout the old "Reconciliation Ledger" sub-tab occupied while preserving the new ad-hoc procedure entry shown in the screenshot.
- Drop unused imports (`useNavigate`, money helpers, dropdown, role, billing-permissions, services/billing, etc.).
- Props stay the same so `ClinicalWorkflowPanel` doesn't change.

### 2. `src/pages/BillingList.tsx`
- Confirm the kebab menu renders for **list** AND **grid** views (currently only the list path); add the same `DropdownMenu` to the grid card.
- No permission changes — `canEditInvoice/canRecordPayment/canDeleteInvoice/canPrintInvoice` already drive item visibility.

### 3. `src/pages/Notifications.tsx`
Two fixes:
- The billing tab matcher already accepts `/billing` and invoice/receipt keywords, but it misses titles like "Invoice sent— Safa Juma" when the dash glyph collides with `\b` — verify with an additional contains check (`/invoice|receipt|payment|refund|credit|expense|bill/i.test(title)`).
- Add a guard: when `tab==='billing'` and `filtered.length===0` but the underlying list has invoice/billing entries, log a single dev warning so future regressions are obvious. (Pure diagnostic, no behavior change for users.)
- Visual: keep counts on the tab (`Billing {n}`) so users can see at a glance whether any billing notifications exist.

### 4. `src/hooks/useNavCounts.tsx`
- Add `billingOpenCount` to `NavCounts`:
  ```ts
  supabase.from('invoices')
    .select('id', { count: 'exact', head: true })
    .in('status', ['sent', 'partially_paid', 'overdue'])
    .eq('is_deleted', false)
  ```
  cached 60s.
- Subscribe to `invoices` table changes inside the existing combined channel to invalidate that query.

### 5. `src/components/Sidebar.tsx` (+ `BottomNav.tsx`)
- Read `billingOpenCount` from `useNavCounts`.
- Render the count as a `Badge` next to the Billing header **only** when `canViewInvoice(role)` is true and `billingOpenCount > 0`. Same badge style as other nav counts.
- Mobile `BottomNav` already links to `/billing` when applicable — show the same badge there for parity.

### 6. RBAC sanity
- Sidebar/BottomNav Billing entry continues to honour the existing module-access checks; the badge is additionally hidden when `canViewInvoice` returns false.
- No DB / RLS changes — only UI gating.
- All actions on rows (kebab) keep using `billing-permissions` helpers; `RecordPaymentDialog` keeps its final guard.

## Out of scope
- No layout changes to PatientDetail beyond what the panel naturally affects.
- No new tables, RLS, or migrations.
- No mobile redesign of clinical or billing; we just confirm badges and kebabs render on mobile widths.

## Verification
- Build passes.
- Clinical → Procedures & Ledger no longer shows the totals/invoice rows; ad-hoc add row + ledger remain.
- Billing list grid view shows kebab; clicking "Record Payment" opens dialog; permissions hide items per role.
- Notifications → Billing tab shows the existing "Invoice sent" entries.
- Sidebar Billing shows a red badge with the open-invoice count; clears in realtime when an invoice is paid.
