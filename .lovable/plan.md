## Goal

Make USD the application-wide base currency. Allow invoices, expenses, payments, and presets to be entered in any currency (INR, EUR, GBP, AED, …) with a **manually entered exchange rate that is frozen on save**. Past records never mutate when FX changes later. KPIs and roll-ups always display in USD; per-row shows the local amount with its native symbol.

## Problems today

- `formatINR` is used everywhere → invoice grand total in USD but list views render `₹` for the same number.
- Expenses default to INR; KPIs hard-code INR.
- No `amount_base` snapshot — `amount_usd` column is misnamed but actually stores whatever currency was typed, then re-rendered as INR by the list.
- No global "base currency" setting; no FX rate table; no per-record frozen rate on receipts/payments.
- Service/preset prices have no currency context.

## Solution

### 1. Single source of truth for money

New helper `src/lib/money.ts`:
- `BASE_CURRENCY` from app settings (default `'USD'`).
- `CURRENCIES` registry: `{ code, symbol, locale, decimals }`.
- `formatMoney(amount, currency?)` — uses `Intl.NumberFormat`. Replaces every `formatINR` call.
- `formatBase(amount)` — convenience for KPIs.
- `convertToBase(amount, fxRate)` and `convertFromBase(amount, fxRate)`.

Deprecate `formatINR` (keep as alias that warns in dev) and migrate all 5 consumers.

### 2. Frozen FX snapshot per record

Every monetary record stores three fields, written once at save and never recomputed:

```text
amount_local   numeric   // what user typed
currency_local text      // e.g. "INR"
fx_rate        numeric   // 1 unit local = fx_rate × base   (USD)
amount_base    numeric   // amount_local × fx_rate, snapshot
```

When `currency_local === BASE_CURRENCY`, `fx_rate = 1` and `amount_base = amount_local`.

Roll-ups, KPIs, ledgers, financial dashboard → sum `amount_base` only.
Row displays → `formatMoney(amount_local, currency_local)`, with optional `≈ $X` muted suffix when not base.

### 3. Schema migration

- `invoices`: add `amount_local`, `currency_local`, `fx_rate`, `amount_base`. Backfill existing rows: `currency_local = 'INR'`, `fx_rate = 0.012`, `amount_base = amount_usd × 0.012` (or keep old `amount_usd` value as base — see Open question A). Keep old columns for compatibility; new code reads new columns.
- `expenses`: same four columns. Backfill `currency_local = 'INR'`, `fx_rate = 0.012`.
- `invoice_payments` (receipts): same four columns + `parent_invoice_currency` snapshot for display consistency.
- `presets` / service prices: add `currency` (default `'USD'`) so the small "$150" badge in the dropdown shows the right symbol.
- New table `app_settings (key text pk, value jsonb)` storing `{ base_currency: 'USD', default_fx: { INR: 0.012, EUR: 1.08, ... } }`. Single-row read on app boot, cached in a context.

A trigger on insert/update enforces: if `currency_local = base_currency`, force `fx_rate = 1`; always recompute `amount_base = amount_local * fx_rate` server-side so client cannot drift.

### 4. UI changes

- **InvoiceEditor (`Billing.tsx`)**: currency selector defaults to USD. When user picks a non-base currency, show "Exchange rate (1 X = ? USD)" input with the saved default pre-filled but editable. Once saved, the editor opens read-only with that frozen rate; changing the rate creates an "Adjust FX" audit entry rather than silently mutating the base amount.
- **InvoiceList / KPIs (`BillingList.tsx`, `FinancialDashboard.tsx`, `ReceiptsList.tsx`)**: KPI tiles use `formatMoney(sum(amount_base), 'USD')`. Per-row shows local amount + `≈ $X USD` muted when different.
- **ExpensesList**: same pattern. Default entry currency = `'USD'` (configurable). Existing INR-default state moves to settings, not hard-coded.
- **Service/preset dropdowns** (the "small number next to service name" issue): `${preset.currency_symbol}${unit_price}` instead of bare number.
- **Settings → Billing**: new card "Currencies" — base currency (locked to USD by default), table of supported currencies with default FX rate users can edit. New rates apply to *future* records only.

### 5. Receipts / payments

- Receipt inherits `currency_local` and `fx_rate` from its invoice automatically — user cannot change FX on a receipt (prevents drift between invoice and receipt totals). Stored `amount_base = amount_local * invoice.fx_rate`.
- Credit balance computed in invoice's local currency for display, in base for ledger.

### 6. Migration of consumers

Replace `formatINR(x)` → `formatMoney(x, row.currency_local || 'USD')` in:
- `src/pages/BillingList.tsx` (lines 241, 252, 263, 388, 390, 391, 423, 425, 461, 468–470)
- `src/pages/ReceiptsList.tsx`
- `src/pages/FinancialDashboard.tsx`
- `src/pages/ExpensesList.tsx` (totals tile + row)

KPIs always pass `'USD'`. Row-level passes the row's own currency.

### 7. Safety guarantees

- `fx_rate` and `amount_base` set in a `BEFORE INSERT/UPDATE` trigger so client bugs cannot mutate historical totals.
- Updating `app_settings.default_fx` does **not** touch any row — defaults are only read when creating new records.
- An "FX changed" badge on edit shows old vs new rate so users see the impact before confirming.

## Files touched

- New: `src/lib/money.ts`, `src/contexts/CurrencyContext.tsx`, `src/components/settings/CurrencySettings.tsx`
- Migration: 1 SQL file (columns, backfill, trigger, `app_settings` table + RLS)
- Edited: `Billing.tsx`, `BillingList.tsx`, `ExpensesList.tsx`, `ReceiptsList.tsx`, `FinancialDashboard.tsx`, `Settings.tsx`, `lib/format.ts` (deprecation alias)

## Open questions

**A. Existing data interpretation.** The `amount_usd` column currently holds whatever the user typed (often INR labelled with `$`). For backfill, should we treat existing values as:
  1. INR (multiply by ~0.012 to get USD base), or
  2. Already-USD (just copy into `amount_base`, set `currency_local='USD'`, `fx_rate=1`)?

  Option 2 is safest (no silent re-valuation of past invoices) and matches what the editor was actually saving. Recommend Option 2 unless you confirm otherwise.

**B. FX precision.** Store `fx_rate` as `numeric(18,8)` (8 decimals). OK?

**C. Per-line vs per-invoice FX.** Single FX per invoice (simpler, matches your "fixed conversion factor" wording). Confirm — this means line-item rates stay in the invoice's local currency.