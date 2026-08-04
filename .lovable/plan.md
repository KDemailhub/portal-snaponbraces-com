# Production-Readiness Audit & Fix Pass

Goal: verify every end-to-end chain you listed actually works against the live backend, fix what is broken, and hand you a written pass/fail report per chain. Nothing here asserts a diagnosis in advance — each item is checked first, then fixed.

## 0. First, the error in your screenshot

`Failed to fetch dynamically imported module: /assets/ToolViewer-*.js` is a stale-bundle error: the browser is holding an old index that points at a chunk removed by the newest deploy. Fix: add a lazy-import retry + one-time reload guard for route chunks so a mid-deploy visitor recovers automatically instead of hitting the error card.

## 1. Verification sweep (checked, not assumed)

Each chain is exercised end-to-end in a real browser session against the running app plus direct backend queries, and logged as pass / fail / gap.

1. **Emails & notification triggers** — every event type in the template map has a DB template, a dispatcher path, and a resolvable recipient set. Confirm the queue drains and no orphan/duplicate templates remain.
2. **Patient companion ↔ application** — companion login/link, media capture upload, asset appearing back in the project, and companion-visible updates flowing from the app.
3. **Shareable links & QR** — plan/phase/journey/report links, estimate links, booking links: token mint, expiry, revoke, and unauthenticated render (sections, sequence, assets, watermark).
4. **Appointment module** — booking request → decide → confirm → change-request loop → notifications → calendar/kanban reflection.
5. **Aligner tracking** — plan → production job → device lot → dispatch → patient tracking view → notification → app-side status update, in both directions.
6. **Asset management** — upload, signing, watermark, dedup, companion-scoped access, and display parity between app and share links.
7. **Consent catalogue & placeholders** — placeholder resolution, save/charting path, OTP verify, and signed-consent artefact retrieval.
8. **Procedures → billing chain** — procedure execution → invoice lines → receipts → balance/ledger, including estimate-converted invoices.
9. **Permissions & toggles** — role matrix vs. actual RLS/grants for each module route; access toggles honoured on both UI and data layer.

## 2. Fix pass

Repair every fail/gap found, grouped by chain so related wiring is fixed together (missing triggers, broken links, unsigned assets, missing grants, dead navigation chips). No new features, no redundant parallel implementations.

## 3. Deliverable

A written report in `docs/production-readiness-report.md`: one row per chain with status, what was fixed, and anything that needs a decision from you (e.g. a flow that is ambiguous rather than broken).

## Technical notes

- Verification uses Playwright against localhost plus read-only DB queries and the linter/security scanner; edge functions are exercised through their test/curl paths.
- Backend changes, if any are needed (grants, missing templates, RLS gaps), are surfaced as migrations for your approval before they run.
- Expect this to span several turns; each turn ends with the chains verified so far so you can follow progress.
