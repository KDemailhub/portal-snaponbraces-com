# Soft-delete convention

Status: **binding**. Enforced by `scripts/lint-soft-delete.mjs` (wired into `npm run lint`).
Single source of truth in code: `src/lib/soft-delete.ts`.

## Why there is no rename

Three column shapes exist in the schema for historical reasons:

| Shape | Column | Tables |
| --- | --- | --- |
| `flag` | `is_deleted boolean` | appointments, assets, case_requests, clinical_findings, clinical_notes, communications, expenses, inventory_items, patient_consents, patient_notes, phases, procedure_records, production_jobs, quick_captures, shipments, tools, treatment_plan_options, treatment_plans, visits, visual_guides |
| `flag+stamp` | `is_deleted` **authoritative**, `deleted_at` metadata | invoices, journeys, presets, receipts, settings_entities |
| `stamp` | `archived_at timestamptz` | patients, user_archives |
| `archive` | `is_archived boolean` (retention, not deletion) | audit_logs |

Renaming columns would rewrite RLS policies, triggers, generated types and hundreds of
call sites on a live money-bearing database for zero functional gain. Instead the shape is
declared once and every caller goes through the registry.

**`is_deleted` is authoritative on the dual-column tables.** Proof from live data:
invoice `INV-2026-0004` has `is_deleted = true` and `deleted_at = NULL`. Filtering on
`deleted_at` alone would have shown a deleted 177.00 invoice as live.

## The rules

1. **Reads of a soft-deletable table must exclude deleted rows.** Use the table's
   authoritative column, or `aliveOnly(table, builder)` from `src/lib/soft-delete.ts`.
2. **Never filter on `deleted_at`.** It is bookkeeping only.
3. **Writes go through `softDeletePatch(table)` / `restorePatch(table)`** so both columns
   stay consistent going forward.
4. **In-memory checks use `isRowDeleted(table, row)` / `excludeDeleted(table, rows)`** —
   one helper, all tables, tolerant of partially-selected rows.
5. **Legitimate exceptions carry an explicit comment**: `// soft-delete-ok: <reason>`.
   Current exception classes:
   - document-number generators (`INV-…`, `EST-…`) must see deleted rows so a number is
     never reused;
   - archive / restore / data-quality screens (`AdminArchives`, `AdminDataQuality`);
   - cleanup snapshots that must capture everything before purging.

## The lint check

```
node scripts/lint-soft-delete.mjs            # ratchet against scripts/soft-delete.baseline.json
node scripts/lint-soft-delete.mjs --strict    # fail on any violation
node scripts/lint-soft-delete.mjs --json      # machine-readable violation list
node scripts/lint-soft-delete.mjs --update-baseline
```

A site is accepted when the chain contains the authoritative column, calls `aliveOnly()`,
resolves a single known row by id (`.single()` / `.maybeSingle()`), is a write, or carries
the escape comment. The baseline only ever goes down.

## Audit result (2026-08-14)

- **114 list-read sites** audited across all soft-deletable tables.
- **36 were wrong and were fixed.** What each would have done in practice:
  - `presets` (21 sites): the one deleted preset kept appearing in every procedure/fee/tag
    picker, plan preset selector, expense-item selector and the shared-report resolver —
    a deleted catalogue item could be priced onto a live invoice.
  - `invoices` (3 reporting sites: global search, catalogue dependency counts, receipts
    list join): the deleted 177.00 draft invoice and two deleted 120.00 estimates were
    visible/countable. Revenue lists already filtered correctly, so **no revenue figure
    was over-stated** — the exposure was search results and dependency counts.
  - `receipts` (6 sites: receipts list, CRM hub ledger, patient detail, ledger rail):
    zero deleted receipts exist today, so no money figure was wrong; the sites were
    latent — one soft-deleted receipt would have silently inflated collections.
  - `clinical_findings` (2 sites): 5 deleted findings appeared in command-palette search
    and inflated ICD-10 dependency counts.
  - `expenses` (1 site): the one deleted expense inflated preset dependency counts.
- **78 remain**, all on tables that currently hold **zero** deleted rows (patients,
  treatment_plans, phases, communications, case_requests, appointments, assets,
  production_jobs, clinical_notes, procedure_records, settings_entities, tools,
  inventory_items, patient_consents, visual_guides). They are latent, not live defects;
  the baseline freezes the count so no new one can land.

**Answer to "has any report been quietly counting deleted rows":** yes, but only
non-financial ones — catalogue dependency counts, global search and the command palette.
Every money aggregate (billing list, financial dashboard, patient ledger, invoice
reconciliation) already filtered `is_deleted`, which is why the 93-document
reconciliation was and remains correct.
