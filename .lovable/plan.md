# Photographic VTO at reference parity — and a straight answer on reverting

## Should you revert and redo?

No. I checked the engines against the uploaded `v32-fixed` file rather than trusting memory:

- **Growth is already at reference parity.** `src/lib/ceph/growth.ts` carries the same eight growth groups, the same `GROWTH_DEFAULT` increments, the same stage multipliers (pre 0.60 / peak 1.00 / post 0.28 / adult 0.00), the female 0.82 factor, the FMA tilt with the same `(FMA-25)/12` clamp, and `applyGrowth` moves landmarks, soft nodes and the regions cut from maxilla/mandible together. `forward.ts` applies growth first and treatment second, and `growthOnly()` already produces the untreated trajectory.
- **VTO, ratios, autorotation, solver bounds and scenarios are ported.** `SOLVE_BOUNDS` values match, the solver is the same bounded Levenberg–Marquardt.
- **The photograph module is the real gap.** What is in the app today is a much thinner thing than the reference: a separate canvas with 2–3 anchors, an inverse-distance field, one morph slider. The reference photograph lives *on the film* and is a clinical instrument.

So a revert would throw away work that is already correct in order to rebuild the one part that is genuinely behind. The right move is to replace that single component in place — no second photo module, no parallel state, nothing to go stale.

## What the reference photograph does that ours does not

| Reference | Today |
|---|---|
| Photograph superimposed on the cephalogram as a layer, similarity transform | Separate canvas beside the film |
| Drag / rotate / scale about a pin, plus fit-solve from anchors | Anchors only |
| RMS residual reported in mm with a plain verdict on whether the fit is acceptable | Residual in px |
| Photograph inherits film calibration, so photo distances read in mm | No calibration inheritance |
| Photograph-only landmarks (G, Cm, Sn, UL, LL, Si, Pog', C…) plus dashed chips adopted from the tracing | None |
| Photographic analysis table — nasolabial (photo), labiomental (photo), convexity, with norm bands and narrative | None |
| Gaussian falloff morph with editable sigma, amount and **anatomical mask** with tissue depth, so forehead, orbits, ear and background never move | Global inverse-distance warp, no mask |
| Opacity controls for photo and tracing, show/hide toggle | Opacity only on the morph |

## Turn 1 — the photographic VTO module (replace, do not add)

`CephPhotoPanel.tsx` is rewritten and `src/lib/ceph/photo.ts` is extended. Nothing else in the module changes shape.

1. **Photograph as a film layer.** The photo renders inside the existing tracing surface under the landmarks and outline, with `translate/rotate/scale`, so every existing overlay (simulated outline, growth outline, compare outline) sits on the picture with no extra plumbing.
2. **Placement.** Drag mode, rotate and scale sliders about a pin (first fit anchor, else image centre), plus "Solve fit" from the anchors — exact for two, least squares for three or more. RMS reported in mm when the film is calibrated, with the reference's own acceptance wording.
3. **Calibration inheritance.** Once a fit is accepted, photo px per mm is derived from the film scale; without calibration, millimetre values are suppressed and only angles/ratios show — same rule as the reference.
4. **Points.** Shared soft-tissue points adopted from the tracing (shown dashed, re-plottable only when the photograph disagrees), plus the photograph-only set. Stored in photograph-local coordinates so they survive any later nudge, rotation or scaling.
5. **Photographic analysis.** The reference's photo parameter table with its norm bands and the narrative sentences, rendered in this app's measurement table style.
6. **Morph with the anatomical mask.** Gaussian falloff (`sigma`), amount, mask on/off and mask depth. The field is the *same* soft-tissue displacement the VTO silhouette uses — one simulation, two renderings — with the profile-envelope band gate, the up/down fades and the edge gate that stops the frame of the picture being dragged. Reports the largest warp in mm and states what the mask excluded.
7. **State.** All of it lives in the existing `tracing` JSONB on `ceph_analyses` under `photo`, through the existing `useCephAutosave`. No new table, no new column, no localStorage, no files. Old rows with the current thin `photo` shape are migrated in memory on load — no corruption, no crash.

## Turn 2 — close-out and proof

- Growth-only comparison table added to the report (metrics with growth alone vs growth + plan), which is the one growth item the report still lacks.
- Photograph fit, points, analysis and mask settings included in the published report snapshot.
- Signed-in click-through on a real cephalogram: place landmarks → draw a region → move it → solve a target → growth on → load a photograph → solve fit → morph with mask on and off → save a scenario → publish a report and open the shared link.
- Typecheck, all guards (uncapped queries 242, soft-delete 78, schema drift, offline cache, service worker, notification coverage, project surfaces) and the build; baselines unchanged.
- No migration, no RLS or grant change, so `access_parity_take` is expected byte-identical. I will still snapshot it.

## Redundancy and corruption control

- One photograph component, one `photo.ts`, one `PhotoState`. The thin version is deleted in the same edit, not left beside the new one.
- One forward model stays authoritative: the morph consumes `sim.softDelta`; it never recomputes tissue movement itself.
- One access definition: `can_access_patient` for rows, `can_use_tool('ceph-vto')` for the module. Unchanged.
- Reference bugs are not copied — `storeClear()`'s recursion and the localStorage layer stay out.

## Credit honesty

Two turns. Turn 1 is the substantial one; Turn 2 is verification and the report gap. If credits are tight, Turn 1 alone leaves a working photographic VTO and I can defer Turn 2 without anything half-wired.
