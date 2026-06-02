## Goal

Seed a complete, production-ready catalog of dental ICD-10 findings and CDT procedure presets (with fees + legend colours), and audit/repair wiring across the clinical, billing, and chart modules so the new data flows end-to-end with no gaps.

## Scope

### 1. Seed dental ICD-10 findings (~70 codes)

Insert into `presets` as `type='icd10'`, `category='icd10'`, `applicable_modules=['clinical']`, with `mappings.color` set per family and `mappings.is_common=true` for the top 20.

Families & legend colour theme:

```
Caries (K02.*)             → hsl(15, 80%, 55%)   vermilion
Pulp/periapical (K04.*)    → hsl(345, 75%, 58%)  rose
Gingivitis (K05.0-1)       → hsl(50, 85%, 50%)   amber
Periodontitis (K05.2-6)    → hsl(280, 60%, 60%)  purple
Tooth loss / edentulism    → hsl(210, 10%, 40%)  slate
Anomalies (K00.*)          → hsl(190, 70%, 45%)  teal
Eruption/impaction (K01.*) → hsl(260, 55%, 60%)  indigo
Malocclusion (M26.*)       → hsl(330, 55%, 55%)  magenta
TMJ disorders (M26.6*)     → hsl(170, 60%, 40%)  emerald
Trauma/fracture (S02.5*)   → hsl(0, 0%, 10%)     near-black
Wear/erosion (K03.*)       → hsl(30, 50%, 45%)   bronze
Soft-tissue (K12-K13)      → hsl(120, 45%, 45%)  forest
```

Includes: K02.51/52/53/61/62, K04.0/1/2/4/5/6/7, K05.00/10/20-22/30-32, K08.1/4/89, K00.0/1/2/6, K01.0/1, M26.211/212/220/221/4, M26.601-609, K03.0/1/2/6/81, K12.0/30, S02.5XXA, etc.

### 2. Seed dental CDT procedures (~80 codes with fees)

Insert as `type='procedure'`, `category='procedure'`, `applicable_modules=['clinical','financial']`, with `unit_price` (default INR fees, editable later), `mappings.color` per family, and `mappings.icd10` linking common findings:

```
Diagnostic D0xxx           → hsl(210, 80%, 55%)  blue
Preventive D1xxx           → hsl(150, 55%, 45%)  green
Restorative D2xxx          → hsl(30, 85%, 55%)   orange
Endodontics D3xxx          → hsl(345, 75%, 58%)  rose
Periodontics D4xxx         → hsl(280, 60%, 60%)  purple
Prosth-removable D5xxx     → hsl(260, 55%, 60%)  indigo
Implants D6xxx             → hsl(190, 70%, 45%)  teal
Prosth-fixed D6xxx (crown) → hsl(170, 60%, 40%)  emerald
Oral surgery D7xxx         → hsl(0, 0%, 10%)     black (extractions)
Orthodontics D8xxx         → hsl(330, 55%, 55%)  magenta
Adjunctive D9xxx           → hsl(120, 45%, 45%)  forest
```

Includes consults, exams, X-rays/CBCT, scaling, fluoride, sealants, amalgam/composite restorations (1-4 surfaces), inlays/onlays, RCT (anterior/premolar/molar/re-RCT), apicoectomy, SRP, flap surgery, gingivectomy, dentures (complete/partial), implants & abutments, crowns (PFM/zirconia/emax), bridges, extractions (simple/surgical/wisdom), aligners/braces, IPR, retainers, nightguards.

### 3. Wiring audit & fixes

| Surface | Check / fix |
|---|---|
| `useClinicalColorMap` query filter | Confirm it returns rows for the new `type='icd10'` and `type='procedure'` (it already covers both). Add `category='icd10'` to the OR so legacy filters match. |
| `ICD10Picker` | Already reads from `presets` kind='icd10' — verify the common-set fallback shows the seeded 20. |
| `ClinicalToothChart` legend | Render legend chips for all seeded colour families (group by family label, not per code) so the chart legend stays readable. |
| `PresetForms` editor | Confirm colour picker shows seeded `mappings.color`. No code change expected. |
| `PatientNotesLedger` chips | Verify code badge tints use the same map. |
| `TreatmentPlanOptionsPanel` | Procedure dropdown should source from new `type='procedure'` rows and auto-fill `unit_price` as the line fee. |
| `Billing` autofill | Confirm `getDefaultFee()` / `presetToInvoiceLine()` resolves seeded fees. |
| `clinical_codes` table | Legacy table — if any panel still reads from it instead of `presets`, switch it to the unified source (no data migration needed; the seed lives in `presets`). |

### 4. Production-readiness sweep (read-only audit, report only)

- Run `supabase--linter` and the project lint scripts (`lint-notification-coverage`, `lint-project-surfaces`, `lint-uncapped-queries`).
- Spot-check RLS on `presets` (insert/select for clinical users).
- Verify realtime channels still subscribe after seed (no schema change, so safe).
- Report any findings inline; fix only direct wiring breaks introduced by the new presets. Larger refactors will be listed as follow-ups, not silently changed.

## Technical Notes

- Seed runs as a single `INSERT … ON CONFLICT (code) WHERE type IN ('icd10','procedure') DO NOTHING` via the insert tool. If no unique index on `code` exists for those types, the seed pre-checks with `NOT EXISTS` per row to stay idempotent.
- All inserts set `company_id = NULL` (global presets) and `active = true`.
- Fees use INR (matching project locale); admin can override per-company later in Preset Forms.
- No schema migration is required — `mappings jsonb` already stores `color`, `icd10`, `is_common`.
- No client code rewrites needed beyond the small adjustments listed in §3.

## Deliverables

1. One insert call seeding ~70 ICD-10 + ~80 procedure presets.
2. Minor edits to `useClinicalColorMap`, `ClinicalToothChart` legend, and any panel still reading `clinical_codes`.
3. Short production-readiness report appended to chat (no doc file changes unless asked).
