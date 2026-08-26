# Ceph-VTO: fix plotting in full screen, opening saved drafts, and the report header

Three defects plus one design question. All three defects are confirmed in the code, not guessed.

## 1. Plotting drifts in full screen (confirmed root cause)

The drawing surface is an SVG whose `viewBox` is the film in natural pixels. Because the SVG keeps
the film's aspect ratio inside whatever box the layout gives it, there are usually empty bands at the
sides or top. The click-to-image conversion ignores those bands: it stretches the element's own
rectangle straight onto the viewBox. In the normal layout the two shapes are close, so the error is
small and easy to miss. Full screen gives the surface a much taller box, the bands get wide, and
every placed point lands away from the cursor — which is exactly what you are seeing.

Fix: convert screen coordinates through the SVG's own transform matrix instead of the bounding box,
so the mapping is correct at any container shape or zoom. The same conversion is used for landmark
placement, landmark dragging, soft-tissue node dragging, panning, and photograph dragging, so all of
them are corrected by the one change. A visible crosshair confirmation is added while a landmark is
active so accuracy is self-evident.

Verified after the fix by placing the same landmark in normal and full-screen layouts and checking
the stored coordinates agree within a pixel.

## 2. Saved drafts do not open

Today only two small pieces of a card are clickable (the title text and the project name), the menu
shows Rename/Archive, and non-admins get no menu at all — so a draft reads as unopenable.

Fix: make the whole card a single obvious open target with a clear "Open" affordance and keyboard
support, keep Rename/Archive/Delete in the menu (admin only, unchanged), and show enough per-card
state to know what you are re-entering (film attached or not, landmarks placed, published or draft).

## 3. The report does not say what it is, or where it goes

The published HTML does carry the analysis title, but the Report stage in the workspace does not:
it shows a bare "Select a plan" with no statement of which analysis is being published, which plan
section it writes into, or which link it will reuse.

Fix, in the Report panel only:
- Header line naming the analysis title, the project, and the film/calibration state.
- Each plan option labelled with its phase and status, so "which plan" is never ambiguous.
- After choosing a plan, one sentence stating plainly: it writes/overwrites the single
  `cephalometric` section belonging to *this* analysis on that plan, and republishing reuses that
  plan's existing share link.
- If the analysis is already published, show the target plan, the published timestamp and the live
  link at the top rather than leaving the selector looking unset.

No new share mechanism, no new table, no change to how publishing works.

## 4. Your question: why integrate at all, instead of embedding the HTML?

Straight answer, because it decides whether the remaining work is worth it.

The standalone HTML file can do the geometry. It cannot do any of this:
- Read your projects, patients, films and photographs, or write back to them.
- Autosave a draft that survives a refresh, another device, or another person picking it up.
- Be governed by your access rules, so a clinic user sees only their own cases.
- Publish into a treatment plan and be shared on the plan's existing link.
- Be archived, restored, renamed, audited, or permanently deleted by an administrator.
- Appear in reports, share audit, and the rest of the record.

An embedded HTML tool is a calculator someone opens and closes. The integrated module is part of the
patient record. That is the whole difference, and it is already built.

**On deleting the tool row.** Removing "Ceph-VTO" from the tool library today does not delete the
module or any analysis — the `/ceph` route and the data stay. What it removes is the permission
handle: the module is gated on `can_use_tool('ceph-vto')`, so with the row gone every non-admin
login loses access and sees the locked message, with no way to grant it back except recreating the
row. That is a footgun, so:

- The library entry for a native module gets a "Built-in" marker, cannot be deleted from the library
  UI, and offers Disable instead — which is the switch you actually want when limiting tool use.
- Disable closes it for everyone except platform admins; re-enable restores it. Nothing is lost.

## Technical notes

- `src/components/ceph/CephTracingCanvas.tsx` — replace bounding-box maths with
  `getScreenCTM().inverse()` point transforms; derive drag deltas from the same matrix scale.
- `src/pages/Ceph.tsx` — whole-card open target, Open affordance, per-card state line.
- `src/components/ceph/CephReportPanel.tsx` — header, richer plan labels, published state, and the
  explicit statement of what publish does. `src/lib/ceph/report.ts` unchanged.
- Native tool protection: `src/pages/ToolsLibrary.tsx` (built-in badge, no delete, disable/enable)
  reusing the existing `native://` detection; no schema change.
- Verification: typecheck, build, all seven guards at unchanged baselines (242 / 78), plus a
  signed-in click-through — open a saved draft, place a landmark in both layouts, publish to a plan
  and confirm the same link still resolves after republishing.
