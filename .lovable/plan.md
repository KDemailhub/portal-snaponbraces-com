
# Product Catalog & Estimate Pipeline

Build a sellable-product catalog (separate from the clinical Catalogue of presets/procedures) and a lifecycle Estimate → Proforma → Final Invoice, delivered to clients via a public share link and closed by staff recording payment.

---

## 1. Data model (hybrid)

New tables, all with the standard four-step (create → grants → RLS → policies) and `updated_at` trigger. `inventory_items` stays as-is; variants can optionally link to it so stock decrement reuses `inventory_transactions`.

- `product_categories` — `id`, `parent_id` (self-FK, nullable → hierarchical tree), `name`, `slug`, `sort_order`, `is_active`, `image_url`.
- `products` — `id`, `category_id`, `name`, `description`, `kind` ('physical' | 'service'), `base_price`, `freight_per_unit`, `tax_rule` (jsonb: `{mode: 'inclusive'|'exclusive', rates: [...]}`), `images` (jsonb array of storage paths), `is_active`, `sort_order`.
- `product_variants` — `id`, `product_id`, `name` (e.g. "Large / Blue / Tier 2"), `attributes` (jsonb), `price_override` (nullable → falls back to `products.base_price`), `freight_override` (nullable), `sku`, `stock_qty` (nullable — used when `inventory_item_id` is null), `inventory_item_id` (nullable FK to `inventory_items`), `is_active`, `sort_order`.

Estimate lifecycle **reuses `invoices`** (cleaner: existing print engine, credit tracking, receipts, RLS, financial-module wiring all keep working). Additions:

- `invoices.type` gains values: `'estimate' | 'proforma' | 'final'` (existing `'standard'` stays for legacy).
- New columns: `parent_invoice_id` (uuid, self-FK — links proforma → source estimate, final → source proforma), `is_dynamic` (boolean — client can edit selections), `client_selection_locked_at` (timestamptz), `share_token` (text, unique) with `share_expires_at` and `share_pin` (reuses existing share-token helper pattern).
- `invoices.items` (jsonb) line shape extended: each row can carry `product_id`, `variant_id`, `qty`, `unit_price`, `freight_per_unit`, `tax_rate`, `optional` (boolean — client can toggle in dynamic mode), `selected` (boolean — client's pick).

Number series: `EST-YYYY-####`, `PRO-YYYY-####`, `INV-YYYY-####` (existing invoice series unchanged).

Migration also seeds a top-level `Uncategorised` category and adds indexes on `products.category_id`, `product_variants.product_id`, `invoices.parent_invoice_id`, `invoices.share_token`.

## 2. Admin UI

- **New route `/storefront`** with three tabs: **Categories** (tree view, drag-reorder), **Products** (list + editor sheet: images uploader → private storage, base price, freight, tax rule, kind), **Variants** (inline under each product with price/freight overrides and optional link-to-inventory picker).
- **Estimate builder** at `/billing/estimate/new` (extends existing `Billing.tsx` pattern):
  - Client picker (existing patient/entity picker), billing-address placeholders auto-fill from CRM.
  - Product/variant search modal pulling from `products` (fuzzy on name/SKU).
  - **Type toggle**: Static (fixed) vs Dynamic (client-editable).
  - For Dynamic: per-line `optional` checkbox and "suggested qty" to seed the client view.
  - Live totals: subtotal + freight + tax → grand total (reuses `src/lib/money.ts` helpers).
- **Lifecycle actions** on the estimate detail:
  - "Send to client" → generates `share_token`, opens `ShareSettingsDialog` (already generalized) with expiry + PIN.
  - When status flips to `approved`: locks lines, creates child `type='proforma'` invoice (copy of selected lines only), emits `estimate.approved` domain event.
  - On proforma "Mark paid" (existing `RecordPaymentDialog`): once balance ≤ 0, auto-creates child `type='final'` invoice, decrements stock (via `inventory_transactions` when variant is inventory-linked; otherwise `product_variants.stock_qty`), emits `proforma.paid` + `invoice.final.created`.

## 3. Public client experience

- **New public route `/estimate/:token`** (unauth, mirrors journey/plan share pages).
  - Static mode: read-only line list + Approve / Reject buttons + optional PIN gate.
  - Dynamic mode: interactive catalog card grid, variant dropdowns, qty steppers, optional-line toggles; totals recalc in real-time; Approve locks selections; Reject sends back with a note.
  - Approval path posts to a new edge function `estimate-decide` that verifies token+PIN, snapshots selections into a locked `items` jsonb, flips status → `approved`, and triggers the proforma creation server-side (avoids client tampering).
- Public page hides all internal chrome (matches existing shared-report page look-and-feel).

## 4. Edge functions

- `estimate-decide` — verifies token/PIN, applies client selections, transitions estimate → approved, spawns proforma. Uses service role.
- Reuses existing `send-transactional-email` + `EMAIL_TEMPLATE_MAP` — new template keys added: `estimate.sent`, `estimate.approved`, `estimate.rejected`, `proforma.created`, `proforma.paid`, `invoice.final.created`. Templates follow the existing branded React Email pattern under `_shared/transactional-email-templates/`.

## 5. Notifications & events

- New `domain_events` types wired through `event-dispatcher`: `estimate.created|sent|approved|rejected`, `proforma.created|paid`, `invoice.final.created`.
- In-app notifications go to the assigned staff owner (creator + primary_user_id); emails go to the client contact captured on the estimate. Admin-copy toggle honours the existing `AdminSignupRequests`-style per-event admin CC flag.

## 6. Financial module integration

- Final invoices land in the existing Billing list with `type='final'`; existing receipts, credit-tracking, print, and analytics keep working unchanged because we reuse the `invoices` table.
- New Analytics tile "Estimate → Invoice conversion" (count + $ volume) added to `Analytics.tsx` — small, additive.

## 7. Permissions

- New `permissions` rows: `storefront.view|manage`, `estimate.create|send|approve_override|delete`. Seeded into `role_permissions` for `admin`, `accounts`, `receptionist` (create/send/edit), `sales` (create/send), and view-only for `doctor`/`coordinator`. Enforced via existing `<Can>` component and RLS `has_role`/`has_permission` helpers.

## 8. Wiring & guardrails

- `RelationalChip` gains `product` and `estimate` types so line-level chips deep-link back to catalog and lifecycle docs.
- `catalogue-dependencies.ts` extended: deleting a product/variant checks references in `invoices.items` and blocks hard delete when used (offers Archive).
- Reuses existing `src/services/billing.ts` for all invoice mutations (adds `createEstimate`, `approveEstimate`, `convertToProforma`, `finalizeInvoice`) so `domain_events` emission stays centralized.
- Surface linter registry gets the new storefront + estimate pages so future contributors can't bypass the service layer.

---

## Technical notes

- **No changes** to `presets`, `procedures`, `inventory_items` schemas — variants optionally reference `inventory_items.id`; stock decrement uses `inventory_transactions` with `transaction_type='sale'`.
- Migration order per new table: CREATE → GRANT (authenticated + service_role; no anon since RLS scopes to workspace/role) → ENABLE RLS → CREATE POLICY (admin/sales/accounts full, others read-only).
- Public share endpoints validate `share_token` server-side only; token/PIN never bypass RLS because the edge function uses service role after explicit checks.
- All money math routed through `src/lib/money.ts` to keep currency + FX consistent with the rest of Billing.
- No Lovable Payments enabled per your answer — manual mark-paid only; the door is left open (a webhook could later call the same `finalizeInvoice` service function).

## Out of scope (flag for later)

- Online payment collection (Stripe/Paddle) — deferred.
- Client-authenticated portal — using public share link only.
- Multi-store / per-store inventory partitioning — single-store scope for now (Store ID linkage recorded on the invoice via existing `merchant_details` jsonb; no new table).
