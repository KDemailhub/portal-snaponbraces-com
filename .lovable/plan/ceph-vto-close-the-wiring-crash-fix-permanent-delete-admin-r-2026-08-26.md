# Ceph-VTO: close the wiring — crash fix, permanent delete, admin ratio lock, reference flow

## What is actually broken (verified, not guessed)

`src/pages/CephAnalysis.tsx` returns early for the loading state (line 398) and the
error state (line 406), but three hooks live *below* those returns: `useMemo` for the
photograph analysis (424), `useCephPhoto` (432) and the photograph-placement
`useRef`/`useEffect` (435–443). So the first render (loading) runs fewer hooks than the
second (loaded) — React throws "Rendered more hooks than during the previous render",
which is exactly the screen in the screenshot. **This is why nothing moves forward after
creating a new analysis** — the workspace never mounts.

Also confirmed from live SQL: `ceph_analyses` and `ceph_vto_scenarios` both have DELETE
policies for authenticated users, so a real permanent delete is possible; today the UI
only offers archive (`is_deleted = true`) with no way to finish the job.

## Turn 1 — make it run, and finish the admin lifecycle

1. **Fix the hook order.** Move all remaining hooks (photograph analysis memo,
   `useCephPhoto`, placement effect, `plotPhoto`) above the loading/error returns, so the
   hook list is identical on every render. Then click through: create analysis → pick
   radiograph → place landmarks → VTO → report, with no console errors.
2. **Permanent delete for admins.** In the archived view of `/ceph`, an admin-only
   "Delete permanently" action: a confirm dialog that names the project and requires
   typing DELETE, then removes the analysis' scenarios, unlinks its report asset links
   and deletes the analysis row. Copy states plainly that published plan sections keep
   working because a plan holds its own fixed copy of the report. A migration tightens the
   DELETE rule so only a platform admin can hard-delete a ceph analysis or scenario;
   everyone else keeps archive/restore only.

## Turn 2 — the admin ratio lock (Alt+Shift+I)

- Soft-tissue response ratios (VTO tab) and growth increment tables (Growth tab) become
  **read-only for everyone by default** — values visible, inputs disabled, with a short
  line saying they are clinically calibrated defaults.
- `Alt+Shift+I` anywhere in the Ceph workspace opens the "Administrator access" dialog
  from the reference app (same copy: unlocks the ratios and growth increments for this
  session only). A correct password unlocks editing until reload; nothing is written to
  local storage.
- The password is verified **on the server**, not compared in the browser: a backend
  secret plus a small server function that returns only pass/fail. No password string
  ships in the bundle, and this gate is separate from platform-admin role — it exists to
  keep casual users out of the calibration tables, per your note.
- I need the password value from you (or say the word and I'll generate one and tell you).

## Turn 3 — layout and flow at reference parity

- Left **stage rail** replacing today's flat tab strip: Radiograph → Landmarks → Tracing →
  Analysis → VTO → Growth → Photograph → Report, each with its own progress line
  ("18 / 28 placed", "calibration pending", "3 scenarios", "published"), one active at a
  time, click to jump. Fullscreen enter/exit stays.
- Right panel becomes a single-open accordion per the reference, so the sidebar never
  becomes one long scroll: patient details, points placed + calibration, label/opacity
  controls, filterable landmark list.
- Calibration-pending and "not enough landmarks" states surface as banners on the stage
  rail instead of silent empty panels.

## Turn 4 — reports, instances and sharing, verified end to end

- Report header carries the demographic block from the project record (name, project id,
  age/sex, clinic/doctor, date) rather than a bare title.
- Report body covers: measurements against the chosen norm pack, growth alone vs growth
  with treatment, VTO movements and warnings, the photograph section (fit residual,
  photographic parameters, morph settings), and the scenario currently selected —
  plus an A/B block when two scenarios are being compared.
- Multiple report instances per analysis are kept as separate assets; republishing repoints
  the same plan section so an already-sent link stays valid. No new export/download path
  and no fourth sharing mechanism — sharing is the plan's existing share token.
- Verification: publish a report from a real signed-in session, open the share link
  unauthenticated, republish, confirm the same link now serves the newer copy.

## Technical notes

- Files touched: `src/pages/CephAnalysis.tsx`, `src/pages/Ceph.tsx`,
  `src/components/ceph/CephVtoPanel.tsx`, `CephGrowthPanel.tsx`, `CephReportPanel.tsx`,
  a new `CephAdminUnlock.tsx` + session context, a new server function for the password
  check, `src/lib/ceph/report.ts`.
- One migration only, in Turn 1, narrowing DELETE on `ceph_analyses` /
  `ceph_vto_scenarios` to platform admins.
- No change to `can_access_patient`, no new share mechanism, no local storage, all state
  stays in the existing JSONB columns. Guards and build run at the end of every turn.
