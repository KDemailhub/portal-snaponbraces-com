## Root causes of what you're seeing

1. **"Bucket not found" PDF + "inKD" placeholder cephalometric in the shared journey link**
   `supabase/functions/get-shared-report/index.ts` only signs storage URLs for `image / video / audio` (see `MEDIA_SECTION_TYPES`). PDF (`model_analysis`) and HTML (`cephalometric`) sections are returned with their raw, unsigned storage paths, so the public viewer hits storage with no token and gets back the `{"statusCode":"404","error":"Bucket not found"}` JSON — which `PdfEmbed` then renders as the PDF body, and `HtmlDocFrame` falls back to the inKD logo card.

2. **Plan subtitle shows `<ol><li><p><strong>Cephalometric raw…`**
   `JourneyView` (shared link) prints `plan.notes` directly. Notes are now rich-text HTML, so the tags leak into the subtitle. Same risk wherever a notes preview is shown.

3. **Quick-add naming is too clinical.** "Model Analysis" and "Cephalometric" are really just "PDF document" and "HTML document" slots — keep the clinical labels as defaults but expose them as generic doc types so any plan can drop a PDF or an HTML report in.

## Plan

### A. Shared link rendering (production blocker)

- Add `pdf` and `html` handling to `get-shared-report`:
  - Extend signing to also cover `model_analysis` and `cephalometric` (and the new `pdf_doc` / `html_doc` types). Use the same `resolveMediaUrlFromSection` path so storage_path / file_url / media_key fallbacks all work.
  - For HTML sections, return both a signed URL and (when small) inlined sanitized HTML so mobile renders inline without a second network call.
- `HtmlDocFrame`: if `src` returns non-HTML/4xx, show the friendly "Open / Download" fallback instead of the inKD logo card.
- `PdfEmbed`: detect when `<object>` resolves to a JSON/error body and swap to the "Open / Download" fallback automatically.

### B. Plan subtitle / notes hygiene

- Strip HTML tags from notes before they're shown as a one-line subtitle (`JourneyView` plan header, `PatientDetail` mini-preview, share-link list rows). Keep full WYSIWYG rendering inside the section body via `RichTextView`.
- Add a tiny `htmlToPlainPreview(html, max=120)` helper in `src/lib/format.ts` and reuse it everywhere a notes preview is rendered.

### C. Quick Add → "PDF Section" and "HTML Section"

- In `PresetForms` quick-add palette and `PlanEditor` "Add section" menu, add two generic types: **PDF document** and **HTML document**. Keep `model_analysis` / `cephalometric` as preset labels that map to those generic types (no DB migration needed — they're already the same rendering path).
- Both types share: caption, upload, replace, delete, undo, and share-link rendering.

### D. Tables: paste tabular data

- In `TableSectionEditor`, add a "Paste from clipboard" button + a `onPaste` handler on the grid that:
  - Parses TSV (Excel/Sheets default) and CSV.
  - Expands rows/cols to fit, fills cells, optionally promotes first row to column headers.
- Also add "Copy table" to read the grid back out as TSV (round-trip with Excel).

### E. Messages: media attachments tagged to assets

- In `Messages` composer and `PatientPortalPublic` composer:
  - Add an "Attach" button → upload to `case-files` bucket under `messages/{patient_id}/{message_id}/…` AND insert a row into `assets` with `related_id = message:{message_id}`, `tags = ['message', role, …]`.
  - Render attachments inline (image thumb / audio / video / file chip with download).
  - Asset rows are picked up by existing CRM/Assets/Patient timelines automatically because they're written to the shared `assets` table.
- Same `assets` row makes the file discoverable from Global Assets, Patient Detail, and any role surface that already lists assets — no per-module wiring needed.

### F. Performance pass (keep app snappy)

- Add `React.memo` to heavy list rows (`FeasibilityCard`, `TableSectionView`, plan section cards).
- Lazy-load `RichTextEditor` (TipTap) via `React.lazy` — it's only needed when editing, not when viewing.
- Lazy-load `PdfEmbed` and `HtmlDocFrame` on the shared view.
- Confirm `react-query` cache TTLs on `JourneyView` (already 30s; verify no duplicate invalidations on every render).

### G. Verification

- `tsc --noEmit` + vitest.
- Browser preview the shared link `inkd.snaponbraces.com/journey/<token>` for the Liam Hayes case in the screenshots — confirm: plan subtitle is plain text, PDF renders or falls back cleanly, HTML renders inline, paste-into-table works, message with attachment shows up in patient timeline.

## Technical notes

- No DB migration required; section types `pdf_doc` / `html_doc` already exist in the union, and `model_analysis` / `cephalometric` keep working unchanged.
- Edge function change is additive — old shared links keep working.
- All new uploads go through the existing `case-files` bucket + `assets` table, so RLS, audit, and global-asset listing are inherited.
- Undo hook (`useUndoStack`) already in place — wire it for paste-table and attachment-delete.

## Out of scope (call out, do later if you want)

- Universal cross-module 3-step undo button (hook exists; not wiring to every page in this pass).
- Migrating existing rich-text notes to add inline plain-text shadow column (preview helper handles it at read time instead).