
## Goal

Make consent management behave exactly like every other catalogue item (edit / save / save-as / delete from `/admin/catalog`), give the builder a real preview with both structured elements and free-text `{{placeholders}}`, and have the clinical-side "Generate" surface both Save-with-timestamp and Print-auto-saves-with-timestamp behave consistently.

## 1. Consent builder (`/admin/catalog` → Consents tab)

Fix the current `ConsentForms` editor and reuse it inside the Catalogue Sheet so editing a consent row from `/admin/catalog?tab=consent` opens the same slide-over the other presets use.

- **`src/pages/ConsentForms.tsx`**
  - When `editId` is set, hydrate `bodyHtml` AND `fields` from the row up-front (already does) but also reset preview state so opening Edit shows the current saved structure immediately.
  - Replace the bare `<Textarea>` body editor with a 2-pane layout:
    - Left: textarea + `PlaceholderPicker` (existing) — inserts `{{token}}` at cursor (already works) plus a new "Insert element marker" button that drops `{{element:<element_id>}}` so structured-form answers can be inline-rendered inside the printed body.
    - Right: live Preview pane (sanitised HTML) that updates as the user types, using sample placeholder values from `consent-placeholders.ts` SAMPLE map.
  - Add **"Save as new"** + **"Cancel edit"** buttons alongside Save when `editId` is set, matching the pattern just shipped for plan / request presets.
  - Add a "focused" prop (mirrors `PresetForms.embed/initialEditId`) so this editor renders cleanly inside the Catalogue Sheet (no PageHeader, no list, no clinic sign+print card).

- **`src/components/preset/FormBuilder.tsx`**
  - No behavioural change required; controlled-mode fix already shipped. Verify the `consent` palette already includes `signature` + Form + Media + Tables (it does — `paletteFor('consent')`).

## 2. Make Consent a Catalogue tab (not a sidebar entry)

Catalogue already has Consents bulk import/export. Wire the per-row Edit action to open the new focused `ConsentForms` editor inside a Sheet, exactly like `CatalogueTabList` already does for `presets`.

- **`src/pages/admin/CatalogueTabList.tsx`**
  - When `kind === 'consent'`, the Edit button opens a `<Sheet>` containing `<ConsentForms focused initialEditId={row.id} onSaved={refresh} />` instead of routing to `/consent-forms`.
  - Delete remains soft (`is_active = false` — already wired).
  - "Add new" button opens the same Sheet in create mode.

- **Sidebar**
  - `src/components/AppSidebar.tsx` / `nav-catalogue.ts`: keep the `/consent-forms` route reachable (back-compat, search jumps) but **demote it from the primary Clinical sidebar group** — surface it only via Catalogue + global search + the per-patient Generate dialog. Existing nav-catalogue entry `m.consents` stays so cmd-K still finds it.

## 3. Clinical-side Generate / Print / Save with timestamp

`ConsentGenerateDialog.tsx` already saves a `consent_drafts` row + `patient_notes` ledger entry on Print. Tighten it so:

- Add an explicit **"Save draft"** button next to Print that persists the same `consent_drafts` row with `printed_at = null, draft_saved_at = now()` (column already exists as `printed_at`; reuse `created_at` for save timestamp). UI shows "Saved 24/06/2026 13:06" below the title.
- Print already auto-saves; surface the printed timestamp as a toast and in the post-print ledger entry body.
- Allow re-opening a saved draft from the patient Consents tab so the user can edit before final print.

No DB migration needed — `consent_drafts` already has `printed_at`, `placeholders_resolved`, `html`, `ledger_note_id`.

## 4. Cross-wiring sanity sweep (no code change unless a gap is found)

- `catalog-xlsx.ts` Consents sheet already round-trips `fields_json` + `body_html` — verify.
- `usePresetsLive('consent_templates')` already powers realtime — verify both `ConsentForms` and the new Catalogue Sheet subscribe so edits in one surface refresh the other.
- Public share / journey view + plan editor are untouched — they don't read consent fields.
- Notifications, calendar, aligner tracking, change-request loop, RBAC, email infra (`info.inkd.snaponbraces.com`) — **untouched**.

## Acceptance

- Open `/admin/catalog?tab=consent` → click Edit on a row → slide-over opens with body HTML + structured elements pre-filled, live preview on the right, placeholder picker works, `{{patient_name}}` rendered with sample value in preview.
- "Save as new" creates a copy; "Cancel edit" reverts; Delete deactivates.
- From a patient page, Generate consent → preview/edit slide-over → "Save draft" persists with timestamp; "Print" auto-saves + opens print dialog; toast confirms.
- Sidebar no longer lists Consent Forms in Clinical group; cmd-K still finds it; Catalogue is the canonical edit surface.

## Out of scope

Anything outside the consent surface: aligner tracking, appointment calendar, notifications routing, billing, RBAC, email domain — all already wired and left alone.
