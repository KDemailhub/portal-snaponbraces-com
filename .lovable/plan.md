# Ceph-VTO — Full Suite Integration

Turns 1–3 shipped a working but deliberately minimal core: 28 landmarks, calibration, a 51-parameter table with norm bands, autosave and resume. The uploaded reference (`inkd-ceph-master-suite-v32-2.html`, 11,255 lines) is a far larger clinical instrument. This plan brings the whole thing in, rebuilt in this app's design system, on the tables and access rules that already exist.

Decisions locked from your answers: photograph morphing is **in**, fidelity is **feature-complete with app-native UI plus a real full-screen mode**, and state lives **in the database only** — no `.inkd.json` files, no scenario export/import.

## What the reference has that we don't yet

- **Landmarks/tracing** — full point set with prev/next/delete stepping, per-structure tracing layers with show-all/hide-all, pixel-nudge with a ×10 coarse mode, undo/redo, pan mode, keyboard shortcuts with a shortcuts sheet, and a "restore unsaved work" prompt.
- **Parameters** — all eight norm sections (we ported four), an editable clinic-norms table, and a parameter reference with sources.
- **VTO** — soft-tissue silhouette tracing and node editing, drawable hard-tissue regions, per-landmark soft-tissue response ratios (editable, resettable), mandibular autorotation computed from maxillary impaction, growth-increment fields by age/stage/sex, and a target-driven solver ("solve for these objectives").
- **Scenarios** — save/update named scenarios, A/B compare with swap, hold-to-peek and wipe against the original, and a presentation mode.
- **Photograph** — anchor-fit a facial photo to the tracing, solve the fit, anatomical mask, and morph the photo with the VTO.
- **Report** — computed summary, master HTML report, print/PDF.

## How this integrates with projects and sharing

Nothing new in the access model. `patient_id` stays the only thing RLS reads, through `can_access_patient`.

**Past instances.** Every analysis is already a row, so "open a past instance" is a list, not a file. Two entry points: the existing `/ceph` index (search + status), and a new **Ceph** panel on the project itself listing that project's analyses with created/updated stamps and published state. Scenarios become rows in `ceph_vto_scenarios`, so A/B compare picks two rows and presentation mode plays a row — resumable on any device.

**Shareable reports** work exactly like every other shared link in this app, with no fourth token type:

1. Publish renders the master report to a self-contained HTML document.
2. It is stored through the existing asset path (`case-files`, existing size/MIME limits) and linked to the project via `asset_links`, so it also appears in the project's files.
3. A plan section of type `'n'` (the cephalometric section the plan editor and `ReportView` already render through `HtmlDocFrame`) is written on the analysis's treatment plan and points at that asset.
4. Sharing then uses the plan's existing share token — same PIN, same expiry, same revoke, same `share_link_views` logging, same never-cached share routes.
5. An analysis with no plan prompts to attach or create one before publishing. That friction is intentional and already approved.

Publication rules stated in the earlier plan still hold: publish snapshots without freezing the draft, a published report never mutates, re-publish writes a new asset and repoints the same section keeping the same token, and the UI shows "Published … · edited since" with a single Re-publish action.

## Turns

Parity (`access_parity_take`) is expected byte-identical in every turn below — no RLS helper, grant or policy changes.

**Turn 4 — Tracing workspace to reference standard.** Full landmark set and stepping controls, tracing layers with visibility toggles, undo/redo, nudge with coarse mode, pan mode, keyboard shortcuts + shortcuts sheet, and a distraction-free **full-screen mode** for the workspace (enter/exit, layout reflows, Esc exits) that the whole module reuses.

**Turn 5 — Parameters complete.** Remaining four norm sections, all reference formulas, per-clinic editable norms persisted in the analysis (falling back to published means), parameter reference sheet, and the computed summary with copy.

**Turn 6 — VTO core.** Soft-tissue silhouette trace/edit, hard-tissue regions, response-ratio table with restore-defaults, autorotation from maxillary impaction, and the live predicted overlay with hold-to-peek and wipe.

**Turn 7 — Growth and solver.** Growth-increment field by years/stage/sex with vertical option, and the target-driven solver with undo-solve.

**Turn 8 — Scenarios, compare, presentation.** Scenario rows (save/update/rename/delete/reorder), A/B compare with swap, and presentation mode — all reading from the database.

**Turn 9 — Facial photograph.** Photo selection through the existing project-asset picker, anchor placement and solve-fit, adopt-shared-points from the tracing, anatomical mask, and morph driven by the VTO displacement field. Stored as `image_asset_id`-style reference plus fit parameters on the analysis.

**Turn 10 — Report, publish, share.** Master HTML report, print/PDF, publish to asset + `'n'` plan section, re-publish, and the published/edited-since state.

**Turn 11 — Close-out.** Offline gating on every mutating control, guards at baseline (uncapped-queries, soft-delete, schema-drift, service worker), navigation map and role-access matrix entries, and a signed-in click-through of the whole flow on a real cephalogram.

## Technical notes

- One small migration, in Turn 6 or 7 as needed: added jsonb columns on `ceph_analyses` for tracing layers, silhouette, regions, ratios, growth and photo fit, plus `photo_asset_id`. Scenario `params`/`outputs` already exist as jsonb, so scenarios need no schema change.
- All geometry, measurement, growth, ratio and solver code stays in pure modules under `src/lib/ceph/` so it is testable without the DOM; components only render.
- Autosave continues through `useCephAutosave` — debounced, server-side, gated by the existing tri-state connection sensor.
- The reference's `storeClear()` is recursively self-calling; local-storage bits are not being ported anyway.
- Queries stay `.limit()`-capped and rows keep `is_deleted` so both lint baselines stay put.
