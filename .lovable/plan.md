## Goal

Make plan/preset sections more expressive and reliable:
1. WYSIWYG formatting (bold, underline, lists) for notes, feasibility notes, remarks, messages.
2. Quick-Add "Table" section (named rows/columns) editable in plan, rendered identically in shared report with horizontal/vertical scroll on overflow + mobile friendly.
3. Rename support for Feasibility section (like IPR/Images already have).
4. Cephalometric: accept a full HTML file and render it faithfully in plan view + shared link.
5. Model Analysis: accept a PDF and embed it in a viewer (with download) instead of AI parsing — and analysis of whether the attached HTML/PDF can be parsed reliably without AI.
6. Undo last 3 actions across modules where applicable.

All without glitches / wiring gaps.

---

## Feasibility verdict (per item)

| Item | Verdict | Effort | Risk |
|---|---|---|---|
| WYSIWYG everywhere | Yes | M | Low – sanitised on read |
| Table section type | Yes | M | Low |
| Rename feasibility | Yes | S | None |
| Ceph raw-HTML embed | Yes | S | Medium – needs strict sandboxing |
| PDF embed for Model Analysis | Yes | S | Low |
| Reliable parse-without-AI of your samples | Yes for PDF, Partial for HTML | — | See "Parsing analysis" |
| Universal 3-step undo | Partial | L | High if global – recommend scoped undo |

No fundamental blockers. The risky pieces are #4 (HTML sandboxing) and #7 (undo scope) – addressed below.

---

## 1. WYSIWYG editor

**Library:** TipTap (already aligns with existing DOMPurify sanitiser in `src/lib/sanitize.ts`).
- Toolbar: bold, italic, underline, bullet list, numbered list, link, clear formatting. No images/scripts/iframes.
- New component `src/components/RichTextEditor.tsx` (controlled, outputs HTML string).
- New display component `src/components/RichTextView.tsx` that renders via `sanitizeHtml()`.

**Surfaces upgraded:**
- Plan notes (`treatment_plans.notes`)
- Feasibility section notes field
- Remarks (`plan_remarks.remark_text`) – stored as HTML
- Messages (`communications.body`) – stored as HTML
- Quick capture text body

**Storage:** existing TEXT columns; no migration needed. Backwards-compatible — plain text remains valid HTML.

**Shared report (`ReportView.tsx`, `JourneyView.tsx`, `PatientPortalPublic.tsx`):** swap plain `<p>` renders for `<RichTextView>` so formatting matches the editor exactly.

## 2. Table section

**New section_type:** `'table'`.

`data_json` shape:
```
{ title?: string,
  columns: [{ id, label }],
  rows:    [{ id, label, cells: { [colId]: string } }] }
```

**Quick-Add config in `PresetForms.tsx`:** new field `'table'` with column/row presets (admin defines defaults; plan editor can add/rename/delete rows & columns inline).

**Editor (`PlanEditor.tsx`):** new card with rename, +column, +row, drag-to-reorder, delete. Cell content uses the WYSIWYG editor (lightweight variant: bold/italic only, no lists).

**Renderer (`ReportView.tsx` + `PatientDetail.tsx` inline preview):**
```
<div className="overflow-x-auto max-h-[70vh] overflow-y-auto">
  <table className="min-w-full">…</table>
</div>
```
- Sticky header row; sticky first column on mobile (< sm). 
- Print stylesheet expands to full content; scroll only on screen.

No new tables in DB — reuses `plan_sections.data_json`.

## 3. Rename Feasibility

Mirror the existing rename pattern used by IPR/Images sections — add an inline `<Input>` bound to `caption` plus the same edit-pencil affordance. Pure UI change in `PlanEditor.tsx`; reader already honours `caption`.

## 4. Cephalometric — accept full HTML file

Studied your `inKD_CCA_Report.html`: self-contained, inline `<style>` + inline `<svg>` + plain tables. No external assets, no scripts. **Parses/renders perfectly without AI** if we treat it as a sandboxed document.

**Implementation**
- Upload accepts `.html` (or `.htm`).
- Store raw HTML string in `data_json.htmlDoc` (≤ 500 KB cap) and the file in storage for download.
- Render inside a sandboxed `<iframe sandbox="allow-same-origin" srcDoc={html}>` so author CSS doesn't leak into the app shell. We can additionally `DOMPurify` the string before injecting.
- Auto-size iframe by posting `scrollHeight` via a tiny injected script — or use `ResizeObserver` on `iframe.contentDocument.body`.
- "Download original" button retained.
- Keep the existing tracing-only path (cephSvg extraction) for legacy plans — both render side-by-side without conflict.

**Why not just extract the SVG?** Your HTML also contains the data tables (Skeletal / Dental / Soft Tissue). The full embed preserves them 1:1 with no parser drift.

## 5. Model Analysis — embed PDF

Studied your `sample model analysis report.pdf`: structured "Discrepancy Table" + checkboxes + values like `+1.0mm`, `73.6%`. **Reliable AI-free parse is feasible** — it's a structured 2D table — but every clinic's template differs. Embedding the PDF eliminates parse-drift entirely.

**Implementation**
- Upload accepts `.pdf` (already supported). Skip AI step when file is PDF.
- Store in existing assets bucket; signed URL via `get-shared-report` edge fn (already does this for images).
- Render:
  - In-app: `<embed type="application/pdf" src={url}>` with fallback to `<iframe>` and a "Download PDF" button.
  - Mobile: PDF.js worker via `pdfjs-dist` (lazy-loaded) renders pages as canvas for browsers that block inline PDFs (iOS Safari handles native, Android Chrome needs PDF.js).
- Keep AI parsing as an *opt-in* "Extract table data" button for users who want structured rows — but the default is embed-and-display.

**Parsing-without-AI verdict (your specific samples)**
- **PDF (Model Analysis):** Yes — `pdfplumber`/`pdf-lib` style table extraction would work on your sample's regular grid. But across clinics PDF layouts vary widely; recommend **embed by default**, optional parse on demand.
- **HTML (Cephalometric):** Yes for *your* template — it's deterministic. A small DOM-walker could pull each `<table>` into JSON without AI. But again, format varies; **render-as-is** is the reliable universal answer.

## 6. Universal undo (last 3 actions)

**Honest assessment:** a truly global cross-module undo is high-risk because actions span DB rows in many tables, edge-function side-effects, file uploads, and notifications. A wrong undo can corrupt data.

**Recommended scope (safe + useful):**
- **In-editor undo** inside `PlanEditor`, preset editor, RichText fields, table cells — already handled by `useState` history pattern. Add an explicit Cmd/Ctrl+Z + visible "Undo (×3)" button bound to a 3-deep ring buffer of editor snapshots before save.
- **Post-save undo toast** (already partially present via `src/lib/undo-toast.ts`) extended to: delete patient note, delete plan section, delete remark, archive task, status flip. Each action registers a compensating mutation kept for 10 s — proven pattern, no schema change.
- **Out-of-scope (would introduce bugs):** undoing invoice posting, payment, shipment dispatch, production stage advance, role/permission grants. These remain audited-only.

This delivers the *feel* of universal undo without the data-integrity risk.

---

## Technical section

**New files**
- `src/components/RichTextEditor.tsx`, `src/components/RichTextView.tsx`
- `src/components/TableSectionEditor.tsx`, `src/components/TableSectionView.tsx`
- `src/components/HtmlDocFrame.tsx` (sandboxed iframe with srcDoc + auto-height)
- `src/components/PdfEmbed.tsx` (embed + pdfjs fallback)
- `src/hooks/useUndoStack.ts` (generic ring buffer, depth 3)

**Edited**
- `src/pages/PlanEditor.tsx` – new section type wiring, rename feasibility, HTML upload, PDF embed branch, undo binding
- `src/pages/PresetForms.tsx` – "Table" quick-add config
- `src/pages/ReportView.tsx`, `src/pages/JourneyView.tsx`, `src/pages/PatientPortalPublic.tsx` – render `table`, `RichTextView`, `HtmlDocFrame`, `PdfEmbed`
- `src/pages/PatientDetail.tsx` inline plan preview – same renderers
- `src/lib/preset-catalog.ts` – add `'table'` field type
- `src/lib/sanitize.ts` – allow `<u>`, `<ol>`, `<ul>`, `<li>`, `<a target=_blank rel=noopener>`
- `src/lib/undo-toast.ts` – extend registry to new mutations

**Dependencies**
- `@tiptap/react @tiptap/starter-kit @tiptap/extension-underline @tiptap/extension-link`
- `pdfjs-dist` (lazy import only, ~50 KB gzipped)

**DB**
- No schema changes. New section type stored in existing `plan_sections.data_json`. Reader code falls back to plain string for legacy rows.

**Security**
- All HTML strings sanitised via `sanitizeHtml()` before render.
- Ceph HTML rendered inside `<iframe sandbox="allow-same-origin">` — no `allow-scripts`, no `allow-top-navigation`.
- PDF rendered via `embed`; signed-URL flow unchanged.
- 500 KB cap on stored ceph HTML; 25 MB existing cap on PDFs.

**Mobile**
- Tables: container `overflow-x-auto`, sticky first col, min cell width 8ch.
- Iframe & PDF: 100 % width, max-height `70vh`, pinch-zoom inside iframe.
- Toolbar collapses to overflow menu < 480 px.

**Backwards compatibility**
- Old plain-text notes/remarks remain valid — `RichTextView` treats unwrapped text as a `<p>`.
- Legacy cephSvg-only rows still render via existing branch.
- Legacy AI-parsed model analysis still renders via existing table branch.

**Verification**
- Unit tests for sanitiser allowlist, table data round-trip, undo stack depth.
- Manual: create plan with one of each section type, publish share link, open on mobile + desktop + print.
- `tsc --noEmit`, project-surface lint, notification-coverage lint.

---

## Out of scope (call out)
- Cross-module destructive undo (invoices, payments, dispatch) — would need event-sourced compensations.
- Collaborative real-time rich-text editing (single-user edits only).
- Inline image paste inside WYSIWYG — uploads stay in the Images section to keep storage governance simple.

Ready to proceed on approval.