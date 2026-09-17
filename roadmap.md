# Roadmap — clean rebuild for production readiness

## 0. Write-path corrections (found by proving the task picker, Sep 2026)
- [x] Step 0: task create/update requires project access for BOTH creator and assignee; empty-remix low-access write proof refused; parity unchanged
- [x] Clinical notes, findings and procedures require provider project access; production requires project access except the explicit named designer/technician case
- [ ] Fix dead-end alert links: agent_alert rows link to /inbox instead of the record
- [ ] Delegation record (tasks, plans, phases) — refusal not grant, trigger-enforced
- [ ] Assignment notifications + decline loop (assignor told, item returns to unassigned)
- [ ] Two new chips on the existing work list (assigned to me / handed out by me) — no new screens

## 1. Foundations

- [x] Seed permissions grid (13 roles × route/feature rows) — grid is currently empty
- [x] Import CLEAN catalogue (findings, procedures, services, fees, taxes, discounts, request types, work orders, plan presets, inventory, tags, consents)
- [ ] Pre-fill missing catalogue sheets (expense items + BOM + lexicon still open; tags/consents done): expense items, tags, consent templates, procedure BOM, lexicon (283 terms)

## 2. Workbook round-trip (one file in / out)
- [x] Bulk workbook extended with Organisations, Records, Circles, Lexicon sheets (round-trip verified; removals archive, never delete)
- [ ] People/logins, Role bundles, Permissions grid, Assignments, Projects sheets — deliberately kept out of the generic workbook; need invite + access-safe flows
- [ ] Dry-run preview (create / update / delete / blocked) before Apply
- [ ] Download-with-live-data for bulk edits

## 3. Inventory
- [ ] Consumption recipes (Procedure_BOM) proposed for review
- [x] Stock take: expected vs counted, variance, single reason-stamped correction entry
- [x] Variance report (recipe vs manual vs count corrections)
- [x] Live search on Use / Restock item pickers

## 4. Consents
- [x] Import uploaded orthodontic consent as a template with placeholders
- [x] Fill-in blanks: auto placeholders vs manual-entry fields
- [x] Same treatment for other consent types

## 5. Counts and surfaces
- [x] De-duplicate Messages / Notifications / Inbox — each item counted once
- [x] Recipient badge (entity or email) in thread list and sent thread
- [ ] Direct-message email delivery verified

## 6. Sweeps
- [x] Live-search sweep on all pickers (baseline at zero; 116 live-data controls reviewed, growing lists converted)
- [x] Render sweep: 70/70 pages open clean as admin (docs/role-walk-and-render-sweep.md)
- [x] Per-role walk against the grid: 234 switches, 12 roles, zero divergence (signed-in walks pending real logins)

## 7. Guide
- [x] Step-by-step registration guide with purpose/impact — docs/setup-walkthrough.md (+ linked from user manual §19)
