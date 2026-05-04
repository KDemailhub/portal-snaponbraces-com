## Issues observed

1. **QR scan unavailable on desktop** — `ScanQRButton` is hardcoded `md:hidden`, so on a computer there is no entry point at all. The webcam path actually works (the `@yudiel/react-qr-scanner` library uses any available camera), it's just not exposed.
2. **Mobile FAB overlap** (visible bottom-right of screenshot) — `FloatingDock` sits at `bottom-20 right-3` and `ScanQRButton` sits at `bottom-20 right-4`. They stack on top of each other and look like one merged blob.
3. **Patient header overflow** — `/patient/:id` header renders 5 action buttons (CaseGraph, Journey, View Journey, Patient Link, QR) in a single non-scrolling row that pushes off the right edge on mobile and on narrow desktop, with no scroll affordance.

## Fix plan

### 1. Desktop QR scan
- Remove `md:hidden` from `ScanQRButton`. Move it into `FloatingDock` as a stacked dock button (so there is one source of truth and one fixed-position column).
- On desktop: clicking it opens the existing dialog with the webcam. Add a fallback **"Paste link instead"** input inside the dialog (the user can paste a `/snap/<token>` or `/patient/<id>` URL) — useful when no camera is granted, and useful for testing inside the editor preview iframe (which often blocks camera).
- Wire it into `CommandPalette` as a `Scan QR` command too (Cmd-K → Scan).

### 2. Mobile FAB overlap
- Delete the standalone `<ScanQRButton/>` mount and add a Scan button as a 9×9 outline-icon button inside `FloatingDock`'s vertical stack (between Inbox and the round "+", above Command/Help). One column, no overlap, safe-area aware.
- Verify final mobile stack from bottom → top: `[Inbox? +]`, `[Scan]`, `[Command]`, `[Help]`. MiniHubPill stays offset above.

### 3. Patient header action row — mobile-first redesign
Replace the 5-button row with a responsive pattern:

**Mobile (< md):**
- A **horizontal swipeable chip rail** under the title using `overflow-x-auto snap-x snap-mandatory`, with each action as a 32px pill chip (icon + short label). Add a fade-out gradient on the right edge as a scroll hint, and `scroll-snap-align: start` on each chip.
- Show only icons + 1-word label (Graph, Journey, View, Link, QR) so 4 fit per swipe.
- Sticky just under the compact header so it always stays reachable.

**Desktop (≥ md):**
- Keep two primary buttons inline: **CaseGraph** and **QR** (highest-frequency).
- Collapse the rest (Journey, View Journey, Patient Link) into a single **"Share ▾"** `DropdownMenu`. This removes overflow on narrower laptop widths too and keeps the header clean.

### 4. Cleanup
- Drop the now-redundant `pb-safe` from `ScanQRButton`'s old standalone position.
- Update `useOpenTabs` excluded prefixes is unaffected.

## Files to touch

- `src/components/FloatingDock.tsx` — add Scan button to the stacked column.
- `src/components/ScanQRButton.tsx` — convert to a controlled dialog component (`open`, `onOpenChange`) without its own fixed FAB; add "Paste link" fallback input; remove `md:hidden`.
- `src/App.tsx` (or wherever `<ScanQRButton/>` is mounted today) — remove the standalone mount.
- `src/components/CommandPalette.tsx` — register a "Scan QR" command that opens the same dialog (via a small zustand-style hook or a window event already used for `lov:open-quick-nav`).
- `src/pages/PatientDetail.tsx` — replace the action row (lines ~728-752) with: mobile swipe-rail + desktop `[CaseGraph] [Share ▾] [QR]`.

## Out of scope

- No DB or edge-function changes.
- No changes to the snap-capture token or `PatientQRSticker` itself.
- B-3/B-4 work is unchanged and still queued after these UX fixes.

Reply **go** to apply.
