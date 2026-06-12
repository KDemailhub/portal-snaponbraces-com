Plan to implement exactly this flow:

1. Clinical layout
- Keep the dental chart exactly as the main left/top clinical surface.
- Move `Procedures & Ledger` directly below the dental chart on desktop, replacing the old reconciliation-ledger position.
- Keep the right-side desktop panel only for `Findings` and `Plans`.
- Keep mobile as stacked/docked tabs, but simplify the workflow tabs to match the same order and avoid hiding procedure content.

2. Procedures & Ledger workflow
- Remove `Procedures & Ledger` from the desktop right-side workflow tabs.
- Make `Procedures & Ledger` a full-width left-column panel under the chart so procedure rows, comments, and ledger entries have enough visible space.
- Keep two simple paths inside it:
  - Add direct procedure/comment entry for follow-ups or simple visits without creating findings/plans.
  - Select/start/complete existing planned procedures generated from treatment plans.
- Keep the “send to bill” action only for completed unbilled procedures and only for roles/permissions allowed to forward to invoicing.
- Remove clinical-side billing summaries/invoice lists; billing visibility stays in Billing modules and the patient Billing tab.

3. Billing rows and actions
- Keep billing information in the Billing section and case Billing tab rows.
- Add/standardize the three-dot row action menu for case Billing invoice rows, not just the main Billing list.
- Gate row menu options by RBAC/permissions:
  - View: invoice view permission.
  - Edit: invoice edit permission.
  - Record Payment: payment permission only, and only for unpaid/partial/non-cancelled invoices.
  - Delete: admin/accounts-style delete permission only.
- Hide billing nav/menus/badges from roles that cannot view invoicing.

4. Fix “Billing notifications empty” properly
- Replace the Notifications page’s local fetch/filter with the shared notifications provider so it uses the same live data as the bell/nav and refreshes consistently.
- Keep robust billing matching by link, title, and body.
- Add backend billing reaction wiring so billing lifecycle events create billing notifications for permitted finance/reception roles, not only the patient owner.
- Add explicit event handling for `invoice.created`, `invoice.sent`, `receipt.recorded`, and `invoice.paid` so links point to `/billing/...`, which makes the Billing notification tab populate correctly.

5. Open invoice badges in navigation
- Ensure open invoice count includes unpaid/partially paid/overdue invoices, uses billing view permission, and appears in desktop Sidebar and mobile More/Bottom surfaces only for permitted roles.
- Keep the count realtime via the existing invoice/receipt invalidation path.

6. Validation
- Check the affected files for type/import consistency.
- Verify the notification query/data shape and that billing-like notifications exist after wiring.
- Verify desktop layout: chart left, procedures ledger below, findings/plans right.
- Verify mobile still has accessible stacked/docked workflow without introducing overlap.