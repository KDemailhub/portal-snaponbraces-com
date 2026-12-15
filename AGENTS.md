# Project rules

- List-level draft issuance uses issueDraftInvoice with a draft-only conditional update and returned row; database validation and events stay authoritative, preventing stale success and duplicate alerts.
- Combined project invoices use explicit item patient_id links and project-invoice.ts for project shares; never assign a whole combined balance to every linked project.

- All new monetary records resolve and freeze FX at save time; authorised manual rates win, otherwise live then workspace fallback, because historical USD roll-ups must never drift.

- Read src/lib/AGENTS.md before library edits; direct SQL notes live in docs/db-direct/.
- Case-request reads use typed entity IDs, never names, so names never grant access.
- Patient lab work uses pre-approved vendor_orders; clinic purchases use approval-gated purchase_requests, keeping care immediate and spending under HoD oversight.
- Approved plans are DB-locked (locked_at); change only via create_plan_refinement revisions, so approved content never changes.
- Plan/section writes require SQL can_author_plans (admin/design.edit); staff progress requires can_progress_plans, client decisions use decide_treatment_plan, so customers never author plans.
- Case/Shop requests share a server recipient resolver for creator, org-owner and admin alerts, so no UI path omits recipients.
- The case request form shows clients only their own practice and doctors; lab, company and assignments are admin-only but still auto-filled and saved, so access and billing wiring never depend on what clients pick.
- Autosave updates draft rows only, so late saves cannot revert submitted requests.
- Lab-less client cases default at conversion to the sole internal lab record, never a guess.

- Access = role grant AND org module switch (route_module SQL / routeModule client); aligner tracking uses its permission, not role lists. Clinical notes list shares the detail permission and requires clinical view, avoiding an unguarded chooser.
- Internal staff roles may never be held by members of client organisations (all orgs except is_internal) — DB trigger; clients never reach internal records.

- Role edits add/remove one role, never overwrite the set; setup templates are the default, preserving multi-role users.
- Admin actions check the caller's admin row explicitly, fail closed, and preserve multi-role admins.
- Client permission checks distinguish explicit user overrides from role grants and follow live has_permission precedence: resource override, module override, then role union; otherwise offered actions disagree with enforced access.

- Global Shop edits use SQL can_manage_catalogue (admin or non-client storefront.manage); client role lists cannot grant catalogue writes.
- Pending Shop photos stay private; approval alone copies selected photos to the public catalogue, preventing unapproved publication.
- Non-admin transactional email may only target addresses the caller can read via RLS (profiles, entity contacts, patient contacts); administrators may email anyone, so the app cannot be used as an open mail relay.
- App email uses the managed sender and existing template registry; load server environment without client defines, preserving secrets and platform-managed delivery.
- Setup screens show effective access from SQL effective_module_access, never browser re-derivation, so display matches enforcement.
- Stock lives in stockrooms: inventory_items.org_id NULL = central lab, otherwise the clinic organisation; clinic rows link to a central item via master_item_id, and access goes through SQL can_use_inventory — so lab jobs consume only lab stock and clinic procedures consume only the patient's clinic stock.
- Migrations 0001–0007 are replay no-ops; originals: docs/db-direct/replayed-migrations/. New DDL uses the migration tool to avoid policy overwrite.
- SQL receive_shop_order requires shopper/admin, approval and stockroom create access; one receipt per order prevents double credit.
- Shop and case conversion freeze the explicit legal issuer/prefix (shop-seller.server.ts, lab-seller.ts); missing seller blocks orders and billable conversion, never inferring buyer.
- Doctor stock reports follow procedure performers via RLS, avoiding false attribution.
- Patient prices: org_procedure_prices overrides presets.unit_price per organisation (project's clinic org); all price pickers go through src/lib/org-prices.ts; commissions stay shares of billed amounts, never a second price list — so one price has one home.
- Bill numbers use next_document_number with frozen issuer prefix, preventing collisions.
- Receipt posting uses invoker-RLS record_invoice_receipt with invoice locks, receipt/credit-derived balances and frozen FX; drafts stay drafts and DB events avoid partial saves or duplicate alerts.
- Draft invoice issuance is validated by invoices_enforce_draft_leave with optional tax location and safe array_append errors; live regression writes use isolated rollback fixtures, so existing financial records are never issued for testing.
- Production never auto-bills: conversion owns charges; standalone Billing is explicit. Delivery uses invoker-RLS deliver_shipment atomically for all jobs; DB events cover each project, never an arbitrary first.
- Test-record review is admin-verified, read-only, RLS-scoped; markers only nominate.
- Shop prices per organisation live in org_product_prices (variant > product > catalogue) resolved by src/lib/shop-org-prices.ts on both server and Shop screen; only catalogue managers write them, and shoppers in several organisations pay catalogue prices unless the order names one they belong to.
- Orgs: guided creation writes modules/record; memberships need record AND org rows.
- Consent signing is atomic via finalize_consent_signature; bound OTP/witness and guardian guards protect content; missing signatures block printing.
- Practice reports use SQL practice_analytics, which decides scope (admin/org owner-admin = whole clinic, others = own procedures and commission) per organisation, so clinics and doctors never see each other's figures.
- Catalogue pickers load presets through fetchAllRows pagination, because the backend caps responses at 1,000 rows and insurer-specific price rows would otherwise silently disappear.
- Patient portal logins are created only via patient-portal-login.server.ts (admin, or clinical.edit + can_access_patient); they hold only the patient role plus one project assignment and sign in by emailed link, so a patient login can never reach other records.
- Organisation message cleanup uses communication_inbox_state via scoped RPCs, never communications deletion; membership and existing message-read rights are both required, so archiving cannot grant access or erase clinical history.
- Mobile message surfaces constrain rich content inside shrinkable columns and keep fixed navigation safe-area clearance; navigation links retain canOpen checks so presentation fixes never grant access.
- On-screen wording follows docs/plain-language-glossary.md and error text goes through src/lib/friendly-error.ts; rewording never changes keys, stored or compared values, routes or permissions, so simpler words cannot change behaviour.

- Notification recovery uses existing email_send_log history, never an app-side email queue; admin actions verify the live admin role, use conditional claims and original recipient/key, and refuse uncertain or suppressed sends. Sender status requires own-message RLS read and returns counts only. Accepted sends are not labelled delivered.
