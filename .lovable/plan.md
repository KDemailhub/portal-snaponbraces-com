# Currency and FX completion

## Outcome
- Show the exact note “Enter custom FX rate or click Save with live rate fetch” only when creating a record in a currency different from its default currency.
- Keep currency codes and symbols consistent in selectors, totals, saved records, exports, and history.
- Fetch and freeze a current FX rate at save when no custom rate was entered; preserve an authorised custom rate unchanged.
- Apply the same rule to invoices, estimates, expenses, and every automatic invoice-creation path.

## Implementation
1. Centralise save-time FX resolution so all money-entry paths use the same USD-base convention, live-rate fallback, validation, source label, and capture timestamp.
2. Update invoice and estimate creation so switching away from the default currency reveals the concise note and saving resolves the final rate.
3. Update expenses to start from the applicable default currency, use the complete supported currency list with symbols, show the note only after switching currency, and freeze the rate/source/base amount.
4. Replace unsafe hardcoded non-USD rates in automatic invoice paths while preserving existing historical records and test fixtures.
5. Confirm saved invoice/estimate/expense views expose the stored currency and FX provenance without clutter.

## Verification
- Add focused tests for live rate, custom rate, fallback rate, USD, unsupported/missing rate, and historical immutability.
- Run TypeScript checks, all consistency checks, automated tests, and the application build.
- Walk invoice, estimate, expense, billing dashboard, and related generated-record flows on desktop and phone, checking symbols, totals, layout, and errors.
