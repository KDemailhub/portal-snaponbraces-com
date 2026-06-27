## Goal

Tighten the recently-added consent / form-builder / media surfaces so the app feels finished end-to-end:

1. WYSIWYG consent editor (no more raw text/HTML).
2. Section titles authored in plan presets flow through to shared Plan / Phase / Journey links.
3. Media tags drive **thumbnails** on Project, Case Request, Production, Shared, and User/CRM cards — with a deterministic fallback chain, and **initials** when no media exists.
4. Add **Stage** tag category (Before / Progress / After). Multi-select tagging in Case Request media (parity with global assets).
5. Global Assets: hide system/auto-ID tags from non-admins, add a slide-over **Tag Manager** with live-search add/remove, show full tag list on each asset's preview, give PDFs/videos/audio first-class selection + previews, role-scoped tag visibility, optional **tag color system**.
6. Sweep wirings (settings, presets, RBAC, realtime) so the change lands production-ready.

---

## Scope by area

### 1. Consent — WYSIWYG editor
**Files:** `src/components/consent/ConsentGenerateDialog.tsx`, new `src/components/ui/rich-text-editor.tsx`

- Add a small `RichTextEditor` wrapper around **TipTap** (`@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-underline`, `@tiptap/extension-text-align`, `@tiptap/extension-link`).
- Toolbar: **B / I / U / S**, H1 / H2 / H3, bullet & numbered list, blockquote, align L/C/R, link, undo/redo, clear formatting.
- Output: sanitized HTML (reuses `sanitizeHtml` from `src/lib/sanitize.ts`).
- Replace the current `<Textarea>` "Edit" mode in `ConsentGenerateDialog`. Keep "Edit HTML" toggle as an advanced view that swaps the WYSIWYG for the raw HTML textarea (so power users can still patch markup). "Preview" tab and print path stay unchanged — both already consume sanitized HTML.

### 2. Plan presets — section titles in shared views
**Files:** `src/lib/plan-section-normalization.ts`, `src/pages/JourneyView.tsx`, `src/pages/PatientPortalPublic.tsx`, any phase/plan share renderer that re-derives section labels.

- Today, shared/public views fall back to canned labels (e.g. "Treatment Plan", "Photos") even when the preset section was renamed. Trace through `plan-section-normalization` and the share renderers, and prefer `section.title` from the stored builder tree before applying any default.
- Verify the same `BuilderSection.title` is read in `BuilderForm`, share pages, print HTML (`src/lib/render-form-html.ts`), and PDF export (`src/lib/case-pdf.ts`).

### 3. Smart thumbnails + initials fallback

**Schema (migration):** add to `assets`:
```
ALTER TABLE public.assets
  ADD COLUMN is_thumbnail boolean NOT NULL DEFAULT false,
  ADD COLUMN thumbnail_scope text;     -- 'patient' | 'case_request' | null
CREATE INDEX assets_thumbnail_idx ON public.assets (patient_id) WHERE is_thumbnail;
```

**Resolver:** new `src/lib/thumbnail-resolver.ts`
```
resolveThumbnail({ patientId, caseRequestId }):
  1. asset where is_thumbnail = true (user-flagged)
  2. asset tagged "Extraoral Frontal"
  3. asset tagged "Lateral Cephalogram" / "Cephalometric"
  4. asset tagged "Intraoral Frontal"
  5. any image asset on the entity (latest)
  6. null  -> caller renders initials
```
Cached via React Query (`['thumb', patientId]`).

**Initials fallback:** new `src/components/ui/EntityAvatar.tsx` — round/rounded tile that shows the resolved thumbnail or computed initials (patient/case/user) on a deterministic color from the entity id hash. Reused everywhere.

**Tagging UI:** in any "Tag media" dialog and in the asset preview header, add a **"Set as thumbnail"** star toggle (admin + entity owner + roles with `assets:write`).

**Wire into:**
- `src/pages/CRMHub.tsx` project rows & cards.
- `src/pages/SubmittedCases.tsx` and `src/pages/CaseSubmission.tsx` case-request rows & cards.
- Shared/public hero strip on `src/pages/JourneyView.tsx`, `src/pages/PatientPortalPublic.tsx`, plan/phase share pages.
- `src/pages/ProductionDashboard.tsx` (kanban + list) job tiles.
- `src/pages/TeamManagement.tsx` and CRMHub user/contact tiles (uses `profiles.avatar_url` first, then initials — no media fallback for users).

### 4. Stage tags + multi-select tagging in Case Request
**Files:** `src/lib/tag-presets.ts`, `src/components/case-request/*` (the existing CR media panel), preset-seeder migration if Stage tags are persisted.

- Append a new category to `CLINICAL_TAG_PRESETS`:
  ```
  { label: 'Stage', tags: ['Before', 'Progress', 'After'] }
  ```
- Case Request media list: add checkbox column + sticky footer "Tag selected" action mirroring the global-assets bulk tagger (same `BulkTagSheet` component reused below).

### 5. Global Assets cleanup + asset viewer parity

**A. Hide system tags from non-admins**
- Tag with a leading `sys:` prefix (or `is_system=true` column on the tags table — pick whichever exists today). On read, filter out system tags for non-admins. Admins see them under a separate "System" facet.

**B. Slide-over Tag Manager (new component `src/components/assets/BulkTagSheet.tsx`)**
- Uses shadcn `<Sheet side="right">` to feel consistent with existing slide-overs.
- Live-search input. As user types: matching existing tags appear as suggestions; no match → "Create new tag '<x>'" row.
- Selected tags render as removable chips. Apply / Remove actions hit a single edge function or transactional rpc that:
  - de-dupes (`lower(tag_name)`),
  - on create, attributes `created_by = auth.uid()` so each user's namespace stays separate while admins see all,
  - emits one `assets_tagged` domain event for downstream subscribers.

**C. Asset preview tag list**
- Asset preview drawer shows full tag chip list. System tags are gated by `useRole().isAdmin`.

**D. PDF + video + audio parity in `src/pages/GlobalAssets.tsx`**
- Grid card per file type:
  - **PDF**: render first-page preview via existing `pdf.js` (already pulled in for the parser) or fallback `<iframe>` of the signed URL. Selectable checkbox, full preview in an inline modal with iframe + "Open in new tab" button.
  - **Video**: `<video preload="metadata" muted>` thumbnail; hover → autoplay-muted; click → modal `<video controls>`.
  - **Audio**: inline `<audio controls>`; preview drawer shows a simple waveform via `wavesurfer.js` (cheap, ~30 KB).
  - **Multi-select** works for every type → feeds the same `BulkTagSheet`.

**E. Role-scoped tag visibility**
- Add `created_by uuid` + `visibility text default 'private'` to the tags table (or wherever tag rows live — confirm `entity_preset_tags` vs presets row of `type='asset_tag'`).
- RLS: a tag is visible if `created_by = auth.uid()` OR `has_role(auth.uid(),'admin')` OR `visibility='shared'`. Admin sees all but UI shows the originating user as a small badge.
- Duplicate handling: per-user namespace keeps two users' "Final" from clashing; admin view groups them visually (`Final · @alice`, `Final · @bob`).

**F. Color system**
- Add `color text` to the tag row. Auto-pick from a curated palette based on category (Clinical = teal, Stage = amber, Custom = slate, System = neutral) when not user-set. Allow admins / tag creators to override via a colour swatch in the Tag Manager.
- Render chips with the colour (border + low-opacity bg) everywhere chips appear (Assets grid, asset preview, project card meta strip).

### 6. Wiring sweep / production readiness
- `usePresetsLive('inventory_items')` already covers media tag refresh; add an `entity_preset_tags` channel to the hook so the BulkTagSheet stays in sync across tabs.
- Update RBAC matrix entries for `assets:set_thumbnail`, `assets:tag_create_shared`, default-grant the first to clinical roles, the second to admins only.
- Settings → Presets: surface the new Stage category and the asset-tag namespace so admins can curate defaults.
- Lint: run `scripts/lint-notification-coverage.mjs` and `scripts/lint-project-surfaces.mjs` after the changes.
- Docs: append a short section to `docs/wiring-report.md` covering the thumbnail resolver and the tag visibility model.

---

## Technical notes

- **TipTap** is the recommended editor — small, headless, sanitizes well, has stable React bindings. Install via `bun add @tiptap/react @tiptap/starter-kit @tiptap/extension-underline @tiptap/extension-text-align @tiptap/extension-link`.
- The thumbnail resolver should be a single SQL view or an RPC `get_entity_thumbnail(patient_id uuid, scope text)` so non-RLS-aware callers (edge functions, export) get the same answer.
- All new tables/columns must follow the four-step migration pattern (CREATE → GRANT → RLS → POLICY).
- No changes to aligner tracking, AppointmentCalendar, Inbox, Journey RPCs.

## Out of scope (deliberately)

- New auth roles.
- Re-design of Global Assets beyond the tag-cleanup + viewer parity (no folder/two-pane rebuild — user picked "keep as-is, hide system tags").
- Tag history / audit trail (can come later).
- Touch-signature pad inside consent (not asked here).

---

## Deliverables checklist

```
[ ] Migration: assets.is_thumbnail, asset-tag color + created_by + visibility
[ ] RichTextEditor component (TipTap)
[ ] ConsentGenerateDialog: swap textarea -> RichTextEditor, retain raw-HTML toggle
[ ] thumbnail-resolver.ts + EntityAvatar
[ ] BulkTagSheet (slide-over) reused by GlobalAssets + Case Request
[ ] Stage tag preset seeded
[ ] GlobalAssets: PDF/video/audio cards, selection, preview modal, tag list in preview
[ ] System-tag hiding for non-admins; role-scoped tag visibility
[ ] Tag color chips everywhere
[ ] Shared Plan/Phase/Journey views read section.title
[ ] CRMHub, SubmittedCases, ProductionDashboard, TeamManagement use EntityAvatar
[ ] Lint + wiring-report doc update
```
