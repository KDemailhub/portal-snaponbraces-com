# Fix HTML rendering + Production readiness audit

## Part 1 — Fix HTML report "big icon" issue

**Root cause:** `HtmlDocFrame` does a `fetch(src, Range: bytes=0-511)` probe before rendering. On Supabase signed storage URLs this commonly fails (CORS preflight on Range, or `content-type: application/octet-stream` with no leading `<!doctype` in first 512 bytes if the file starts with BOM/whitespace/comments). When the probe fails, the component drops to the "Preview unavailable / Open / Download" fallback card — which is the big icon + button the user is seeing.

**Fix:**
1. Remove the pre-flight probe entirely. An `<iframe src=…>` does not need CORS; the browser will load it directly.
2. Default `srcMode` = `'src'` when a URL exists, else `'inline'` when HTML exists, else `'fallback'`.
3. Add a real `onError` + `onLoad` empty-body check on the iframe; only drop to fallback if the iframe actually fails to load.
4. Keep sandbox `allow-same-origin` so the height auto-resizer continues to work for same-origin signed URLs; if cross-origin throws, keep a sane min-height (e.g. 800px) instead of collapsing.
5. Ensure `get-shared-report` continues to sign HTML URLs (already does) and stops trying to inline HTML (already removed). No edge function changes needed.
6. Verify in `ReportView`, `JourneyView`, `PatientDetail` that the props passed are correct (`html` only when `data_json.htmlDoc` is a real string, otherwise omit so `src` wins).

## Part 2 — Production-readiness audit

Run a focused sweep and produce `docs/production-readiness-report.md` updates. No behavior changes unless a P0 bug is found; P1/P2 items get logged for follow-up.

**Checks:**

1. **Share links / companion links wiring**
   - `get-shared-report` for `report | phase | journey` — verify token live-check, revocation, expiry, and media URL signing for all section types (`image`, `video`, `audio`, `pdf_doc`, `model_analysis`, `html_doc`, `cephalometric`).
   - `aligner-confirm-token`, `booking-link-resolve`, `appointment-companion-mint-booking-link`, `get-companion-asset-url`, `get-signed-asset`, `get-tool-asset` — confirm token validation, expiry, single-use where applicable, and CORS.
   - Public pages: `PublicBooking`, `PublicBookV2`, `PublicConsentVerify`, `PatientPortalPublic`, `AlignerConfirm`, `EmailUnsubscribe`, `Unsubscribe`, `JourneyView` (shared mode), `ReportView` (shared mode) — verify they don't require auth and don't leak data.
   - `share_link_views` audit table — confirm writes from all share endpoints.

2. **Inter-module wiring sanity** (no code changes unless broken)
   - `patient_id = project id` invariant — spot-check `entity_links`, `journeys`, `production_jobs`, `shipments`, `invoices`, `messages` joins.
   - Case-conversion → production job creation.
   - Asset deduplication (`asset_links`) across messages / case submission / plan sections.
   - Realtime channels for `messages`, `notifications`, `patient_events`, `appointment_change_requests`.
   - RBAC: spot-check `can_access_patient`, `has_role`, company-scope filters on key list pages.

3. **Performance & hygiene**
   - Run `scripts/lint-uncapped-queries.mjs`, `scripts/lint-notification-coverage.mjs`, `scripts/lint-project-surfaces.mjs`.
   - Run `supabase--linter` and triage P0 (RLS off, exposed secrets) vs accepted.
   - Check for N+1 in heavy pages (Dashboard, GlobalKanban, CRMHub).

4. **Email / domain handover**
   - Confirm `docs/email-domain-handover.md` covers SPF / DKIM / DMARC / MX for `info.inkd.snaponbraces.com`.
   - Verify `process-email-queue`, `send-transactional-email`, `handle-email-unsubscribe`, `handle-email-suppression` are deployed and idempotent.

5. **Tests + types**
   - `bunx vitest run` (expect 15/15 baseline + new HtmlDocFrame test if feasible).
   - Build / typecheck clean.

**Deliverables:**
- `src/components/HtmlDocFrame.tsx` — probe removed, iframe-first rendering with proper onError fallback.
- `docs/production-readiness-report.md` — refreshed checklist with PASS / WARN / FAIL per area, P0 items fixed inline, P1/P2 listed with owner + next step.
- Short summary in chat of what was found and fixed vs deferred.

## Technical notes

- The iframe `sandbox="allow-same-origin"` (no `allow-scripts`) is what isolates the document; removing DOMPurify is intentional so author CSS/layout renders verbatim.
- `srcDoc` mode is kept as a fallback only when an inline `html` string is explicitly provided (legacy plans).
- No DB migrations expected unless audit surfaces a missing GRANT or RLS gap.
