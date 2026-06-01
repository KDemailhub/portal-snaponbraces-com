## Goal
Three independent changes:
1. Seed the USD Services sheet (deduped) as case-request services, replacing the two old overlapping lab procedure rows.
2. Add a per-tooth marker layer (extraction = black, button = blue, complex movement = magenta, attachment = grey, 70% alpha) on the orthodontic Plan IPR strip — set manually in the Plan editor, rendered on share/portal views.
3. Audit the procedure/fee catalog so seeded items don't repeat or conflict.

Clinic-side procedures (clinical SOAP / treatment plan procedure picker) stay exactly as they are — only the lab `Service`/`request_type`/`procedure` rows are touched.

---

## 1. Seed Case-Request Services (deduped, USD)

**Source**: `Services (1).xlsx`, 25 rows. After dedup and removing `$0` / `edukD` / blank rows:

| Name | USD |
|---|---|
| Single arch Aligner Plan | 100 |
| Both Arches Aligner Plan | 150 |
| Refinement | 25 |
| Reboot | 50 |
| Orthodontic Cephalometric and Photographic Analysis | 15 |
| Orthodontic Model Analysis | 15 |
| Orthodontic Diagnosis Package (Ceph + Photo + Model) | 30 |
| Orthodontic Diagnosis Package + 3D simulation | 45 |
| Orthodontic Appliance Design A (IDB / VTO / Positioners) | 90 |
| Orthodontic Appliance Design B (Twin Block) | 75 |
| Orthodontic Appliance Design C (Bonded palatal / expander / lingual arch — per arch) | 30 |
| Make Aligner 0.6 + 0.75 mm (2 trays) | 17 |
| Make 0.75 mm tray / model PET | 14 |
| Make Aligner 0.5 + 0.6 + 0.75 mm (3 trays) | 20 |
| Make Aligner copolymer / layered (1 aligner) | 17.5 |
| Self Ligating Brackets (6-6) | 30 |
| Zr design | 25.5 |
| Zr design Premium Plus | 37 |
| DMLS | 17 |
| PFT Titanium bridge design | 29 |
| Veneers | 28 |
| Case Discussion (free) | 0 — kept because it's a real billable line at $0 |

`edukD` ($0) is treated as a typo and skipped per your choice.

**Where they're written**: `presets` table.
- Current state already has these under `category = 'Service'` (23 rows).
- The Case Submission UI only reads `category = 'request_type'` (2 rows today).
- Action: re-categorise the 23 `Service` rows to `category = 'request_type'`, fix the 3 DMLS duplicates, drop `edukD`, and add any missing rows so the full deduped list above exists exactly once.
- Currency stays USD (default already).

**Replace overlapping lab procedures**: the two seeded rows `Clear Aligners - Full Treatment` ($3500) and `Aligner Refinement` ($450) overlap with the new services. They will be soft-deleted (`is_deleted = true`) so demo data/plan-line jsonb still resolves but they no longer show in new pickers.

The clinic clinical-procedure picker (used in SOAP/Treatment Plan) reads procedures from a separate code path and is **not** affected.

---

## 2. Tooth Markers on Plan IPR Strip

**Target component**: `src/components/clinical/LinearIPRDiagram.tsx` — already renders the exact strip in the screenshot.

**Marker model** (new prop):
```ts
type ToothMarker = 'extraction' | 'button' | 'complex' | 'attachment';
markers?: Record<string /*tooth FDI*/, ToothMarker[]>;
```
Legend colours (70% alpha background, white text):
- extraction / missing → black (`hsl(0 0% 0% / 0.7)`)
- button → blue (`hsl(217 91% 50% / 0.7)`)
- complex movement → magenta (`hsl(320 80% 50% / 0.7)`)
- attachment → grey (`hsl(0 0% 50% / 0.7)`)

When a tooth has 2+ markers, the column header pill splits into vertical color bands.

The existing extraction handling (greyed cell + ×) stays for IPR pair suppression, but the tooth-number header itself now picks up the marker pill.

**Editor UI** — `src/pages/PlanEditor.tsx` (IPR section):
- Add a small "Tooth Markers" toolbar above each LinearIPRDiagram instance: click a tooth, choose marker chip (Extraction / Button / Complex / Attachment / Clear). Multi-select supported.
- Markers persist on the IPR section row as `data_json.markers` (no schema change — `plan_sections.data_json` is jsonb).
- Extraction markers stay synced with the auto-detected `extractions` from the CSV (auto-fill on parse, user can add more).

**Share / public view** — `src/pages/ReportView.tsx`, `src/pages/JourneyView.tsx`, `src/pages/PatientPortalPublic.tsx`:
- Pass `section.data_json.markers` through to `LinearIPRDiagram`.
- Read-only; no editing on public surfaces.

**Legend**: render the marker legend inline under the strip when any marker is present (matches existing IPR legend style).

---

## 3. Procedure / Fee Catalog Audit

Pass over `presets` to remove conflicts introduced by past seed migrations:
- Drop duplicate `work_order` rows (Crown/Bridge, Denture, Implant Guide, Model Trimming, Nightguard/TMJ, Retainer, Splint, Standard Aligner all appear twice).
- Collapse 3× `DMLS` Service rows into 1.
- Remove `edukD` ($0 placeholder).
- Soft-delete the two old `Clear Aligners - Full Treatment` / `Aligner Refinement` procedures (covered by item 1 above).
- No changes to `category = 'procedure'` rows used by the clinic clinical module.

A short post-migration `SELECT name, category, count(*)` check is included in the migration summary so you can verify no duplicate `(name, category)` pair remains.

---

## Technical Details

**Migration** (single file):
- `UPDATE presets SET category='request_type' WHERE category='Service' AND is_deleted=false;`
- `DELETE FROM presets WHERE name='edukD';`
- Dedup via `DELETE … WHERE id NOT IN (SELECT MIN(id) GROUP BY lower(name), category);` for `Service` (now `request_type`) and `work_order`.
- `INSERT … ON CONFLICT DO NOTHING` for any missing rows from the canonical list.
- `UPDATE presets SET is_deleted=true WHERE name IN ('Clear Aligners - Full Treatment','Aligner Refinement') AND category='procedure';`
- No schema changes; no GRANT needed.

**Code changes**:
- `src/components/clinical/LinearIPRDiagram.tsx`: accept `markers` prop, render colored 70%-alpha pill behind the tooth number `<th>`, extend legend.
- `src/pages/PlanEditor.tsx`: marker toolbar + persistence into `data_json.markers`.
- `src/pages/ReportView.tsx`, `JourneyView.tsx`, `PatientPortalPublic.tsx`: forward `markers` to `LinearIPRDiagram`.
- No new dependencies, no new tables, no edge-function changes.

**Out of scope** (untouched): clinical SOAP procedures, treatment-plan procedure templates, billing tax/discount rows, item/work_order/fee category rows beyond dedup.

