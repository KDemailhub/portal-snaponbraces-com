# Vendors as First-Class Parties + External Messaging Assessment

Plan only — no code this turn. Two questions answered from live SQL and code, then a proposed scope.

## Question 1 — How does a vendor exist today?

**Answer: it doesn't. The plumbing exists; the party does not.**

Live evidence:

- `settings_entities` holds 6 clinics, 8 doctors, 2 labs. Zero vendors, zero companies. `is_vendor` is false on every row and referenced by no application code — it is a dead column.
- `vendor_orders` has **0 rows**. No outsource has ever been executed. Its `vendor_entity_id` FK → `settings_entities(id)` already exists structurally.
- `OutsourceDialog` offers a pick list filtered to `entity_type IN ('vendor','lab','supplier')`. Since no `vendor`/`supplier` rows exist, the picker shows only the 2 labs. The **free-text vendor name is required**; the entity link is optional. So the UI trains users to type names, not link records.
- `approve_device_lot_production` stores the free-text `vendor_name`, logs a communication of type `vendor_email`, and sets the order status to `email_sent` — **without enqueueing any email**. The status is aspirational; nothing is sent.
- There is **no way to create a vendor**: Workspace Setup → Records has tabs for doctor / clinic / lab / company only.
- Assignment plumbing excludes vendors: `ASSIGNMENT_TYPES` in both `AssignmentEditorDialog` and `ProvisionMemberDialog` is `['clinic','lab','company','doctor']`; the `sync_user_assignment_identity` trigger auto-resolves only those four types; the `validate_user_assignment_entity` trigger type-checks only those four.

What already works type-agnostically (verified in live function bodies):

- `ensure_entity_circle` — creates a Circle for any entity type; a vendor would get one automatically.
- `can_read_entity` — the tenant-scoping predicate never mentions type; a vendor is scoped correctly with zero changes.
- CRM Hub loads all `settings_entities` rows regardless of type — a vendor appears under existing scoping.
- CirclesTab member picker has no type filter — vendors are pickable.
- `v_vendor_performance` groups by `vendor_entity_id`/`vendor_name` — ready for linked orders.

### Recommended smallest change: `'vendor'` as a fifth entity type

Not the `is_vendor` flag (dead, and a lab that is also a vendor is a modelling trap), not a parallel system. One new value in the existing registry. There is no CHECK constraint on `entity_type`, so no constraint migration is needed.

Scope (one turn):

1. **Records tab**: add a Vendors tab in `Settings.tsx` (same form as other types).
2. **Assignments**: add `'vendor'` to `ASSIGNMENT_TYPES` in both dialogs and to the type lists in `sync_user_assignment_identity` and `validate_user_assignment_entity` (trigger bodies updated in one migration, parity snapshot before/after).
3. **OutsourceDialog**: require picking a vendor/lab entity; keep the name as a snapshot for the message body. Free-text-only path removed for new orders.
4. **Vendor Performance**: no change — already keyed on the FK.
5. **Expense path**: no change — `vendor_orders.expense_id` already links an outsourced order to an expense; `expenses.vendor_name` stays a display snapshot.

Verification: parity snapshots around the trigger migration; create one test vendor, confirm it gets a Circle, appears in CRM for the right logins only, is assignable, and can be linked from an outsource request. No backfill needed (0 vendor_orders).

## Question 2 — External messaging

**Answer: your understanding is correct. Nothing exists for composed outbound messaging.**

- Internal messaging works: `communications` table, global hub + plan-scoped chat, direct messages. (The direct-message `type: 'external'` is a misnomer — recipients are internal user IDs.)
- Outbound composed mail: **none**. The only `enqueue_email` callers are the auth email hook and the transactional/system notification path. The `vendor_email` communication type and `email_sent` order status are log entries — no message leaves the system. A vendor today never receives anything.
- What exists that external mail would reuse: the managed email queue, `suppressed_emails`, `email_unsubscribe_tokens`, unsubscribe pages — the DPDP hooks are already stood up for system mail.

### Minimum path (when the time comes, in the email-configured workspace)

Compose on an entity record → server function → suppression check → `enqueue_email` to the entity's contact email → a `communications` row (`related_type='entity'`, `related_id=<entity>`, direction outbound) → thread rendered on the CRM entity detail. That is the whole spine.

But external mail touches consent basis, unsubscribe enforcement, retention, and purpose limitation — it belongs inside the DPDP work block, not bolted on here. Recommend: **defer to the DPDP turn in the original workspace**, designed there as one item with the consent model.

## Proposed sequence

1. **This turn**: plan only (this document).
2. **Next turn (this workspace)**: Vendor fifth-type change above — one migration + three UI edits, parity-verified.
3. **Later (original workspace)**: external messaging as part of the DPDP block, after the email domain is reconfigured.

## Technical details

- Migration touches exactly two trigger functions (`sync_user_assignment_identity`, `validate_user_assignment_entity`) — adding `'vendor'` to existing `IN (...)` lists. No table changes, no constraint changes, no RLS changes.
- Parity: `access_parity_take` before/after the migration; expected byte-identical (access predicates untouched).
- UI files: `src/pages/Settings.tsx`, `src/components/organisations/AssignmentEditorDialog.tsx`, `src/components/organisations/ProvisionMemberDialog.tsx`, `src/components/lots/OutsourceDialog.tsx`.
- Dead column note: `is_vendor` stays untouched; removing it is a separate cleanup decision.
- Email: not attempted in this workspace, per standing instruction.
