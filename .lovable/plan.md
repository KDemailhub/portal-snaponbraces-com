## Goal

Run a systematic verification pass across the app, then fix what the checks actually show is broken — no speculative rewrites.

## Confirmed so far (from reads this turn)

- Shared-link plan tabs already resolve through the same preset overlay as the app: `get-shared-report` returns `presetFieldsByPlan`, and `JourneyView` / `ReportView` pass it into `PlanContentTabs`, which orders tabs by `overlay.orderedTitles`. So the naming/sequence path is wired; what remains is verifying it end-to-end against a real share link and covering plans whose rows carry no `plan_preset_id` (those still fall through to type-based tabs).
- Currency rendering is inconsistent. `BillingList` uses `formatMoney(amount, currency_local)` correctly, but:
  - `PublicEstimate.tsx` prints `{currency} {total.toFixed(2)}` (raw code, e.g. "USD 1200.00", no symbol).
  - `EstimateBuilder.tsx` totals print bare numbers with no symbol at all, and currency is a free-text `Input` rather than a picker from `CURRENCIES`.
  - `Billing.tsx` uses a local `currencySymbol` string variable rather than the shared `formatMoney` helper in several places.

Everything else below is stated as *to verify*, not as known-broken.

## Plan

### 1. Verification sweep (first, before edits)
Drive the running app with a headless browser and query the database read-only to capture actual state:
- Open a real published journey/report share link and the same plan in-app; diff tab labels and order. Include a plan with no explicit preset link to see the fallback behaviour.
- Open an estimate share link, a booking link, an appointment QR target, and a consent/capture token link; record HTTP status, rendered content, and console errors.
- Check assets: plan images, product images, PDF sections — in-app and via share link; confirm signed URLs resolve and watermark policy is applied for non-owners.
- Read `notification_templates` + `EMAIL_TEMPLATE_MAP` and cross-check every emitted `domain_events` type has a matching template; list any orphans in both directions.
- Run the linter/security scan and the repo's custom lint scripts (notification coverage, project surfaces, uncapped queries) and read the output in full.

Produce a findings list. Only confirmed findings get fixed.

### 2. Currency normalisation (already-confirmed work)
- Single source of truth: `formatMoney(amount, currency)` from `@/lib/money` everywhere money is displayed.
- `PublicEstimate`: symbol-formatted line totals, subtotal, freight, tax, grand total, and the converted-invoice view.
- `EstimateBuilder`: replace free-text currency input with a select bound to `CURRENCY_LIST`; format all totals; keep the frozen `exchange_rate` behaviour.
- `Billing.tsx`: route display values through `formatMoney` while leaving stored amounts and FX freezing untouched.
- Sweep receipts, expenses, ledger, financial dashboard, production/vendor costs for bare `toFixed(2)` money strings.

### 3. Shared-link plan sections
- Confirm parity in the sweep. If a gap appears, fix it in `PlanContentTabs` / `get-shared-report` only — same resolution code path for both surfaces, no server-side fuzzy inference reintroduced.
- Add a small unit test asserting label + order resolution from a preset fixture, so this stops regressing.

### 4. Wiring gaps found in the sweep
Fix in place, grouped by module: estimates ↔ invoices ↔ receipts ↔ ledger, inventory ↔ estimate lines ↔ job consumption, appointments ↔ booking links ↔ QR ↔ change requests, assets ↔ watermark policy, catalogue ↔ estimate item snapshots. Each fix is scoped to a confirmed finding.

### 5. Email / notifications / access requests
- Confirm the project uses Lovable email infrastructure only; remove any leftover second path if one is still present.
- Backfill missing `notification_templates` for uncovered event types; remove duplicates.
- Verify the signup/request-access flow end to end: submit → admin queue → approve/reject → notification + email.

### 6. Report
A written findings-and-fixes summary at the end: what was checked, what was broken, what changed, and anything deliberately left alone.

## Technical notes

- No schema changes are anticipated; if the sweep reveals a missing column or policy, that becomes a separate migration for approval.
- Money display changes are presentation-only — stored `amount_base` / `exchange_rate` snapshots stay untouched so historical totals don't drift.
- Edge functions touched (if any) will be redeployed in the same pass.
