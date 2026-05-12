Plan:

1. **Financial ledger drill-down**
   - Change the Client Ledger aggregation so each client row keeps its underlying invoice list, patient/project id, invoice number, currency, status, paid/balance details, and dates.
   - Make each client row clickable to expand/collapse all invoices under that ledger line.
   - Make each expanded invoice row open the invoice route (`/billing/:invoiceId`) so the existing bottom tab system opens/activates that invoice as a cross-relational tab.
   - Add a project navigation action from the ledger row/invoice detail where `patient_id` exists, opening `/patient/:patientId` in the tab system.

2. **Bottom tab close should close the view**
   - Fix the tab identity mismatch: tabs are stored as resource ids like `patient:<id>` / `invoice:<id>`, but the tab bar currently checks active tabs using the raw route string.
   - Reuse the same route-id resolver for active tab detection, pin state, auto-scroll, and close handling.
   - Ensure closing the active bottom tab navigates to the most recent remaining tab, or a safe module route if none remain, instead of leaving the closed view visible.
   - Apply the same active-close behavior in the overflow sheet/context menu so all close paths behave consistently.

3. **Companion link aligner restructuring and wiring**
   - Update the companion portal data function to return **all active aligner treatments** for the project, not just one latest treatment.
   - Include each aligner’s schedule rows from `aligner_changes` so the patient sees the real stage schedule, confirmed stages, current stage, next due stage, overdue state, and arch-specific details.
   - Update the public companion page to render the full aligner schedule per arch with previous/current/next context and stage timeline, not the old single summary-only view.
   - Make patient actions target the correct treatment: confirm next aligner, backtrack, and report a concern should send `treatment_id`, arch, aligner number, note, and timestamp.
   - Update the portal action function so it updates the same aligner treatment/change records used by the internal Aligners tab, then fans out notifications/inbox alerts to the care team.
   - Fix incorrect internal notification links that point to `/patients/:id`; they should point to `/patient/:id?tab=aligners`.

4. **Targeted adjacent bug sweep**
   - Search for other tab route-id mismatches and incorrect `/patients/` links in nearby navigation/notification code.
   - Check ledger/invoice route links from billing/project surfaces for read-only invoice opening consistency.
   - Validate with focused checks: current project ledger expansion, opening invoice/project tabs, closing active bottom tab, and companion link unlock + aligner schedule display/action flow.