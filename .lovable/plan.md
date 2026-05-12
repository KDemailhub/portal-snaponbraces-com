## What I found

The reported failures are real and traceable:

1. **Production stage move is failing because a database trigger references `patients.name`, but the actual column is `patients.patient_name`.**
   - The failed network request returns: `column p.name does not exist`.
   - This blocks stage moves when a job reaches terminal stages like dispatched/delivered because the auto-invoice trigger runs and crashes.

2. **Currency conversion is backwards for how users expect to enter INR.**
   - Current app/database logic treats the rate as `1 INR = ? USD`.
   - You want normal business entry: `1 USD = ? INR`.
   - This needs both UI wording and database calculation changes, otherwise invoices, receipts, expenses, and financial rollups will disagree.

3. **Financial ledger has incomplete base-currency math.**
   - Some places use frozen `amount_base`, but some outstanding/balance calculations still use local `balance_due` directly or multiply by exchange rate.
   - After switching exchange rate direction, those must divide by the USD-to-local rate.

4. **Billing “merchant” wording is confusing.**
   - In this app it means the seller/business/lab issuing the invoice, not a payment merchant.
   - The UI should say **Seller / Lab / Company details** and keep CRM auto-fill.

5. **Companion link has some aligner actions wired, but the patient view is still too minimal.**
   - It has current aligner, switch/backtrack/problem actions, appointment request, messages, uploads.
   - It still needs the promised patient-facing restructure: clearer treatment schedule, previous/current/next aligner context, visible due dates, and after-action refresh/notifications with no hidden wiring gaps.

## Implementation plan

### 1. Fix production stage movement at the source
- Add a database migration to replace the broken production completion auto-invoice trigger function.
- Change all `p.name` references to `p.patient_name`.
- Keep idempotency so terminal-stage moves do not duplicate invoices.
- Ensure stage moves update `production_jobs.current_stage`, insert stage history, log lifecycle activity, and keep notifications/domain events intact.

### 2. Normalize currency conversion everywhere
- Treat saved `exchange_rate` / `fx_rate` as: **1 USD = X selected currency**.
- Update database trigger formulas:
  - Invoice USD/base amount = `local invoice total / exchange_rate` for non-USD.
  - Receipt USD/base amount = `local receipt amount / invoice exchange_rate`.
  - Expense USD/base amount = `local expense amount / fx_rate`.
- Preserve existing historical `amount_base` snapshots, and only invert legacy non-USD rates that look like old local-to-USD rates.

### 3. Update Billing invoice editor UI and save logic
- Change the field label from `Exchange Rate (1 INR = ? USD)` to `1 USD = ? INR`.
- Add helper text showing the base conversion preview, e.g. `₹8,300 ≈ $100`.
- Default known rates using USD-to-local direction, not local-to-USD.
- Keep invoice line item totals in the selected currency.
- Save `currency_local`, `exchange_rate`, `amount_usd` local amount, and frozen `amount_base` consistently via database triggers.

### 4. Fix financial ledger and billing list rollups
- Replace balance conversions that currently do `balance_due * exchange_rate` with correct base conversion using frozen/base-aware logic.
- Use `amount_base` for billed totals where available.
- Use converted base balance for outstanding, aging buckets, client ledger, and patient account statement.
- Ensure INR and all non-USD invoices appear and are included correctly in Financial Ledger.

### 5. Clarify “merchant” details
- Rename **Merchant Details** to **Seller / Lab / Company Details**.
- Rename **Business Name** to **Seller / Lab / Company Name**.
- Keep the same stored `merchant_details` object for compatibility; only change UI language.
- Ensure it still auto-fills from the lab/company CRM record when available.

### 6. Complete companion link restructure and wiring
- Rework the companion portal aligner section into a patient-facing treatment panel:
  - current aligner and total count
  - last change date
  - next due/change date
  - previous/current/next aligner chips
  - simple schedule preview
  - clear buttons for “I switched”, “Went back”, and “Report a problem”
- Keep appointment request, message, and progress photo actions visible and reliable.
- Ensure every companion action creates:
  - `patient_portal_actions` audit row
  - notification(s) to the care team
  - inbox/agent alert where relevant
  - updated aligner treatment state for switch/backtrack
- Refresh the portal after successful aligner actions so the patient immediately sees the new aligner number.

### 7. Final verification
- Verify production stage movement no longer returns `column p.name does not exist`.
- Verify an INR invoice using `1 USD = INR rate` stores a sensible USD/base amount.
- Verify Financial Ledger includes INR/non-USD invoices in revenue, receivables, aging, and client ledger.
- Verify billing patient statement outstanding uses base conversion correctly.
- Verify companion link PIN + aligner actions load and refresh without breaking notifications.