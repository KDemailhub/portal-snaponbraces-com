# Roadmap — clean rebuild for production readiness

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
- [ ] Live-search sweep on all pickers (drive lint-searchable-select baseline to zero)
- [ ] Render + cross-module wiring sweep over every module and share-link type
- [ ] Per-role walk against the grid

## 7. Guide
- [ ] Step-by-step registration guide: add person, role, organisation, Circle, assignment — what to click, what to enter
