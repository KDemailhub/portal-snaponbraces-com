
# Plan — Cloud cost cut + cross-module categories, inventory, and reporting

This plan has three independent tracks. You can approve all or pick. Nothing here changes clinical visuals or breaks existing flows — it adds structure, removes waste, and surfaces analytics.

---

## Track A — Reduce cloud usage (no feature impact)

### What's actually burning credits (measured, not guessed)

I checked the live database. The hot spots are **not** big tables (your largest is `presets` at 815 rows). They are **chatty repeated calls**:

| # | Source | Calls measured | Why it's expensive | Plain example |
|---|---|---|---|---|
| 1 | Email-queue cron poll | **292,316** | Runs every few seconds whether or not mail is queued | Like checking the mailbox every 5 seconds even when nobody sent anything |
| 2 | `notifications` polling | 2,632 | Each open tab refetches; no realtime push used | 10 users × tab open all day = thousands of identical fetches |
| 3 | `presets` full table fetch | 104 calls, no `LIMIT`, no module filter | Every dropdown grabs all 815 rows | Loading the whole catalogue to show 12 procedures |
| 4 | `treatment_plans` with all sections + remarks | 243 calls, 9ms each | Nested LATERAL joins on every open | Re-fetching the whole plan tree even to show a title |
| 5 | Realtime channels left subscribed | n/a (code audit) | Each open channel costs steady bytes/min | Like leaving 10 phone lines open even when nobody's talking |

### Fixes (ranked by ROI)

**A1. Slow the email cron from every-few-seconds to once per minute** (or use NOTIFY trigger). Saves the single largest cost item by ~95%. Zero user impact — emails still leave within 60s.

**A2. Add a 5-minute client cache + module filter to all preset dropdowns.** `presets` is loaded everywhere; we'll cache by module key (`clinical`, `lab`, `expense`…) and stop refetching on every render. Saves ~80% of preset egress.

**A3. Switch `/notifications` and the bell from polling to realtime + invalidate-on-event.** One channel per user instead of repeated polls.

**A4. Trim the treatment-plan fetch.** Lists pull `{id,title,status,updated_at}` only; full tree only on open. Cuts row width ~10×.

**A5. Channel hygiene audit.** Make sure every `supabase.channel(...)` has a matching `removeChannel` on unmount. The `lint-uncapped-queries.mjs` guardrail already exists for `.select()` — I'll add a sibling lint for unbounded realtime subscriptions.

**A6. Optional — collapse duplicate dashboard counters into one RPC.** Right now several widgets each run their own count query; one `dashboard_counts()` RPC returns them as one row.

**Expected outcome:** 60–80% drop in database egress and request count, no visible change to the app.

---

## Track B — Categorise every preset type (2-level: Category → Subcategory)

Today only clinical presets have `specialty_group`. Everything else (`fee`, `item`, `service`, `work_order`, `expense`, `tax`, `discount`, `request_type`, `plan_preset`) has no consistent taxonomy, so analytics can't slice by "type of lab work" or "kind of expense".

### Schema (one small migration)

`presets` already has `category` and `subcategory` columns — they're just under-used. We will:

1. Define a canonical taxonomy per preset `type` (below).
2. Backfill `category` / `subcategory` from existing names where possible (script with a preview/approve step).
3. Add a `presets_category_idx` for fast group-by.
4. Add an admin UI in **Settings → Presets** to edit category/subcategory inline and see uncategorised rows.

### Proposed taxonomies (Category → Subcategory)

- **Lab service / work_order** → Crown & Bridge {PFM, Zirconia, EMax, Full-cast} · Removable {Complete denture, Partial, Flexi} · Orthodontic {Aligner, Retainer, Expander} · Implant {Abutment, Surgical guide, Hybrid} · Repair · Diagnostic {Model, Wax-up}
- **Clinical fee / procedure** → keep existing specialty groups (Restorative, Endo, Perio, Prostho, Ortho, Surgical, Preventive, Diagnostic)
- **Item / inventory** → Consumables {Burs, Impression, PPE, Cement} · Materials {Alloy, Ceramic, Resin, Wax} · Lab supplies · Equipment parts
- **Expense** → Rent · Utilities · Salaries · Marketing · Travel · Lab outsourcing · Software · Other
- **Tax / discount** → by jurisdiction or scheme (GST-IN, Senior, Insurance, Staff)
- **Request type** → Consult · Adjustment · Re-make · Warranty · Emergency

Admin can edit these in Settings; defaults seed on migration.

---

## Track C — Inventory + production wiring + reports

### C1. Bill-of-materials (BOM) on presets
Add a tiny child table `preset_boms (preset_id, item_preset_id, qty, unit)`. Admin sets "1 PFM crown consumes: 1g alloy + 1 impression tray + …".

### C2. Auto-decrement triggers
- When a `production_jobs.status` flips to `completed` → decrement matching `inventory_items` per the parent service's BOM.
- When a `procedure_records.status` flips to `done` → same for clinical consumables.
- Every movement writes an `inventory_transactions` row (table already exists) with reason `production_consume` / `procedure_consume`.

### C3. Reorder points + vendor link
- `inventory_items.reorder_point` (already exists) — add a daily job that opens a "Low stock" notification and pre-fills a `vendor_orders` draft.

### C4. Four new report views (built on the existing report builder)

1. **Financial by category** — revenue, cost, margin grouped by `presets.category` / `subcategory`, sliceable by doctor/clinic/date.
2. **Lab/production throughput** — jobs by `job_type` × stage × SLA met/missed, vendor on-time %.
3. **Inventory & consumption** — stock value, slow movers (>90 days no movement), consumption per procedure category.
4. **Clinical mix** — findings vs procedures by specialty, funnel: finding → planned → done.

All four reuse `src/lib/report-spec.ts` allowlist (just register the new entities + columns), so they're AI-safe and bounded.

---

## Cross-module wiring checklist (production-ready)

For every change above I will also:
- Update `Settings → Presets` UI to expose `category`/`subcategory` editors and a "Show uncategorised" filter.
- Make every preset picker (`PlanEditor`, `CaseSubmission`, `ExpensesList`, `ProductionJobEntry`, `BillingList`, `Inventory`) pass a `module` filter so dropdowns only show relevant rows (also reduces egress — overlaps with A2).
- Verify RLS + GRANTs on the new `preset_boms` table.
- Add the new report registrations to the AI report schema so natural-language queries work.
- Update `docs/wiring-report.md` with the new categories + report list.

---

## Out of scope (call out so nothing is assumed)

- Will not touch clinical chart visuals or color logic (Pass-7 is final).
- Will not change auth, billing rules, or RLS architecture.
- Will not add a 3rd category level (you chose 2-level).
- Will not auto-fix every uncategorised preset — admin reviews the suggestions.

---

## Suggested order if you want to phase it

1. **Track A1 + A2** first — biggest cost cut, zero risk, ships in one pass.
2. **Track B** migration + admin UI.
3. **Track C1–C3** inventory wiring.
4. **Track C4** reports last (depends on B + C being in place).

---

## One thing I'd like to confirm before building

The cron in A1 is the single biggest line item. Two options, equally safe:
- **Slow the poll** to 60s (simple, ~95% reduction).
- **Trigger-driven** — pg trigger calls `net.http_post` only when a new row lands in the queue (closer to ~99% reduction, slightly more code).

If you have no preference, I'll go with the trigger-driven approach because it scales better as email volume grows.
