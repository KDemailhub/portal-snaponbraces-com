## Goal

Today every "section" in a plan preset (Feasibility, IPR, Cephalometry, Model Analysis…) is a single hard-coded element. The section's name is technically the field `label`, but the UI doesn't make that obvious and you can't put multiple input elements *inside* a section. You also want the same builder to drive consent templates.

The fix is to introduce one shared **Form Builder** with two levels — **Sections** (renamable containers) and **Elements** (the inputs/media/clinical widgets inside) — and make Plan Presets and Consent Templates two flavours of the same builder, fully backward compatible.

## What you get

1. **Every section title is freely renamable.** "Feasibility", "IPR", "Ceph", "Model Analysis" become *suggested* templates you can rename to anything ("Pre-treatment Feasibility — Dr. Iyer", "Combined IPR & Movement", etc.).
2. **One preset type can hold many sections, each with multiple elements.**
3. **Element palette** (used inside any section):
    - Form primitives: single-line text, multi-line text, WYSIWYG (rich text), number, date, dropdown, radio (single-choice), checkbox (single or multi with min/max), yes/no toggle.
    - Media: image, gallery, video, audio, PDF embed, HTML embed, file attachment.
    - Tables: free-form table, key-value table.
    - Clinical specials (kept exactly as today, just relocatable inside sections): Dental/Palmer chart, **IPR chart only**, **Movement chart parser only**, **Combined IPR+Movement parser**, Feasibility widget, Cephalometric, Model Analysis, Notes.
4. **Conditional logic (light)**: an element can be shown only when another element equals a value (e.g. show "IPR amount per arch" only when "IPR required = Yes").
5. **Reusable across modules**: Plan Preset, Consent Template, Case Request Form, Clinical Note Template all use the same builder. Pick "Builder kind = consent" and you also get the consent placeholders (`{{patient_name}}`, etc.) and a signature element.

## Where it lives in the app

- Builder UI: refactored `PresetForms.tsx` → new `<FormBuilder/>` component reused by Plan Presets, Consent Templates, Request Types, and (optional) Clinical Note templates.
- Runtime renderers: `PlanEditor.tsx` and `ConsentForms.tsx` get a single `<SectionRenderer/>` that walks the new shape.

## Data model (backward compatible, no destructive migration)

Today `presets.fields` is a flat array of `{id,label,type,options,…}`. We keep it, but evolve the shape:

```text
presets.fields = [
  {
    id, kind:'section',
    title: "Feasibility",      // freely renamed
    description?: "...",
    collapsed?: false,
    elements: [
      { id, kind:'element', type:'wysiwyg',   label:'Notes',          required:false, ... },
      { id, kind:'element', type:'ipr_combined', label:'IPR + Movement', required:true, ... },
      { id, kind:'element', type:'radio', label:'IPR Needed', options:['Yes','No'],
        visible_when?: { element_id:'<id>', equals:'Yes' } },
    ],
  },
  ...
]
```

Plus on the preset row:
- `applies_to.builder_kind` = `'plan' | 'consent' | 'request' | 'note'` — drives which element types are offered and how the output is rendered/stored.
- `applies_to.signature_required` (consent only).

**Compatibility shim**: a `normalizeFields()` helper auto-wraps any *legacy* flat `[{type:'feasibility',…}, {type:'ipr_data',…}]` array into a single implicit section per element on read, so every existing plan preset, request type, and consent template keeps working without a data migration. Saving from the new UI writes the new shape; reading tolerates both forever.

`plan_sections` and consent storage keep their current columns — `section_type` stays the element type, `data_json` keeps the same payload. We just add `element_id` (nullable) to map back to the builder element when present, so multi-element sections can hydrate cleanly.

### Migration (small, additive only)

- Add `element_id uuid null` to `plan_sections`. No backfill required.
- Add `kind text` to `consent_drafts.data_json` keys via app-level handling (no schema change needed; payload is jsonb).
- No new tables. `preset_sections` (the per-tenant scope catalog) is left alone — it complements, not replaces, this work.

## Wiring & compatibility (the "no gaps" part)

| Area | What changes | Risk |
|---|---|---|
| `PlanEditor.tsx` hydration from preset | Reads sections → elements; if legacy flat preset, normalizer wraps each item into its own section | None — same payloads under the hood |
| Case → Plan conversion (`case-conversion.ts`) | Uses `plan_preset_id` lookup; passes through normalized sections | None |
| Billing links (`linked_service_preset_id`, fees) | Element-level field, preserved on every element | None |
| `consent-placeholders.ts` + `ConsentForms.tsx` | Renderer now walks sections; signature element saved into existing `signed_consents` schema | Low — wrap existing template into one section on first edit |
| Clinical specials (IPR, Movement, Combined parser, Feasibility, Ceph, Model) | Identical components, just mounted by the new `<SectionRenderer/>` | None |
| `usePresetsLive` / cache | Unchanged — still keyed on `presets` table | None |
| RLS / Permissions | No new tables; existing `presets` and `consent_templates` policies cover it. Builder is gated by the existing `presets:write` permission, consent flavour additionally by `consents:write` | None |
| Realtime | Same `presets` channel, no extra subs | None |
| Bulk import (`AdminCatalogIO`) | XLSX columns unchanged; a new optional `fields_json` column accepts the new shape | None |
| Search / printing (`case-pdf.ts`, `ReportView.tsx`) | Walks sections then elements; legacy path unchanged | Low |
| Versioning (`preset_versions`) | Snapshots full `presets` row → automatically captures the new fields shape | None |

## UI / UX

`PresetForms.tsx` "Plan Preset" tab and the existing Consent Template editor are replaced by a single `<FormBuilder kind="plan|consent|request|note"/>`:

```text
┌─ Preset: "Ortho — Adult Full Workup" (kind=plan) ──────────────────┐
│ [+ Add section ▼]  Templates: Feasibility · IPR · Ceph · Model …   │
│                                                                    │
│ ▾ Section 1 ✎ "Pre-Treatment Feasibility"            [⇅] [⋯]       │
│    • [Combined IPR+Movement parser] "IPR + Movement"    [edit][×]  │
│    • [WYSIWYG]                       "Doctor notes"     [edit][×]  │
│    [+ Add element ▼ Form / Media / Clinical]                       │
│                                                                    │
│ ▾ Section 2 ✎ "Cephalometric Analysis"               [⇅] [⋯]       │
│    • [Cephalometric]  "Tracing"                          [edit][×] │
│    • [Image gallery]  "Lateral / PA / Pano"              [edit][×] │
│    [+ Add element ▼]                                                │
│                                                                    │
│ [Live Preview]   [Save]                                            │
└────────────────────────────────────────────────────────────────────┘
```

- Section title is an inline editable text — renaming "Feasibility" → anything is one click.
- "Quick add section" chips (Feasibility / IPR / Ceph / Model / Photos / Notes…) just seed a section *with a default title you can immediately rename* and the matching default element inside. They are templates, not fixed names.
- Element add menu is grouped: **Form**, **Media**, **Tables**, **Clinical** (Clinical visible for `plan` & `note` kinds; **Signature** visible for `consent`).

## Roles / permissions

- Builder is admin/coordinator-gated via the existing `presets` permission (no new permission keys).
- Consent flavour additionally requires `consents` permission to publish.
- No change to runtime read access — plan and consent renderers already use `can_access_patient`.

## Implementation phases

1. **Foundation (no UI change yet)**: ship `normalizeFields()` + `<SectionRenderer/>` + types. Switch `PlanEditor` and `ConsentForms` to render via the new renderer (legacy data flows unchanged). Ship `plan_sections.element_id` migration.
2. **Builder UI**: new `<FormBuilder/>` component; replace the Plan Preset tab and the Consent Template editor with it. Keep "kind" toggle.
3. **Conditional logic & validation**: `visible_when`, `required`, min/max for checkboxes/numbers.
4. **Polish**: drag-reorder of sections & elements, duplicate, copy section across presets, print/PDF parity for ReportView/case-pdf.

Each phase is independently shippable and reversible because the data shape is additive and the renderer is backward compatible.

## Out of scope (call out for sign-off)

- Multi-step / page-by-page forms (current scope is single scrollable form with sections).
- Cross-preset formulas / calculated fields beyond simple `visible_when`.
- A separate visual theme per preset (uses current app theming).

If you approve, I'll start with Phase 1 (compat layer + renderer + migration) so nothing breaks, then ship the builder UI in Phase 2.
