

## Service-driven Case Request — final cleanup + faithful phase carry-over

### Direct answers to your questions

**Q1. Work Order vs Request Type — what's the difference?**
Today both live in `presets` as `category='work_order'` (33 legacy rows) and `category='request_type'` (30 new rules-driven rows). They describe the same thing — a billable service with fields and fees. Only `request_type` actually drives the new flow; `work_order` is a dead admin tab.
**Recommendation:** collapse to one concept called **"Services"**. Promote/archive the 33 legacy rows. Remove the Work Orders tab. One place to manage services, fees, fields, rules, plan-preset link.

**Q2. Order Summary duplicated below request type?**
Yes — per-item editor cards repeat qty/rate/line-total that the right-rail Order Summary already shows. Keep the **right-rail summary as the only billing matrix** (already has discount %, tax %, grand total). Slim each item card to spec-driven fields + arch + parameters + notes only. Mobile already opens summary as a bottom sheet.

**Q3. Plan presets per service**
Each service spec carries `plan_preset_id`. Migration adds 6 missing plan presets (Restorative, Surgical, Prosthetic, Diagnostic, Removable Appliance, Indirect Bonding) and wires every service to a sensible default.

**Q4. Phase carry-over on conversion (your new requirement)**
On case → project conversion, each generated **Phase description** must faithfully include what the user submitted for that item: notes, parameters per tab, tagged teeth (with their parameter labels), arch scope, attachments. The **Plan** is hydrated from the linked `plan_preset_id`, but **Plan notes** also receive the same item snapshot as a "Source request" block. Both stay editable by admins; original snapshot preserved in `case_request_items.parameters` for audit.

---

### What we'll build

#### A. Service picker → searchable dropdown
Replace the chip-card grid with a single combobox at the top of the items area:
```text
[ 🔍 search aligners, crown, ipr…              ▾ ]   [ Browse all ]
   Orthodontic
     • Aligners (full)            ₹120 / set
     • Aligners (refinement)      ₹80  / set
   Dental Lab
     • Crown — PFM                ₹40  / unit
     • Veneer — E-max             ₹60  / unit
```
Live-search by name, code, subcategory. Grouped, keyboard-navigable. Adding a service appends one item card; the same service tapped twice is a no-op (use Duplicate). Deletes `ServicePickerGrid.tsx`, adds `ServicePickerCombobox.tsx`.

#### B. Unit-from-chart, opt-in per spec (`units_follow_teeth`)
New flag in `applies_to`:

| `units_follow_teeth` | Behaviour |
|---|---|
| `true` (Crown, Veneer, Bridge, Inlay/Onlay, Implant, Post & Core) | qty = number of teeth tagged for *this item* on chart. Auto-updates on every tag/untag. Manual edit locks the autosync until cleared. |
| `false` (Aligners, Retainer, Splint, Diagnostics, Bleaching trays) | Chart selections do NOT change qty. Qty stays per `arch_count` / `fixed` / `manual`. |

Edited in `ItemSpecEditor` as a switch labelled "Units follow tooth selection".

#### C. Per-service chart isolation (data persistence + clean view)
The `toothParamMap` keeps tags from every item globally (so switching active service never wipes another's selection). The chart **renders only the active item's tags by default**, with a "Show all services" toggle revealing the rest as faded ◯ chips. Matches the clinical module's Palmer styling (deciduous toggle, anterior detection, range-select with shift-click).

```text
   ┌──── Active: Crown — PFM (4 teeth) ────────┐
   │  18 17 16 15 14 13 12 11 │ 21 22 23 24 25 │
   │              ⬤  ⬤        │     ⬤  ⬤       │  ← coloured for Crown
   │  48 47 46 45 44 43 42 41 │ 31 32 33 34 35 │
   │  (◯ = other services, faded)               │
   └────────────────────────────────────────────┘
   [ Show all services ☐ ]   [ Deciduous ☐ ]
```

#### D. Slim per-item editor card
Remove inline rate/qty/line-total strip. Header keeps a small read-only "Qty 4 · ₹160" badge. Body shows only:
- Arch selector (if `requires_arch`)
- Spec-driven parameter tabs (Clinical / Technical / etc.)
- Item notes
All editable billing lives in the right-rail Order Summary.

#### E. Work Orders consolidation
- Migration promotes 33 `work_order` rows to `request_type` with sensible specs.
- Name collisions → legacy archived as `category='_archived_work_order'` (never deleted).
- Remove "Work Orders" tab in `PresetForms.tsx`; rename "Request Types" → **"Services"**.
- Reseed defaults idempotent by `applies_to.code`.

#### F. Plan preset coverage
Migration ensures every shipped service spec has `plan_preset_id` pointing to an existing plan preset. Adds 6 missing presets where needed.

#### G. Phase + Plan carry-over (your conversion requirement)
Update `convertCaseToProject` so each `case_request_item` produces:

- **Phase**
  - `phase_name` = spec `phase_template`
  - `phase_description` = formatted snapshot:
    ```
    Source: Crown — PFM
    Arch: upper
    Teeth: 14, 15, 24, 25
    Parameters:
      Clinical → shade: A2, margin: chamfer
      Technical → material: PFM, occlusal_clearance: 1.5mm
    Notes: <user notes>
    Attachments: 3 file(s)
    ```
  - Linked back via `case_request_item_id` (already exists)
- **Treatment Plan**
  - Hydrated from `plan_preset_id` (sections, fields, defaults)
  - Tooth tags auto-copied into IPR / Restorative / Movement sections where the section accepts tooth context
  - Plan notes prepended with the same "Source request" snapshot for traceability
  - Editable by admin; original snapshot retained in `case_request_items` for audit
- **Invoice line** (single draft invoice, one line per item) — uses `units_follow_teeth` resolved qty + spec tax/unit
- **Production job** — uses item name (not just code) for badges

#### H. Mobile header — fix overlap
`Header.tsx`:
- Email hidden under `lg:` (was `md:`)
- RoleSwitcher collapsed into profile menu under `sm:`
- ThemeToggle moved into a "More" overflow popover under `sm:`
- Title truncates to `max-w-[40vw]` on mobile
- Quick-search popover width: `w-[calc(100vw-1rem)] sm:w-80` to never overflow

#### I. Cross-module integration
| Module | Touch-up |
|---|---|
| Workbench (`PatientDetail`) | Phase tile tooltip shows tagged teeth + parameter chips |
| Plan Editor | Plan-preset hydration auto-copies tooth tags into IPR/restorative sections |
| Billing list | Invoice line click → opens parent case_request_item → opens case |
| Production jobs | Badge shows item name, not just code |
| Quick Capture / Notifications / Kanban | Already read structured rows |

#### J. Redundancy removed
- `category='work_order'` presets (migrated/archived)
- "Work Orders" tab in PresetForms
- `ServicePickerGrid.tsx` (replaced by combobox)
- Inline qty/rate/line strip duplicated in CaseItemEditor
- Ambiguous all-services view of chart tags

---

### Implementation batches

**Batch 1 — Schema + spec flag + plan presets**
- Add `units_follow_teeth` to `applies_to` defaults across 30 specs (true: crown/bridge/veneer/inlay/onlay/implant/post-core; false: aligner/retainer/splint/diagnostic/bleaching).
- Add 6 missing plan presets and link to services.
- Promote/archive 33 legacy work_order rows.
- Update `getItemSpec` + `deriveQty` to honour `units_follow_teeth`.

**Batch 2 — Service combobox + slim item card**
- New `ServicePickerCombobox.tsx`.
- Strip inline billing from `CaseItemEditor`; add header qty/total badge.
- Delete `ServicePickerGrid.tsx`.

**Batch 3 — Per-service chart view + autosync qty**
- `ParameterChart` defaults to active-item-only with "Show all" toggle.
- When `units_follow_teeth=true`, auto-derive qty from tag count (with manual-override lock).

**Batch 4 — PresetForms + ItemSpecEditor**
- Add "Units follow tooth selection" switch.
- Remove Work Orders tab, rename to **Services**.

**Batch 5 — Conversion carry-over (Phase + Plan snapshot)**
- Rewrite Phase description builder in `case-conversion.ts`.
- Plan-notes "Source request" prepend.
- Tooth-tag → IPR/restorative section auto-copy.
- Production job badge uses item name.

**Batch 6 — Mobile header + integration polish**
- Header responsive cleanup.
- Phase-tile tooltip with teeth + params.
- Billing line → case item deep-link.

### Anticipated risks
| Risk | Mitigation |
|---|---|
| Existing case requests reference legacy `work_order` rows | Migration archives, never deletes; legacy reader fallback in `case-conversion.ts` |
| Crown auto-qty overrides admin's manual edit | Manual edit locks auto-sync until user clicks "Sync to chart" |
| Plan-preset hydration overwrites carry-over notes | Snapshot is prepended, plan-preset content appended below; admin can edit either freely |
| Tooth-tag copy into wrong plan section | Only sections explicitly typed `ipr` / `restorative` / `movement` receive the copy |

### Verification
- New Case Request → search "crown" → add Crown — PFM → tag 4 teeth → qty auto-updates to 4 in header badge and right-rail.
- Add Aligners full → set both arches → qty stays at 2 even after tagging chart teeth.
- Switch active chip Crown → Aligners → chart shows only Aligners' tags; toggle reveals Crown's faded.
- Settings → Services → toggle "Units follow tooth selection" off on Crown → reload Case Request → chart no longer changes qty.
- Mobile (390px): header has no overflow; summary collapses to bottom-sheet; picker opens full-width.
- Convert case with 3 items → 3 phases created. Each Phase description contains the source service name, arch, teeth, parameters, notes, attachment count. Each Plan is hydrated from its linked plan preset and has a "Source request" block at the top of its notes. Tooth tags appear in the relevant IPR/Restorative section. One invoice with 3 lines.
- Edit a service spec in Settings → next case submission picks it up without code change.

