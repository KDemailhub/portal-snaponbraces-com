# inkd Portal Guardian — Worlds & Circles Development Plan

Grounded in the live schema, verified 14 August 2026. Written to be handed to Lovable as a reference document so the work runs without back-and-forth.

---

## 0. Where the application stands today

**Production ready.** Verified this session: 0 tables without RLS, 0 security-definer functions missing `search_path`, 0 paid invoices unlocked out of 96 documents, 0 reconciliation drift across 94 documents, 29 emails delivered, 2 organisations with 13 memberships, delegation proven by a real non-admin owner signing in, and impersonation live with dual-identity audit logging.

**Already built, and it matters for what follows:**

| Capability | State |
|---|---|
| Worlds (tenancy) | `organisations` + `org_modules`, 22 modules, per-org enablement |
| Org delegation | `org_role_of`, capped escalation, owner/admin/manager/member/viewer |
| Company/Contact | `settings_entities` + `entity_users` with `is_primary` |
| Impersonation | Sessions, dual-identity audit, read-only default |
| Finance scoping | `fee_schedules.org_id`, `org_claim_types` |
| Access engine | `can_access_patient`, **73 policies depend on it** |
| Parity harness | `access_parity_snapshots`, row-level, admin-only |

**The gap, measured:**

| Table | Rows | `org_id`? | Migration weight |
|---|---|---|---|
| `presets` | **940** | no | **Heavy — the only real one** |
| `notification_templates` | 76 | no | Light |
| `inventory_items` | 4 | no | Trivial |
| `products` | 2 | no | Trivial |
| `consent_templates` | 1 | no | Trivial |
| `tools` | 1 | no | Trivial |
| `kb_documents` | 0 | no | Free |

**This is the key finding.** Six of the seven tables are effectively empty. Scoping them is near-free *now* and expensive later. `presets` at 940 rows is the only one carrying real weight — and it should be done last, when the pattern is proven on the easy ones.

---

## 1. Design rules — non-negotiable

1. **`org_id IS NULL` means platform default**, visible to every World. A row with an `org_id` belongs to that World alone. One rule, everywhere.
2. **A World may clone a platform default and edit its copy.** Never edit the shared original.
3. **A Circle may only GRANT, never restrict.** Restriction stays with explicit deny.
4. **Circle membership never implies clinical access.** Same principle as org ownership — DPDP minimum-necessary.
5. **Parity snapshot around anything touching `can_access_patient`.** 73 policies depend on it.
6. **Verify against live SQL, never migration files.** This caught 13 real defects, 4 of which had already been reported complete.
7. **One change per turn** for anything touching money or access.
8. **A test that does not fail before the fix proves nothing.**

---

## 2. The build, turn by turn

Fourteen turns. Each independently shippable, each verified before the next.

### Phase A — Circles foundation (turns 1–4)

**Turn 1 · Circle tables, no access effect**
`circles` (org_id, name, description, kind, is_system), `circle_members` (circle_id, member_type ∈ user/entity/patient, member_id), `circle_resources` (circle_id, resource_type, resource_id). Unique constraints on membership. RLS: readable by the owning org's leads and platform admin.
*Nothing reads it yet. Parity: zero change expected.*

**Turn 2 · Circle admin screen**
Under Workspace Setup, new tab. Create, rename, add/remove members with a two-pane picker (available ← → in circle). Show member counts. No resource assignment yet.
*What to click: create a Circle, add two entities, remove one.*

**Turn 3 · Circle → tools + knowledge access**
The safest possible first real use: non-clinical, non-financial. `tools` and `kb_documents` gain `org_id` (1 and 0 rows — free) and circle-based visibility. A tool assigned to a Circle is reachable by its members.
*Parity: zero change on patient access; tool access newly granted, listed explicitly.*

*Turn 3 — as built.* `org_id` added to both tables as a real reference to
`organisations`; NULL means platform default and stays visible to every World.
`kb_documents.org_scope` (0 rows, 0 readers) was DROPPED in the same migration
rather than left documented-as-retired and alive. `can_use_tool` gained exactly
one extra branch before its final `RETURN false`, joining
`circle_resources.resource_id → tools.id` (the Turn 1 trigger validates that
resource type against `tools.id`, so the key matches) and resolving membership
through the single helper `circle_has_member`, which covers a person listed
directly and a person belonging to a listed entity (Decision 1, Option A). A
resource owned by one World is never granted through another World's Circle.
*Proof recorded: `can_use_tool` returned false for a Circle-granted tool before
the change and true after; parity `pre_turn3`/`post_turn3` byte-identical
(permission 199/1152, project 48/352).*

**Turn 4 · Auto-Circle from entity**
When a clinic/lab/company entity is created, optionally auto-create a matching Circle, as old portal does. Adding a person to the entity adds them to the Circle. Retroactive backfill button for existing entities.
*This is what replaces manual assignment — the source of the four dead assignments in live data.*

### Phase B — the risky one (turn 5)

**Turn 5 · Circle branch in `can_access_patient` — ADDITIVE ONLY**
A Circle may grant project access. The branch may only ever turn false into true.
*Mandatory: pre/post parity snapshot, row-level. Every changed cell named and intended. If any cell flips true→false, stop and revert.*
*This is the single highest-risk change in the plan. It gets its own turn, its own approval, and nothing else ships alongside it.*

### Phase C — content scoping, easy first (turns 6–9)

**Turn 6 · `org_id` on the trivial tables**
`products` (2), `consent_templates` (1), `inventory_items` (4). All existing rows → platform default (`NULL`) or the platform org, decided per table. Read paths swept. The pattern is established here where a mistake costs nothing.

**Turn 7 · `org_id` on `notification_templates`** (76 rows)
Per-World email wording. Existing 76 become platform defaults. A World clones what it wants to change.

**Turn 8 · Per-World currency and fee overrides**
`organisations.default_currency`. Catalogue prices resolve: World override → platform default. Existing invoices never re-priced — rate resolution stays keyed on document date.

**Turn 9 · `org_id` on `presets` — the heavy one**
940 rows. All become platform defaults. A World may clone and edit. Read paths swept table by table. *This is the one that needs the full soft-delete-style audit: every query site, a lint check, and a count of how many were wrong.*

### Phase D — the Store and messaging (turns 10–12)

**Turn 10 · Circle → catalogue visibility**
A clinic sees only what its Circle permits, at its World's prices, in its World's currency.

**Turn 11 · Store request flow**
Clinic requests items → lands as a draft estimate or case request in your queue. Reuses the existing pipeline with two filters added.

**Turn 12 · Audiences from Circles → bulk messaging**
A Circle becomes a messaging audience. Reuses the notification path already proven, including the login-less recipient fallback.

### Phase E — polish (turns 13–14)

**Turn 13 · Profile switching for multi-World users**
A doctor working at two clinics switches context. Touches the auth session — treat with care.

**Turn 14 · Interaction consistency**
The remaining items from the coherence plan: chip audit (interactive vs informational), slide-over rule, FloatingLayer host, progressive help hints.

---

## 3. Realistic estimate

**14 turns minimum, 18–20 realistically** — allowing for one corrective turn per phase, which has been the actual rate in this project.

**Turns 1–5 deliver the core value.** If budget is short, stop after turn 5: you have Circles working, assignment automated, and the manual-assignment problem solved. Turns 6–9 are repetitive rather than difficult. Turns 10–14 are enhancement.

---

## 4. Standing prompt header

Paste this at the top of each session:

```
Reference: docs/worlds-circles-plan.md, current turn N.

RULES:
1. Verify against live SQL, never migration files. Paste query output.
2. One change per turn. Nothing else ships alongside.
3. Parity snapshot before/after anything touching access.
4. org_id IS NULL = platform default, visible to all Worlds. One rule.
5. A Circle may only GRANT, never restrict.
6. Circle membership never implies clinical access.
7. A test that does not fail before the fix proves nothing.
8. Decide presentational matters yourself; stop only for business decisions.

After each turn: what completed, what skipped, what I click to confirm,
what signals failure, and ONE line on what remains.
```

---

## 5. Known residuals, carried forward

- Six unattributed `procedure_records` — blocks promoting the contribution engine from shadow to live
- Nine open identity review items
- 179 storage objects not covered by backup
- Point-in-time recovery unconfirmed
- 11 legacy `@dummy.local` accounts
- `emit_event` client call sites to migrate to server emission
- Appointment reminders need a scheduler
- DPDP compliance not started — consent, erasure, retention, privacy notice; HIPAA framing still present and legally wrong for India
- Duplicate People-tab row where a person holds both org and entity membership

---

## 6. Amendments agreed 15 August 2026 (before Turn 1)

**Decision 1 — patients as Circle members: build the column, keep it disabled.**
The rule "Circle membership never implies clinical access" guards what a Circle may
GRANT to *staff*, not who may be a member. A patient seeing their own case is
something they are already entitled to, so it breaks no rule. `member_type` therefore
accepts `patient`, but a validation trigger refuses such rows until a later turn
enables patient-facing Circles deliberately.

**Decision 2 — who manages a Circle.** Owner and admin of the World create, rename
and delete Circles. A manager may add and remove members of an existing Circle but
may not create or delete one. Platform admin passes everywhere.

**Turn 3 simplification — extend, do not duplicate.** Tool access already runs through
`tool_assignments` and `can_use_tool`. Turn 3 extends those rather than adding a
parallel Circle-only path. Rationale: this project has already paid to remove two
duplicate mechanisms (`profiles_public` / `public_profiles`, and two `updated_at`
trigger functions).

**Polymorphic references get triggers instead of foreign keys.** `circle_members.member_id`
and `circle_resources.resource_id` are validated on insert and update against the table
implied by their type, and `circle_integrity_report()` surfaces any row whose target is
deleted later, in Admin → Data Quality. Reason: `procedure_records.provider_id` and
`entity_users.entity_id` both pointed at the wrong table in the past, silently.

### Turn 1 — completed and verified

- `circles`, `circle_members`, `circle_resources` created, with grants, RLS, unique
  constraints, validation triggers, and `circle_integrity_report()`.
- Parity `pre_turn1` vs `post_turn1`: 1504 rows, 247 granted, **zero differing rows
  in either direction**.
- `circle_turn1_selftest()` — 8 of 8 pass, each one failing-first by construction:
  valid member accepted, duplicate refused, invalid `member_id` refused, invalid
  `resource_id` refused, patient membership refused, non-lead reads zero rows,
  orphan report clean, throwaway test data removed.
- Nothing in the application reads these tables yet. First visible screen is Turn 2.
