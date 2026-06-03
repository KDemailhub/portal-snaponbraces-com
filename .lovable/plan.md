## Root cause of the "inKD blue circle" in Cephalometric

`get-shared-report` now signs `cephalometric` file URLs (good), but `JourneyView` only renders HTML when `sec.data_json.htmlDoc` is present — it never reads `sec.file_url`. So when the upload only sets `file_url` (the common case), the section renders **nothing**, and what's left visible is the branding watermark/logo (`branding_settings.logo_url` = the inKD round logo) bleeding through the empty content box.

## Plan

### A. Shared-link HTML rendering (the actual blocker)

1. Extend `HtmlDocFrame` to accept either `html` (inline) **or** `src` (signed URL). When `src` is supplied, use `iframe src=` + same sandbox. Fallback card ("Open / Download") if the URL is not HTML or 4xx (mirror the `PdfEmbed` probe).
2. In `JourneyView`, render order for `cephalometric` / `html_doc`:
   - `data_json.htmlDoc` → inline
   - else `file_url` → `<HtmlDocFrame src=...>`
   - else `data_json.cephSvg` → existing SVG path
   - else friendly "No content" + download link.
3. In `get-shared-report`, when the section type is `cephalometric` / `html_doc` and the resolved file is `< 200 KB`, fetch the bytes server-side and stuff them into `data_json.htmlDoc` so mobile renders without a second hop. Larger files just keep the signed URL.
4. Make sure `PatientDetail` mini-preview uses the same fallback chain so the in-app preview matches the shared view.

### B. Messages: attachments with cross-module dedup

1. Add an `Attach` button to the Messages composer (`src/pages/Messages.tsx`) and `PatientPortalPublic` composer with two sources:
   - **Upload new** → upload to `case-files/messages/{patient_id|global}/{yyyy-mm}/{sha256}.{ext}` and INSERT into `assets` with `related_id = 'message:<communication_id>'`, `tags = ['message', sender_role, ...]`, `case_id = patient_id || null`.
   - **Pick from library** → asset picker dialog (existing `GlobalAssets` query, scoped by `can_access_patient`) — selecting an asset just references its id, **no new row, no re-upload**.
2. **Dedup rule**: before upload, compute `sha256` of the file. If an `assets` row already exists with the same `file_url` hash suffix (or `tags` contains `sha:<hash>`), reuse that asset id instead of inserting a new one. Tag the existing asset with the additional `related_id` via a child `asset_links` join (new table) so the same physical file can appear under message X, plan Y, and patient Z without duplication.
3. Persist attachment refs on the message: write `communications.attachments = [{ asset_id, name, mime, size }]`. Render inline (image thumb / audio / video / file chip with `useAssetUrl` signed URL).
4. New tiny table `asset_links(asset_id, related_id, created_at, created_by)` with `(asset_id, related_id)` unique. Replaces ad-hoc duplication; `assets.related_id` stays as the primary owner. Add `GRANT` block per the public-schema rule.
5. Surfaces that already list assets (`GlobalAssets`, patient timeline, CRM hub, plan section gallery) read both `assets.related_id` and `asset_links.related_id` via a small RPC `get_assets_for(related_id)` so a message attachment shows up in patient/CRM/global without duplication.

### C. Undo coverage pass

- Already wired: plan section remove, plan delete, remark delete.
- Wire `undoToast` to:
  - Delete message (soft `is_deleted=true` then commit after 5 s).
  - Detach attachment from message (remove from `communications.attachments` + `asset_links`).
  - Bulk paste-into-table (snapshot prior `TableSectionData` via `useUndoStack`).
  - Delete plan-section caption / replace media (snapshot old `data_json`).

### D. Production-readiness sweep (no code changes unless a bug surfaces)

- `tsc --noEmit`, `vitest run`, `scripts/lint-uncapped-queries.mjs`, `scripts/lint-notification-coverage.mjs`, `scripts/lint-project-surfaces.mjs` — fix any new violations.
- `supabase--linter` for RLS / search_path warnings.
- Verify `get-shared-report` returns signed URLs for all 4 doc types; smoke-check Liam Hayes journey link.
- Check perf: lazy-load `RichTextEditor` (TipTap), `PdfEmbed`, `HtmlDocFrame` via `React.lazy` on shared view; memoise `FeasibilityCard`, `TableSectionView`, plan section rows.
- Redundancy: remove the now-duplicate `BookingLinkDialog` (legacy) referenced from comments — already disconnected, just delete the file.
- Confirm `share-utils` `SHARE_BASE_URL` matches the published custom domain (`inkd.snaponbraces.com`); env override path is intact.

### E. Email-domain readiness for `info.inkd.snaponbraces.com`

Goal: in a future workspace, connecting that subdomain for transactional + auth emails should be a one-step config change. Prep:

1. Centralise sender config: add `EMAIL_FROM` / `EMAIL_REPLY_TO` constants read from `Deno.env` in every `_shared/email-templates/*` and `send-transactional-email`, defaulting to `noreply@inkd.snaponbraces.com` until the new workspace overrides.
2. Audit `supabase/functions/auth-email-hook`, `send-transactional-email`, `process-email-queue`, `handle-email-suppression`, `handle-email-unsubscribe` — every `from:` string must come from the env constant, not be hard-coded.
3. Add `docs/email-domain-handover.md` covering: required DNS records (MX, SPF, DKIM, DMARC, Return-Path CNAME) for `info.inkd.snaponbraces.com`, where to set `EMAIL_FROM` / `RESEND_API_KEY` / `RESEND_WEBHOOK_SECRET`, how to point auth hook URL, how to verify with `preview-transactional-email`.
4. Confirm `email_domain--get_project_custom_domain` + `setup_email_infra` path will work cleanly — no blockers in current code.

### F. Verification

- Manual: open Liam Hayes shared journey → Cephalometric renders inline; Model Analysis PDF renders or shows the clean fallback; subtitle plain text.
- Manual: from Messages, attach a new file → it appears under patient timeline & global assets exactly once; pick same file from library in a different message → second message references the same asset row (no duplicate).
- Automated: `tsc --noEmit`, `vitest run`, the 3 lint scripts, `supabase--linter`.

## Technical notes

- New table `asset_links` is additive; existing `assets.related_id` queries keep working unchanged.
- HTML inlining in `get-shared-report` is size-capped (200 KB) to keep payloads light; larger files fall back to the signed `src` path.
- Email env constants are introduced as defaults — switching workspace just overrides the env var, no code changes needed.

## Out of scope

- Migrating historical message attachments into `asset_links` retroactively (only new attachments use the new join; the existing `assets.related_id = 'message:*'` rows keep working).
- Building a full-blown DAM with folders/tags UI for the library picker — picker reuses existing `GlobalAssets` list.
