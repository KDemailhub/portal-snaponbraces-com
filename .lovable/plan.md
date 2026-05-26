
# Production-readiness Pass 2 — Reports, Ortho CSV, Email & Legacy Restore

Six tightly scoped phases. Each is independently shippable.

---

## Phase 1 — Report polish (duplicate transcript + share-link routing)

**Bug A — transcript shows twice.**
`PlanEditor.handleAudioRecorded` writes the full transcription into both `caption` and `data_json.transcription`. `ReportView` then renders `caption` (header) AND `data_json.transcription` (body) — hence the duplicate.

Fix:
- In `PlanEditor`: default caption to `Audio {n}` (allow user to overwrite), keep transcription only in `data_json.transcription`.
- In `ReportView` audio block: render caption as title, transcription as the single body block; collapse if identical to caption.
- One small migration to backfill existing audio sections where caption == transcription → set caption to `Audio N`.

**Bug B — journey / phase / plan share links land on “not currently shared”.**
Two known causes in current code: (1) `share_token` cleared when plan re-saved via `updateTreatmentPlanMeta` not preserving the token; (2) `JourneyView` reads `share_token` from `treatment_plans` but the phase share-link generator writes to `phases.share_token` only — never propagated. We will:
- Audit `share-tokens.ts` + the three share generators (plan, phase, journey).
- Ensure `share_token` is preserved on plan edit (do not null on `update`).
- Add a public `get-shared-report` edge-fn fallback that resolves a token across plan / phase / journey tables before 404.
- Add a small admin-only “Share audit” row on each plan that shows current token + status + copy link.

---

## Phase 2 — CSV parser: orthodontic correctness for extractions & IPR

**Current bug.** `csv-parser.ts` reads every numeric cell as a movement, including IPR contacts adjacent to an empty (extracted) tooth. So for an extraction of 44 the parser still emits IPR at *43-distal* (face of 43 toward 44) and *45-mesial* (face of 45 toward 44), which is orthodontically meaningless — the contact does not exist after extraction; the space is closed by bodily movement, not stripping.

Fix — encode extraction logic:
1. Detect extractions per arch:
   - Option A pattern: tooth column has all-blank movement cells across the 8 rows (Strip Mesial/Distal, Inclination, Angulation, Rotation, Mesial/Distal, Bucco/Lingual, Extrusion/Intrusion).
   - Option B pattern: same row pattern is `0` instead of blank (per attached file).
   - Surface the detected extractions back to the UI as a chip list (“Extracted: 14, 24, 34, 44”) — user can override.
2. For each extracted tooth `T`, suppress IPR on the *facing surfaces* of both neighbors:
   - mesial-neighbor’s **distal** face.
   - distal-neighbor’s **mesial** face.
   (Using FDI quadrant order, neighbors are the adjacent tooth numbers within the same quadrant; midline crossing handled with the standard 11↔21 / 31↔41 map.)
3. Also suppress all movement rows for the extracted tooth itself (today they render as a zero spike).
4. Same logic applied to:
   - `LinearIPRDiagram`, `IPRQuadrantDiagram`, `PalmerArchDiagram`, `ToothMovementChart`.
   - `BulkImportDialog` preview so the user sees the corrected picture before save.
5. Unit tests against the two attached CSVs (Option A and Option B) asserting:
   - 14, 24, 34, 44 marked extracted in Option A.
   - 13-distal, 15-mesial, 23-distal, 25-mesial, 33-distal, 35-mesial, 43-distal, 45-mesial IPR values are dropped.

---

## Phase 3 — Feasibility: CSV-driven stages + admin multiplier

Add a “Import stages from CSV” action inside the Feasibility section editor:
- Parses the same Tooth-Movement CSV the user already provides.
- Computes upper-arch total stages = max non-empty stage column for maxilla rows; lower-arch total stages from mandible rows. (Spec confirmed against the attached files.)
- New fields on `plan_sections.data_json` for feasibility:
  - `upperStagesRaw`, `lowerStagesRaw` (from CSV, immutable once imported).
  - `stageMultiplier` (default 1, admin-editable, **never** rendered in published `ReportView` / `JourneyView` / public share).
  - Displayed `upperAlignersCount = round(upperStagesRaw * stageMultiplier)`, same for lower.
- `FeasibilityCard` (used by both editor and report) takes a new `showMultiplier` prop:
  - `true` only inside `PlanEditor` for admin/lab/coordinator roles via `<Can permission="plans:edit">`.
  - `false` everywhere else — published report sees only the resulting stage count.
- Wire the importer through `BulkImportDialog` so a single CSV upload populates Tooth-Movement, IPR **and** Feasibility stages in one shot.

---

## Phase 4 — Email + domain wiring sanity

- Run `email_domain--check_email_domain_status` for the connected sender domain and report current DNS state.
- Verify `setup_email_infra` ran (pgmq queues, `enqueue_email` RPC, `process-email-queue` cron). If anything is missing, re-run.
- Verify `auth-email-hook` is the queue-based version (calls `enqueue_email`, not direct send); if old, re-scaffold + redeploy.
- Smoke test: enqueue one auth email + one transactional and check `email_send_log` flips `pending → sent`.
- Confirm `notify.*` subdomain DNS matches the project’s configured Lovable Cloud sender; surface a single status block to the user.

No code changes here unless a step fails — this is verification.

---

## Phase 5 — Events / notifications / realtime wiring audit

Targeted, not a rewrite:
- Run `scripts/lint-notification-coverage.mjs` + `scripts/lint-project-surfaces.mjs`; fix any miss flagged for plan / phase / journey / billing / production.
- Confirm realtime is enabled on: `treatment_plans`, `plan_sections`, `phases`, `journeys`, `journey_steps`, `notifications`, `invoices`, `receipts`. Add `ALTER PUBLICATION supabase_realtime` rows for any missing.
- Re-check `event-dispatcher` routes for plan-published / phase-updated / journey-step-completed and patch missing recipients.
- One pass on `PlanEditor` save flow: ensure (a) optimistic UI doesn’t clear `share_token`, (b) `updated_at` bump triggers realtime, (c) “Publish” emits `plan.published` event and creates the share link in the same transaction.

---

## Phase 6 — Restore legacy strengths from the source project

Cross-referenced against `project:3f811ae4-83f6-408b-8048-2b124cd46803` (original `portal.snaponbraces.in`). Items to bring back **without** regressing current vision (relational ecosystem, no siloed modules, project = patient):

1. **Integrated archives for every entity.**
   - Extend the existing `AdminArchives` page (currently: team, invoices, receipts, entities, service presets) to also cover: **plans, phases, journeys, presets, expenses, production jobs, communications, tags, doctors-clinics-labs links**.
   - One generic `archive_records` table with `entity_type`, `entity_id`, `snapshot_json`, `deleted_by`, `deleted_at`, `restorable_until` — admin can restore or hard-delete.
   - All destructive UI actions routed through `softDelete(entity, id)` helper.

2. **Proper preset management.**
   - Re-surface the original preset categories: tags, expense items, request types, service items, plan templates, phase templates, IPR templates, journey templates.
   - Single `PresetForms` editor with category tabs; per-category seed migration so an empty install still works.

3. **Service management (no work-order concept).**
   - Confirm `services` are first-class presets (already are) — but restore: per-service price book, per-clinic overrides, default duration, currency. Wire into invoice line-item picker.

4. **Roles & permissions.**
   - Audit the seeded matrix from previous pass against the legacy project; fill in any role that lost grants (sales, customer_agent, designer most likely).
   - Add a “Test as role” impersonation chip on every admin page so regressions are caught visually.

5. **Working plan / phase / journey links.**
   - Covered in Phase 1 & 5.

Each item lands as its own migration + UI patch; nothing rips out current UX.

---

## Sequencing & deliverables

```text
Phase 1  ─ Report polish              (1 migration, 2 file edits)
Phase 2  ─ CSV ortho logic            (1 migration for tests data, 4 file edits, vitest)
Phase 3  ─ Feasibility CSV+multiplier (1 migration, 3 file edits)
Phase 4  ─ Email/domain verification  (verification only, fixes if needed)
Phase 5  ─ Events/realtime audit      (1 migration, ~5 file edits)
Phase 6  ─ Legacy restore             (3 migrations, ~15 file edits)
```

After each phase: linter, vitest, smoke test of the affected surface. Final deliverable updates `docs/production-readiness-report.md` with a per-phase checklist and a side-by-side “legacy feature → current location” map so nothing else gets lost in future iterations.

## One clarification before I build Phase 2

For an extracted tooth, you described “43 distal one side and 45 mesial one side only” — I’ve read that as *“currently we wrongly show those; they should disappear because 44 is gone.”* If you instead meant *“only those should remain (showing the closed-space contact)”*, I’ll invert the suppression. Default plan above assumes the former (no IPR across an extracted gap), which matches standard ortho practice.
