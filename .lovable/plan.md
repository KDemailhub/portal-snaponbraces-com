## 1. Case-Request Services — replace catalog from `Services.xlsx`

**Scope**: only the **"Services" (request_type) tab** in Preset Forms. Clinic Procedures (CDT) catalog, ICD-10, taxes, discounts, and clinical fees stay untouched.

**Source list** (parsed from `Services-3.xlsx`, USD, cleaned):

| # | Service | USD |
|---|---|---|
| 1 | Single arch Aligner Plan | 100 |
| 2 | Both Arches Aligner Plan | 150 |
| 3 | Refinement | 25 |
| 4 | Reboot | 50 |
| 5 | Orthodontic Cephalometric and Photographic Analysis | 15 |
| 6 | Orthodontic Model Analysis | 15 |
| 7 | Orthodontic Diagnosis Package (Ceph + Photo + Model, free provisional plan) | 30 |
| 8 | Orthodontic Diagnosis Package / 3D simulation (incl. case discussion) | 45 |
| 9 | Orthodontic Appliance Design A (IDB trays, VTO positioners, dual arch) | 90 |
| 10 | Orthodontic Appliance Design B (Twin Block / similar) | 75 |
| 11 | Orthodontic Appliance Design C (palatal arches / expanders / nance / lingual arch / single-arch splints, per arch) | 30 |
| 12 | Make Aligner 0.6 + 0.75 mm / model / 2 trays | 17 |
| 13 | Make Aligner 0.5 + 0.6 + 0.75 mm / model / 3 trays | 20 |
| 14 | Make 0.75 mm tray / model PET | 14 |
| 15 | Make Aligner copolymer / layered — 1 aligner / model | 17.5 |
| 16 | Self Ligating Brackets (6–6) | 30 |
| 17 | Zr design | 25.5 |
| 18 | Zr design Premium Plus | 37 |
| 19 | DMLS | 17 |
| 20 | PFT Titanium bridge design | 29 |
| 21 | Veneers | 28 |
| 22 | Case Discussion | 15 |

**Cleanup applied**: deduped 3× "DMLS" → 1, dropped empty/`NaN` row, dropped the typo row `edukD` (0), used Services‑3 prices (latest upload — "Case Discussion" 15, "Diagnosis Package / 3D simulation" 45). If you want any of those preserved exactly as in the sheet, flag it after the plan.

**Behaviour**:
- A new seed action **"Sync Case-Request Services from catalogue"** on the Services tab will: delete all existing `category = 'request_type'` presets for the current user, then insert the 22 rows above with `fee_usd` in USD. Linked Work Order / Plan Preset on each row is preserved by name where it still exists (Aligner Plans → Standard Aligner WO + Orthodontic Plan, Veneers → Veneer WO, etc.); rest left unlinked and can be wired in the UI.
- Auto-seed (the existing `seedAllPresets` flow on first run) is updated to use this same list instead of the current 6 hard-coded request types.
- No change to `category = 'fee' | 'item' | 'tax' | 'discount' | 'procedure'` rows.

## 2. Procedures vs Fees — repetition audit

One-shot audit pass over current `presets` rows for the user, surfacing pairs that look like duplicates across categories (e.g. **"Splint / Night Guard"** lives as both a `request_type` and a fee/item, **"Implant Guide"** as both WO and item, **"Veneer / Veneers"**, **"Nightguard / TMJ Splint"**). Output a small **"Catalogue conflicts"** card at the top of Preset Forms listing each conflict with a one-click "keep this / archive that" action. No automatic deletion — you decide. Clinic Procedures (CDT) catalog is excluded from the audit per your instruction.

## 3. IPR diagram — always render both arches + clear missing-tooth markers

Currently `ArchTable` / `ArchMobile` `return null` when an arch has zero IPR steps, so the upper arch disappears entirely (your screenshot). Fix:

- **Always render both arches** (Upper Arch (Maxilla) + Lower Arch (Mandible)) whenever the IPR section exists, even if one arch has no IPR values. Empty arch shows the tooth header row + a single muted line **"No IPR planned for this arch"**.
- **Missing / extracted teeth** (from `extractions.maxilla` / `extractions.mandible`, auto-detected from the combined CSV — e.g. 14, 24, 34, 44 in your case):
  - Header cell renders the tooth number inside a **filled black box with white "✕"** instead of the current line-through text. Tooltip: `Tooth 14 — missing/extracted`.
  - Contact cells touching a missing tooth render the same small black `✕` chip (already partially done as faded "×", upgraded to a clear black box for parity with the header).
- Legend gets a fourth chip: **▮ ✕ missing / extracted**.
- Mobile card view gets the same treatment (header strip + per-row gap marker).

Files touched: `src/components/clinical/IPRQuadrantDiagram.tsx` only (presentation). No CSV-parser or data-model change — `extractions` already flows through.

## Technical notes

- New preset seed lives next to the existing `seedAllPresets` in `src/pages/PresetForms.tsx`; pulled into a small helper `seedRequestTypeServices(uid, woMap, ppMap)` so it can run on first-time seed *and* via the "Sync from catalogue" button.
- Conflict audit is a pure client-side computation over the already-loaded `presets` list — no schema change, no migration.
- IPR diagram change is render-only; the empty-arch branch wraps the existing table with an empty `<tbody>` fallback so column widths stay aligned.

## Out of scope (confirm if needed)

- Currency: kept as `fee_usd` (matches the column the rest of the app reads). If you want a separate INR column, flag it.
- Clinic Procedures (CDT) catalog, ICD-10 list, taxes, discounts — untouched.
- Existing user-edited request types whose names don't match the 22 above will be **deleted** on sync, as you asked. Approve to proceed, or say "merge instead" and I'll keep extras.
