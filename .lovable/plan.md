# Worlds & Circles — Feasibility Verdict, then Turn 1

## Verdict: yes, this is doable as written

I checked the plan's numbers against the live database rather than trusting the document. Everything it claims is true right now:

- No `circles`, `circle_members` or `circle_resources` tables exist yet — Turn 1 starts clean.
- `presets` = 940 rows, `notification_templates` = 76, `inventory_items` = 4, `products` = 2, `consent_templates` = 1, `tools` = 1, `kb_documents` = 0. None of them has an `org_id` yet. So the "six of seven are effectively empty, do them first" reasoning holds.
- The access engine (`can_access_patient`), the org role helpers (`org_role_of`, `org_lead_of`) and the parity harness (`access_parity_take`) all exist and work, so Turn 5's safety net is real, not aspirational.
- One correction to the plan's framing: tool access today is already partly handled by an existing `tool_assignments` table and a `can_use_tool` function. Turn 3 should extend those rather than invent a parallel mechanism. That is a simplification, not a problem.

Two honest cautions, neither blocking:

1. **Turn 5 is genuinely the risky one.** It changes the single function that 73 access policies depend on. Additive-only plus a before/after row-level snapshot is the correct guard, and I will not ship anything else in that turn.
2. **Turn 9 (940 presets) is tedious, not dangerous** — the risk is a missed query somewhere, which is why it gets a lint check like the soft-delete one.

Nothing in Turns 1-4 can break existing behaviour, because nothing reads the new tables until Turn 3, and Turn 3 only touches tools and knowledge documents.

---

## Turn 1 — Circle tables only, zero access effect

### What gets built

Three new tables, plus their access rules. Nothing in the app reads them yet — this turn is pure foundation.

```text
circles              one row per Circle, belongs to one World (organisation)
  ├─ circle_members  who is in it: a user, an entity (clinic/lab/company), or a patient
  └─ circle_resources what it can reach: tool, document, product, catalogue item...
```

Rules baked in from the start:

- A Circle always belongs to exactly one World. No floating Circles.
- A person or entity can only be in a given Circle once (enforced by the database, not by the screen).
- Deleting a World deletes its Circles; removing a member never touches their login.
- Only that World's owners/admins and platform admin can see or change its Circles.
- Soft delete follows the project convention already documented (`is_deleted`).

### How I will prove it

- Parity snapshots either side (`pre_turn1` / `post_turn1`). Expected: byte-identical, since no policy reads the new tables.
- A negative test that must fail first: inserting the same member twice must be refused; a non-lead of the World must read zero rows.
- Row counts pasted from live SQL, not from the migration file.

### What you will see in the app

Nothing. That is the intended result of this turn. The first visible screen arrives in Turn 2.

---

## Two decisions I need from you before I write the migration

Both affect later turns, and both are cheap now and awkward later.

**1. Can a patient be a member of a Circle?**

The plan lists `patient` as a member type. In plain terms: a Circle could be used to give a family, or a patient plus their companion, shared sight of their own case. Useful — but it means a Circle can touch clinical data, which sits slightly against the rule "Circle membership never implies clinical access".

- *Option A (my recommendation):* build the column so patients are allowed, but leave patient membership unusable until a later turn that deals with it deliberately. Costs nothing now, keeps the door open.
- *Option B:* no patients at all — Circles are strictly staff, entities and companies.

**2. Who may create and manage a Circle inside a World?**

- *Option A (my recommendation):* the World's owner and admin. A manager can add or remove members of an existing Circle but cannot create or delete Circles.
- *Option B:* owner and admin only, for everything. Simplest, but every membership change then needs an owner.

If you have no preference, say "your call" and I will take Option A on both, note it in the plan, and proceed.

---

## Technical notes

- Migration: three tables in the `public` schema, each with `GRANT` to `authenticated` and `service_role`, RLS enabled, policies keyed on `org_lead_of(auth.uid(), org_id)` with a platform-admin short-circuit via `has_role`.
- `circle_members` gets a composite unique index on `(circle_id, member_type, member_id)`; `circle_resources` on `(circle_id, resource_type, resource_id)`.
- `member_id` stays a plain `uuid` with a `member_type` discriminator rather than three nullable foreign keys, so the same row shape serves users, entities and patients.
- `created_at` / `updated_at` with the existing `update_updated_at_column` trigger.
- No changes to `can_access_patient`, no changes to any existing policy, no client code beyond nothing this turn.
