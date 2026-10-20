# Knowledge rules

- Organisation display quotes use org-price-preview.ts with labelled market/fallback FX; retain custom fee currency and leave save-time billing snapshots untouched.
- Organisation review exports use org-price-workbook.ts with org IDs and all loaded prices; import stays disabled until atomic eligibility-aware apply exists, preventing exports from implying service grants.

- Identity-review badges use useNavCounts with caller RLS, user-keyed cache, realtime and polling; /admin/identity is the sole resolution screen, avoiding duplicate queues.

- Knowledge content has three separate homes and they never merge: `kb_documents` (citable, governed references), `kb_lexicon` (terminology only), `kb_internal_guidance` (uncited model instruction, platform-admin only) — mixing them would let internal prompts be cited or references silently steer the model.
- Every knowledge read must pass an explicit `use` (e.g. `reference_answer`, `clinical_reference`) and only `kb_doc_is_live` rows may answer — an unfiltered read lets draft, archived or off-purpose content answer users.
- Knowledge writes live in `src/lib/kb-admin.server.ts` / `kb-ingest.server.ts` and must prove the caller's permission with `has_permission` before touching the privileged client, because those modules bypass RLS.
- Knowledge source files stay in the private `kb-assets` bucket; store the object path and mint short-lived signed links on demand, so links cannot leak or expire mid-reindex.
- My Orders uses frozen FX for local display, otherwise USD, so shown totals never drift.
- Admin sign-in strength (session AAL, not factor enrolment) is decided in admin-aal.ts and enforced only behind the admin_aal2_required flag, so it is observable before it can lock anyone out.
- Shared reports, phases and journeys validate the active parent project before loading clinical sections or signing media; privileged reads bypass RLS and must enforce the archive tombstone explicitly.
- Companion reads, actions, uploads and media signing use SQL companion_access as the credential authority; derived bookings also bind the original companion token hash and recheck the parent, so archive, revocation, expiry, PIN changes and token rotation cannot leave a detached booking capability. Legacy unbound companion bookings fail closed and require reissue, not inferred backfill.
- Admin-only copy_org_prices/seed_org_stock add missing rows only; reruns preserve prices/stock.

- Consent Render and Generate share resolveConsentContext; typed project links determine identity and phases scope plans, preventing platform or cross-project substitution.
