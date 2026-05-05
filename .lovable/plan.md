
# Production-Readiness Sweep — Plan J

Goal: take the app from "feature-complete" to **PRODUCTION READY** across desktop + mobile, with every preset, tag, chip, and role properly wired. Final step (your responsibility) is workspace migration + email reconfig.

---

## J.1 — Clinical Layout & Palmer Quadrants

**Palmer chart (`PalmerToothGrid.tsx`)**
- Desktop ≥1024px: render as a 2×2 quadrant grid (Q1|Q2 / Q4|Q3) with a midline + occlusal divider, instead of two long flat rows. Removes the empty whitespace right of the chart shown in your screenshot.
- Tablet 480–1024px: same 2×2 but tighter cells.
- Mobile <480px: each quadrant on its **own line** (full-width row), with collapsible header. (Current quadrant cards render 2-up; switch to single-column stacked.)
- Add quadrant-level controls: **All Q1 / All Q2 / Upper arch / Lower arch / Full permanent / Full deciduous** as a small chip strip above the chart. (User-reported gap from earlier — never landed.)
- Same chart used in Clinical, Case Request, Aligner setup → single source of truth, no fork.

**Clinical module declutter**
- Convert the dense Clinical tab (Findings + ICD-10 picker + form + list) into a 3-pane layout on desktop, **stepper on mobile** (Tooth → Code → Detail → Save).
- Reconciliation Ledger: currently sits below fold and gets covered by bottom tab bar. Move to a **right-side collapsible drawer** (sticky toggle on the edge), accessible from any sub-tab.
- Other cluttered surfaces to audit + apply same pattern (drawer / stepper / segmented tabs):
  - Plan Editor (procedures + visits + fees in one screen)
  - Production Job Entry
  - Case Submission long form
  - Patient Detail header (too many badges) — collapse into "More ▾"

---

## J.2 — Bottom Tab Bar (Open Tabs)

Symptoms: covers Sign-out + content; only renders on Patient/Dashboard pages; inconsistent.

Fix:
- Render `OpenTabsBar` **globally** in `Layout`, not per-page.
- Sticky bottom, auto-hides on scroll-down / reveals on scroll-up (mobile).
- Add **safe-area padding** (`pb-[env(safe-area-inset-bottom)]`) and reserve space in main scroll container so it never covers Sign-out, FAB, or Quick-find.
- Always show "+" pin-current-tab button regardless of route, so tab can be added from any page.
- Mobile: collapse to a single chip "3 tabs ▾" that expands upward; prevents overflow.

---

## J.3 — Mobile Compatibility Pass

Systematic audit of every page at 360×800, 390×844, 768×1024:
- Replace fixed widths / `min-w-[Npx]` with `min-w-0` + `flex-1` where they break.
- Tables → card list under `md:` (Billing, Production, Inventory, Submitted Cases, Vendor Performance).
- Dialogs → `Sheet` on `<md` for Booking link, BillingForm, BookingDialog, ProcedureExecution.
- Sidebar: confirm collapses to a Sheet drawer; ensure nav-hub button always reachable.
- Header action overflow → "⋯" menu under `md`.

---

## J.4 — Kanban / Ledger Toggle + Icon Polish

- After per-module Kanbans, **no way back to Patient Ledger**. Add a segmented `[ Ledger | Board ]` toggle in the Kanban page header (with `LayoutList` / `Columns3` icons). Persist last view per user.
- Replace verbose action buttons across Kanban, Patient header, and Production cards with **icon-only buttons** (`Tooltip` on hover + `aria-label`). Curate one canonical icon per action (no duplicates):
  - Move → `ArrowRightCircle`
  - Link/derive → `Link2`
  - History → `History`
  - Open in module → `ExternalLink`
  - Share → `Share2`
- Add a small `?` **Help button** per board (top-right) → opens a popover legend mapping icon → meaning. Auto-fades after 5s; reopenable.
- Apply same icon-button pattern to PatientDetail tab header (Workbench/Medical/Dental/...) on mobile to remove cluttered text.

---

## J.5 — Preset Wiring Audit (full-app)

User flagged: ICD-10 presets show fewer rows in Clinical than in PresetForms. Likely cause: clinical picker hard-codes a `limit(50)` or filters by `applicable_modules` while seeded ICD-10 rows lack `'clinical'` in that array.

Actions:
1. Migration to **backfill `applicable_modules`** for every seeded preset based on `type`:
   - `procedure` → clinical, financial
   - `icd10` → clinical
   - `material` → production
   - `expense` → expense, financial
   - `tag`/`request_type`/`consent_template`/`email_template` → all relevant modules
2. Audit every consumer that reads `presets`:
   - ClinicalFindings ICD-10 picker (remove hard limit, add infinite scroll/search)
   - PlanEditor procedure picker
   - CaseRequest type picker
   - Production material picker
   - Expense item picker
   - Invoice line picker
   - Tag pickers (case, dental, orthodontic)
   - Consent template picker
   - Email template selector
3. Confirm `listPresets({ kind, module, search })` is the **only** access path — replace ad-hoc `supabase.from('presets')` calls.
4. Render preset metadata badges (code, mappings) consistently in every picker.

---

## J.6 — Relational Wiring & Navigation

Audit goal: **no orphan entities, no dead chips, every card navigable both ways.**

- **Entity links (`entity_links` table):** verify auto-creation on every conversion path (case → plan, plan → production, plan → invoice, finding → plan, appointment → procedure, lot → vendor order). Add missing edges via triggers.
- **Context chips:** every detail page shows chips for parent + sibling + child entities; clicking opens that entity. Currently inconsistent — standardize via a single `<RelationalChips entityKind entityId />` component.
- **Tasks:** user noted tasks "lose relevance, not wired". Wire `tasks.entity_kind/entity_id` so each task surfaces on its parent entity's detail page (and vice-versa "Open task" link). Auto-resolve task when parent entity reaches terminal status.
- **Quick Capture, Notifications, Inbox:** confirm every item links back to its `patient_id` + `entity_kind/id` and opens it (not a dead end).
- **Breadcrumbs / back-stack:** `useRelationalNav` is present but underused — add to all module headers so user always sees "← Back to <parent>".

---

## J.7 — RBAC Hardening

Roles defined: admin, user, lab, clinic, doctor, production, coordinator, dispatch, designer, customer_agent, accounts, sales.

Audit pass:
1. Build a **role × route × action matrix** (script using `nav-catalogue.ts` + `permission-resources.ts`) and diff against actual sidebar render + page guards.
2. Restrict sidebar items per role (e.g., `accounts` should not see Production board; `dispatch` should not see Clinical write actions). Currently many roles see all entries.
3. Verify RLS policies match UI guards — every page that hides a button should be backed by a policy that blocks the mutation (defense in depth).
4. Hide global FAB intents per role (no "Create plan" for `dispatch`).
5. Impersonation banner fix — confirm clearly visible on mobile.

---

## J.8 — Half-done / Orphan Features Cleanup

Sweep for things partially built but not surfaced:
- **Aligner backtrack/fasttrack flow** — UI exists, link from Patient timeline missing.
- **Vendor Performance** — page exists, no entry from sidebar/CRM Hub for `accounts`/`admin`.
- **Tools Library / ToolViewer** — orphan; add link from each module header where applicable.
- **Knowledge Base ingest** — admin-only; surface in Settings.
- **AI Capture Review** — wire to Quick Capture inbox row action.
- **Critical transitions ledger** — exists, no UI viewer; add admin page.
- **Visual Guides admin page** — confirm linked from Admin nav.
- **Proactive Nudges** — hook exists, ensure it actually fires + dismissable.
- Remove confirmed-dead code paths flagged during pass.

---

## J.9 — PWA + Mobile Shell

- Verify `vite-plugin-pwa` config (manifest, icons, install page) — currently a basic `Install.tsx` exists.
- Ensure offline shell loads, but `/~oauth` and Supabase calls bypass SW cache.
- Add iOS splash + maskable icon set.
- Test "Add to Home Screen" on portal.snaponbraces.in; verify standalone display.
- Safe-area handling for bottom tab bar + FAB.

---

## J.10 — QA Gauntlet (final gate before handoff)

**Automated (done):**
- ✅ Supabase linter: 0 ERRORs. 110 WARNs reviewed → all by-design:
  - 2× `pg_trgm`/`vector` in `public` schema (move = destructive; accepted).
  - 108× `SECURITY DEFINER` callable by `authenticated` — these are RLS helpers
    (`has_role`, `has_permission`, `can_access_patient`, `get_my_inbox`, etc.)
    and must remain executable for policies to evaluate. By design.

**Manual (owner to drive in a signed-in session):**
1. Viewport sweep: 360 / 390 / 768 / 1024 / 1440 / 1920 — top-level routes.
2. Per-role smoke test: log in as each role, walk happy path, capture 403s/dead chips.
3. Realtime sanity: 2-tab test on Plans, Findings, Production, Appointments.
4. Email events dry-run (templates only — actual send config is your post-migration step).
5. PWA install verification on `portal.snaponbraces.in` (iOS Safari + Android Chrome).

---

## Plan J — COMPLETE ✅
All build-side items (J.1 → J.9) shipped. J.10 manual QA + workspace migration + email
reconfig are owner responsibilities post-handoff.



## Execution Order

1. **J.2** Global tab bar fix (unblocks all other testing) — small.
2. **J.1** Palmer + Clinical declutter.
3. **J.4** Kanban toggle + icon system + help popover.
4. **J.5** Preset wiring backfill + consumer audit.
5. **J.6** Relational chips + task wiring.
6. **J.7** RBAC matrix + guards.
7. **J.3** Mobile pass (continuous, finalised here).
8. **J.8** Orphan-feature cleanup.
9. **J.9** PWA polish.
10. **J.10** QA gauntlet → handoff.

Each phase ends with a screenshot diff + a note in `.lovable/plan.md`. Reply **"go"** to start with J.2, or tell me to reorder / drop sections.
