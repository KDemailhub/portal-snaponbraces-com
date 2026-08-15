# Final Round — Close-Out Plan

Scope: finishing only. No new capabilities, no Circle turns 6-14, no DPDP.
Work strictly in the order below; stop cleanly at a completed item.

## Verified starting facts (checked live, this session)

- 6 `procedure_records` with no clinician attributed; 9 identity review items open.
- 8 (not 11) `@dummy.local` accounts exist in profiles today.
- INV-2026-0027 has 13 receipt rows, including several obvious test entries
  ("dummmy entry", "kjhkojb", "sejfhoewjfhn", "lihjoiho", "5+64", "checklj")
  and 2 existing reversal rows from the earlier double-submit fix.
- All 6 storage buckets have NO size limit and NO MIME restriction at the
  storage layer; only app code enforces them.
- 295 rows in `assets` overall (the 179 figure is a subset — the manifest will
  report the true count rather than assume it).

## 1. Data clean-up (first)

**1a — One-pass attribution screen.** New section on Admin → Data Quality:
"Unattributed & unresolved identities". Two tables in one page:
- The 6 procedures: patient, procedure, date, fee, and a clinician dropdown
  built from plausible candidates (doctors linked to that project's clinic/lab,
  then all active doctor entities). Save per row; no bulk auto-guessing.
- The 9 identity review items: existing decision actions surfaced inline so all
  nine can be cleared without leaving the page.

**1b — Dummy account dry-run.** Run `cleanup-legacy-dummy-users` in dry-run and
report per account: email, name, and counts of invoices / receipts / expenses /
assignments / memberships attached. Nothing is deleted this session unless you
reply approving the output. If any account has real attachments, it is excluded
and flagged instead.

**1c — Reverse the test receipts on INV-2026-0027.** Using the same
audit-preserving reversal already built (original row kept, negative
counter-entry with a reason). I will list the exact rows I classify as test
entries and their total before writing anything, then show the invoice
reconciling (paid, balance, credit lots) afterwards.

**1d — Zero-project people, surfaced.** A "People with no project access" panel
on Data Quality (and a link from Organisations → People) listing the four
assignments with the entity and entity type, and the three options stated
plainly: attach projects, merge into a duplicate record, or remove the stale
assignment. It states explicitly that a Circle does not fix this. No action is
taken automatically.

## 2. Storage backup + storage-layer limits

**Export action** on Admin → Exports: walks every bucket, produces
`manifest.json` / CSV with path, bucket, size, SHA-256 checksum, content type,
and the referencing row (asset id + linked project/case where known), plus
signed download URLs valid long enough to fetch the set. Download runs in the
browser so files never transit a size-limited server response. I will report
measured wall time for the real file count and state plainly whether the same
approach holds at 2,000 files (expected: yes for the manifest, with the
download batched — I will say so only after timing it).

**Bucket policies** applied at the storage layer for all 6 buckets, mirroring
`upload-limits.ts` exactly, so a direct API call cannot bypass them. Existing
files are unaffected.

## 3. Layout and behaviour consistency

Order chosen so the cheap, visible work lands first.

**3a — Chip audit.** Remove the 250ms hover-open from `RelationalChip`
(hover never opens a pane). Audit every chip site: interactive chips keep
pointer cursor + hover affordance, informational badges lose both.

**3d — Retire dead routes** `/client-dashboard`, `/doctor-dashboard`,
`/user-dashboard`, after confirming no remaining links point at them.

**3b — Slide-over rule** (budget permitting). Single click previews in
`RelationalPreviewDrawer`; Cmd/Ctrl-click or an explicit Open button goes full
screen. Route the local sheets in PatientDetail, CRMHub, BillingList,
SubmittedCases, GlobalKanban and ConsentForms through the shared drawer; table
rows in BillingList and ProductionDashboard preview instead of navigating.

**3c — Floating layer** (budget permitting). One bottom-right host with shared
enter/exit, Esc to dismiss, dismissal remembered per user; consolidate
FloatingDock, PageQuickFab, ActionCenterPanel, MiniHubPill,
RecentlyViewedStrip, ModuleAccentStrip and ImpersonationBanner, and fix the
two that overlap at 384px.

If budget runs short after 3a and 3d, I stop there and say so.

## 4. Progressive help

Only if budget remains after 1-3 are genuinely complete. Otherwise skipped
entirely, not rushed.

## Verification

- Live SQL for every data change, before-and-after.
- Parity snapshot around 1a and 1b (both can touch attribution/accounts);
  stopping rule unchanged — any granted → not-granted flip and I revert
  without asking.
- Browser pass on every screen touched before I report.
- `docs/PRODUCTION-STATUS.md` updated at the end with the honest remaining
  list, including: storage files not covered by automated backup, Circle turns
  6-14 deferred, DPDP deferred, and anything from item 3/4 left undone.

## Technical notes

- 1a is read/write against `procedure_records.performed_by_entity_id` and the
  existing identity review decision path; no schema change expected.
- Storage-layer limits are applied to `storage.buckets` via the supported
  bucket-update path, not raw SQL.
- Checksums are computed client-side while streaming each object, so no server
  memory ceiling applies.
