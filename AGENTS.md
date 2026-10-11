# Project rules

- All new monetary records resolve and freeze FX at save time; authorised manual rates win, otherwise live then workspace fallback, because historical USD roll-ups must never drift.

- Knowledge content has three separate homes and they never merge: `kb_documents` (citable, governed references), `kb_lexicon` (terminology only), `kb_internal_guidance` (uncited model instruction, platform-admin only) — mixing them would let internal prompts be cited or references silently steer the model.
- Every knowledge read must pass an explicit `use` (e.g. `reference_answer`, `clinical_reference`) and only `kb_doc_is_live` rows may answer — an unfiltered read lets draft, archived or off-purpose content answer users.
- Knowledge writes live in `src/lib/kb-admin.server.ts` / `kb-ingest.server.ts` and must prove the caller's permission with `has_permission` before touching the privileged client, because those modules bypass RLS.
- Knowledge source files stay in the private `kb-assets` bucket; store the object path and mint short-lived signed links on demand, so links cannot leak or expire mid-reindex.
- Patient lab work uses the pre-approved `vendor_orders` path; materials, consumables, equipment, and other clinic purchases use approval-gated `purchase_requests`, because patient care must not wait while general clinic spending needs HoD oversight.
- Plan authoring (create/edit treatment_plans and plan_sections) is gated in the database by can_author_plans (admin or design.edit); status moves by can_progress_plans; the plan screen mirrors it — so customers can view but never write plans.
- Case requests and shop orders use one server-side recipient resolver for creator acknowledgement plus organisation-owner and app-admin alerts, so UI paths cannot omit required recipients.
- The case request form shows clients only their own practice and doctors; lab, company and assignments are admin-only but still auto-filled and saved, so access and billing wiring never depend on what clients pick.
- Draft autosave may only update rows that are still drafts, so a late save can never pull a submitted request back to draft.

- Access = role grant AND org module switch (route_module SQL / routeModule client); aligner tracking uses its permission, not role lists. Clinical notes list shares the detail permission and requires clinical view, avoiding an unguarded chooser.
- Internal staff roles may never be held by members of client (clinic/lab) organisations — enforced by a DB trigger, because client users must not reach internal records.

- People hold several roles; role edits are additive (add/remove one role), never a whole-set overwrite, and setup templates are the default path for choosing roles — because overwriting collapsed multi-role users.
- Administrator-only server actions must query the caller's admin role explicitly and fail closed on lookup errors; selecting a single row from all roles rejects valid multi-role administrators.
- Client permission checks distinguish explicit user overrides from role grants and follow live has_permission precedence: resource override, module override, then role union; otherwise offered actions disagree with enforced access.

- The global Shop catalogue and item-request review are gated by SQL can_manage_catalogue (admin, or storefront.manage held by a non-client member), because role lists let client front-desk staff edit the shared catalogue.
- Pending shop-request photos live in the private shop-request-images bucket as paths and are read through signed links; only photos chosen at approval are copied to the public catalogue, so unapproved uploads never become public.
- Non-admin transactional email may only target addresses the caller can read via RLS (profiles, entity contacts, patient contacts); administrators may email anyone, so the app cannot be used as an open mail relay.
- Effective access shown in setup screens comes from SQL effective_module_access (has_permission + org switch), never from browser re-derivation, so the display cannot disagree with enforcement.
- Direct-applied SQL lives in docs/db-direct/ for rebuilds.
- Stock lives in stockrooms: inventory_items.org_id NULL = central lab, otherwise the clinic organisation; clinic rows link to a central item via master_item_id, and access goes through SQL can_use_inventory — so lab jobs consume only lab stock and clinic procedures consume only the patient's clinic stock.
- Migrations 0001–0007 are no-op stubs (originals in docs/db-direct/replayed-migrations/) because they were already live and replaying them would overwrite newer policies; new schema changes go through the migration tool again.
- SQL receive_shop_order requires shopper/admin, approval and stockroom create access; one receipt per order prevents double credit.
- Shop pricing uses caller RLS; public links price global products only. Both Shop views share search/gallery helpers to keep variant display consistent.
- My Orders uses frozen FX for local display, otherwise USD.
- Doctor stock reports follow procedure performers through RLS, not project doctors or completion users, to avoid false attribution.
- Patient prices: org_procedure_prices overrides presets.unit_price per organisation (project's clinic org); all price pickers go through src/lib/org-prices.ts; commissions stay shares of billed amounts, never a second price list — so one price has one home.
