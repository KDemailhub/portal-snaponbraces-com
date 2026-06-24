## Problem

The consent editor's right-side preview only renders the **Body HTML** with placeholders substituted. The **Structured form** sections (Yes/No, signature, checkboxes, etc.) added below are stored to `consent_templates.fields` but never appear in:

- the editor's live preview
- the `ConsentGenerateDialog` clinical preview / print output
- shareable / printable HTML

So the "Structured form" tab feels disconnected. Separately, the same form-builder shape is already used by plan presets and request types but each surface ships its own renderer (`PlanEditor` rolls its own), so we duplicate logic and can't reliably export a form as a standalone HTML.

## Goal

One **`BuilderForm` renderer** that takes `BuilderSection[]` + an optional `values` map and renders the form in three modes — `preview` (sample values, non-interactive), `fill` (interactive, captures responses), and `print` (server-style static HTML). Wire it into:

1. Consent editor preview pane (right side, below the HTML preview)
2. `ConsentGenerateDialog` (preview + print include both HTML body and structured form)
3. Consent draft persistence (`consent_drafts.placeholders_resolved` already exists; add `fields_response` jsonb to capture filled values)
4. Request types & plan presets reuse the same renderer for preview (no behavior change for save paths)
5. HTML export: a `renderFormToHtml(sections, values)` pure function powers preview, print window, and a new "Download HTML" action

No DB migration is needed for the core fix; we only add **one** optional column (`consent_drafts.fields_response jsonb`) which is additive and nullable.

## Scope of edits

### New files

- **`src/components/form/BuilderForm.tsx`** — React renderer for `BuilderSection[]`.
  - Props: `{ sections, mode: 'preview'|'fill'|'print', values?, onChange?, sampleValues? }`.
  - Switch on `element.type` and render the matching control (single_line → Input, multi_line → Textarea, yes_no → radio pair, checkbox → Checkbox(es), radio → RadioGroup, dropdown → Select, date → date Input, number → number Input, signature → SignaturePad placeholder line, image/gallery/video/audio/pdf/file → muted placeholder card with element label, wysiwyg → contenteditable div / sanitized HTML in preview, tooth_chart/ipr/movement/feasibility/cephalometric/model_analysis/notes → small "Clinical widget: <label>" placeholder in preview mode, full clinical components only inside PlanEditor as today).
  - Respects `visible_when` against `values`.
  - In `mode='preview'` uses `sampleValues` (falls back to label) and disables inputs.
  - Pure presentational — no Supabase calls.

- **`src/lib/render-form-html.ts`** — pure function `renderFormToHtml(sections, values?)` returning a string suitable for the print window / HTML export. Mirrors `BuilderForm` switch in plain HTML/CSS.

### Edits

- **`src/pages/ConsentForms.tsx`**
  - Right preview pane: render `previewHtml` *and* `<BuilderForm sections={fields} mode="preview" sampleValues={SAMPLE_VALUES} />` underneath.
  - Add "Download HTML" button (uses `renderFormToHtml` + sanitized body) so a template can be exported as a standalone file.

- **`src/components/consent/ConsentGenerateDialog.tsx`**
  - Load the template's `fields` along with `body_html`.
  - In preview mode show body HTML, then `<BuilderForm sections={fields} mode="fill" values={fieldsResponse} onChange={setFieldsResponse} />` so the clinic can fill it before printing.
  - On Save draft / Print, write `fields_response` into `consent_drafts`.
  - Print window: append `renderFormToHtml(fields, fieldsResponse)` after the HTML body so the printed page includes the structured fields with the captured values.

- **`src/pages/PlanEditor.tsx`** *(non-destructive)* — keep the existing inline renderer; only swap the *non-clinical* element rendering (single_line, multi_line, dropdown, radio, checkbox, yes_no, number, date, wysiwyg, signature, file/media placeholders) to delegate to `BuilderForm` so behavior matches everywhere. Clinical widgets (tooth chart, IPR, etc.) stay as today.

- **`src/pages/PresetForms.tsx`** — add a small "Preview" tab beside the existing Edit form that renders `<BuilderForm sections={normalizeFields(currentFields)} mode="preview" />` so users editing a plan-preset/request-type see exactly what an end-user will see, without leaving the page.

### DB

One additive migration:

```sql
ALTER TABLE public.consent_drafts
  ADD COLUMN IF NOT EXISTS fields_response jsonb;
```

(GRANTs/RLS already exist for `consent_drafts`.)

### Cross-wiring kept intact

- `usePresetsLive('consent_templates')` already realtime-syncs editor → catalogue → patient picker.
- `catalog-xlsx.ts` already round-trips `fields_json` + `body_html` → no change needed; structured forms exported/imported continue to work.
- Share/public views (`PatientPortalPublic`, `JourneyView`) consume the same `presets.fields`; once they use `BuilderForm` for read-only preview, renamed section/element labels propagate automatically to public links — which addresses the prior "field names in share links should match preset names" requirement.
- Notifications, calendar, aligner tracking, change-request loop, RBAC, email infra: untouched.

## Out of scope (call out so we don't silently expand)

- Building a full WYSIWYG signature image-upload pad — `signature` element renders as a signature line in print and an upload placeholder in fill mode; persisted-signature feature can come later.
- Auto-mapping structured form responses into `patient_notes`/billing — current ledger entry on print already records the printed event; deeper wiring belongs in a separate pass.

## Acceptance checks

1. Open `/admin/catalog?tab=consent` → Edit a template → add a Yes/No element. Right preview pane shows the question with the Yes/No control immediately.
2. From a patient, Generate Consent → preview shows body HTML *and* the structured fields, both fillable; Print produces a single page with HTML body followed by filled fields and timestamps; Save draft stores `fields_response`.
3. `/admin/preset-forms` → editing a plan preset shows a Preview tab matching what PlanEditor renders.
4. Share link to a plan/journey shows renamed section/element labels (no stale labels).
5. `consent_drafts.fields_response` is nullable, so existing drafts continue to load.
6. No regressions in plan preset save, request type save, or Excel round-trip.
