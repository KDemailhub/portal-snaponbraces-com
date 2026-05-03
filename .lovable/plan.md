## Findings (from quick audit)

1. **Emails are disabled at the project level.**
   `email_send_log` shows every send for the last 24h alternating `pending` → `dlq` with error: **"Emails disabled for this project"**. Domain `notify.portal.snaponbraces.in` is **Verified** — the queue and DNS are fine. Only the project email toggle is off.

2. **Share/portal links use the preview origin, not the custom domain.**
   - `src/components/PatientQRSticker.tsx` builds the URL from `window.location.origin` → resolves to `…lovableproject.com` when generated from the editor preview.
   - `src/pages/PatientDetail.tsx` (line 741) also builds `${window.location.origin}/p/${share_token}`.
   - `src/lib/share-utils.ts` already exports `SHARE_BASE_URL = 'https://portal.snaponbraces.in'` — it just isn't being used in these spots.

3. **QR sticker has no "copy link" affordance.** Only the canvas + name are rendered.

4. **Q-Snap voice flow** already has `extract-clinical-from-voice` (Gemini) but its output is only routed to a few fields. Tooth-chart findings, treatment-plan comments, and reconciliation entries are not auto-populated.

5. **Access-request flow (image #12)** — that "Request access" page is the **Lovable editor's** project access screen (it's the editor URL `lovableproject.com`, not your app). Patients should never reach this URL. They reach it only because the app handed them a `lovableproject.com` link instead of `portal.snaponbraces.in/p/<token>`. Fixing #2 removes this entirely.

6. **Mobile headers** — `Header.tsx`, `PatientContextStrip.tsx`, `ProductionStatusStrip.tsx`, and several module headers overflow horizontally on <640px and clip without a scroll affordance.

---

## Plan

### Step 1 — Re-enable transactional/auth emails
- Call the project email toggle to `enabled: true` so the queue stops DLQ-ing every send.
- Re-process the existing pending rows by nudging the cron (no code change needed — once enabled, the next cycle drains the queue).

### Step 2 — Force all public/share links to the custom domain
- Add a single `getPublicShareBase()` helper in `src/lib/share-utils.ts` that returns `SHARE_BASE_URL` in production and `window.location.origin` only when running on `localhost`.
- Replace every `${window.location.origin}/p/...`, `/patient/...`, `/c/...` construction with this helper. Concrete files:
  - `src/components/PatientQRSticker.tsx`
  - `src/pages/PatientDetail.tsx` (the `copyShareLink` and the QR-builder block)
  - Any other share-link builders found by an `rg` sweep (`/p/`, `/patient/`, `/c/`, `/share/`).
- Update `src/lib/notifications.ts` `link` payloads so notification emails point to `portal.snaponbraces.in/...` rather than the relative path resolved on the editor origin.

### Step 3 — QR sticker improvements
- Add a small "Copy link" button + a visible truncated URL beneath the QR.
- Use the new `getPublicShareBase()` helper so QR + copied URL match.
- Optional: expose share format toggle (Patient mini-app `/p/<token>` vs. clinician `/patient/<id>`) so the doctor can pick which URL the QR encodes.

### Step 4 — Q-Snap voice → full clinical autofill
- Extend `supabase/functions/extract-clinical-from-voice/index.ts` prompt to return a structured payload covering: SOAP note, ICD-10 candidates, FDI tooth-chart findings (per-tooth), treatment plan comments, and reconciliation/aligner entries.
- Update `src/components/VoiceClinicalCapture.tsx` to:
  - Show the verbatim transcript in a collapsible panel (user request).
  - Apply the structured payload across `ClinicalFindingsPanel`, `SOAPNoteEditor`, `TreatmentPlanOptionsPanel`, `ToothChartSelector`, and the aligner reconciliation form via existing setters.
  - Each auto-applied field gets an "AI-filled" chip + revertable diff so nothing writes silently.

### Step 5 — Mobile-friendly headers
- Convert the cramped `Header.tsx` and module strips (`PatientContextStrip`, `ProductionStatusStrip`, kanban headers) to a two-row pattern on `<sm`:
  - Row 1: title + primary action.
  - Row 2: horizontally scrollable chip rail (`overflow-x-auto snap-x` with a fade mask) for filters/badges/secondary actions.
- Promote overflow actions into a `MoreDrawer` trigger on `<sm` so nothing is clipped silently.
- Add `pt-safe`, larger 44×44 tap targets, and ensure the bottom nav doesn't overlap content (`pb-[env(safe-area-inset-bottom)+72px]`).

### Step 6 — Wiring audit (what's it for, what gets fixed)
"Wiring" = making sure that when one module emits an event/state change, every dependent module reacts (UI refresh, notifications, journeys, kanban lanes, inbox items, billing/credit tracking). Today several edges are loose. The audit will:
- Cross-reference `patient_event_allowlist.ts`, `notification_templates`, `journey_steps`, and the realtime publication to ensure each domain event has: (a) an allowlisted event row, (b) a notification template, (c) a journey step bump where relevant, (d) a realtime channel, (e) a kanban lane reaction.
- Produce a one-page report at `/admin/health` listing any orphans (event without template, template without trigger, journey without resolver). Then patch the gaps in this same step.
- Specific known gaps to close in this pass:
  - `appointment_requested`, `kiosk_check_in`, and all `aligner_lot.*` / `device_lot.*` / `vendor_order.*` events are mapped to the generic `notification-test` template — replace with proper templates.
  - Production-job creation on case conversion isn't surfacing in the dispatch kanban for `coordinator` role (RLS narrows it out).
  - Inventory low-stock alert fires but isn't linked into the inbox feed.

---

## Order of execution
1. Re-enable emails (unblocks every notification).
2. Share/QR/portal URL fix (stops patients seeing the editor's "Access denied" page).
3. QR copy-link affordance.
4. Mobile header pass.
5. Voice → full clinical autofill.
6. Wiring audit + gap-fix patches + `/admin/health` orphan report.

Each step ships independently; #1 and #2 are the production-blocking ones and will land first.