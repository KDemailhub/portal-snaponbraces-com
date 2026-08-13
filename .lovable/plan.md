# Part J — Identity Backbone: from name-strings to real links

Everything below was verified against live data first. Nothing has been changed.

## J1. The risk, measured

Scale today: 22 projects, 13 entity records, 11 assignments, 13 users.

- `can_access_patient()` compares **exact, case-sensitive, untrimmed strings**. "the esthetic zone" would not match "The Esthetic Zone".
- **1 orphan project** — "Liam Hayes" carries doctor "Dr. Demo" and clinic "Demo Clinic"; neither exists as an entity record. Nobody can reach it by assignment.
- **No duplicate names yet** (none collide case-insensitively) — so we can add the uniqueness rule without cleaning anything first.
- **Cross-type trap**: "Dr. Kavita Kumar" is filed as a *clinic*. A doctor-type assignment with that name silently grants nothing.
- **4 assignments grant zero projects** (Whitestone Dental, Dr. Kavita Kumar, Anand rana, Dharmendrasinh Rana). Those users see an empty app and cannot tell whether that is correct.
- **Identity is triple-split**: the one doctor login matches its entity record *by display name only*; 7 of 8 lab logins likewise. No id ties them.
- **Blast radius: 73 of 317 access policies** run through `can_access_patient`.

What a wrong match means in real life: a rate-card or payout change is not the danger — a mis-linked clinic means Clinic A's staff open Clinic B's patients: names, photos, clinical notes, invoices. One wrong row is a data-protection incident, not a bug.

## J2. The backbone (using your answers)

Decisions applied: a doctor is always a **person**; a doctor may work at **several clinics with different rates**; a **consultant with no login is payable**; a lab is **internal or external, flagged per record**.

1. **Organisation/tenant.** `settings_entities` is the right registry to build on — it already holds doctor/clinic/lab rows with stable ids and is referenced by CRM, presets and expenses. It is *not* a tenant table, so add a minimal `organisations` table with one seeded row and an `org_id` on entities. Cheap now, and it is the only way multi-tenancy is possible later without redoing this work.
2. **Real links on projects.** Add `clinic_id`, `doctor_id`, `lab_id`, `company_id` to `patients` **alongside** the existing name columns. Names stay as the display snapshot and the transition fallback.
3. **One person, one identity.** New `entity_users` table linking an entity record to an auth login (optional, so login-less consultants exist and are payable) plus the role. The entity record — not the login — becomes the thing money and clinical credit attach to.
4. **Doctor works at many clinics.** New `entity_affiliations` table (doctor_id, clinic_id, active dates), which is where per-clinic rates will hang when payouts arrive. No rate columns in this phase.
5. **Lab is both.** Add `is_tenant` / `is_vendor` flags to entity records so an in-house lab and an outsourced lab live in one list.
6. **Access function rewritten** to match on ids first, with a clearly-labelled name-fallback branch that is switched off by a single flag once the review queue is empty.
7. **Uniqueness** enforced on (organisation, entity type, normalised name) so same-name records cannot recur; and a separate rule that an entity's type must match the assignment type using it.

## J3. Backfill — exact match, then your review queue

- Pass 1: link only where the normalised name matches **exactly one** entity of the right type. On today's data that resolves 21 of 22 projects.
- Pass 2: everything else goes into a **review queue screen** — ambiguous, unmatched, or wrong-type. Nothing is guessed. Today that is 1 project (Liam Hayes) and 4 dead assignments.
- Unresolved rows keep working on the name fallback and are listed permanently until you resolve them. The fallback is not removed while the queue is non-empty.
- Reversible: the backfill only writes new id columns, never touches names, and every write is recorded so the whole pass can be undone in one step.

## J4. Blast radius and the diff you asked for

- **Before snapshot**: for every user × every project, record whether access is granted today, using the current function. That is 13 × 22 = 286 verdicts, plus which branch granted it (owner / assignment / role).
- **After snapshot**: same matrix on the new function.
- **The rule**: the two must be identical. Any cell that changes is either a bug or a deliberate fix you sign off on individually.
- Per role, the report also lists: projects visible per user, projects visible to nobody, and users who see nothing.
- **Share, portal and booking links are untouched**: they resolve by token through their own server paths, never through assignments or names. The snapshot includes an unauthenticated check of one link of each type before and after to prove it.

## J5. Propagation — what moves, and what runs on both

| Module | Move | Runs on both during transition |
|---|---|---|
| Projects (patients) | id columns become the source of truth | Yes |
| Assignments | value becomes an entity id, type validated | Yes |
| Access policies (73) | id branch first, name fallback second | Yes, by design |
| Appointments | provider becomes a real doctor link | Yes |
| Case requests | clinic/doctor/lab ids added next to names | Yes |
| Invoices / estimates | client details keep the name snapshot, gain the id | Yes |
| Production jobs / vendor orders | vendor becomes an entity link | Yes |
| CRM | stops re-implementing its own lookup, reads entities | Yes |
| Analytics | groups by id, labels by name | Yes |
| Exports | export both id and name | Yes |
| Share / portal / booking links | no change | N/A |

## F1. Services identified by array position

Partly solved already: services **are** real rows in `case_request_items` (13 rows, stable ids, sort order) and the JSONB copy on the case is a legacy snapshot — 7 older cases exist only as JSONB. Two positional references remain and both get replaced with real ids:
- `case_service_attachments.service_index` (0 rows, so nothing is corrupted yet — the cheapest possible moment to fix it).
- `case_request_items.linked_invoice_line_idx` — an invoice line referenced **by position**. Reorder or delete a line and the link points at the wrong charge. Same fix: stable line ids.
- The 7 legacy-only cases are converted into real item rows through the same review queue.

## F2. `provider_id` on procedures

Verified: all 6 rows carry the **same** value, every value resolves to an auth login, **none** resolves to a doctor record. So the field currently means "the account that typed it in", not "the clinician who performed it". Left as-is, the first payout run pays one admin account for all clinical work. Fix: point it at the doctor **entity record** (which exists with or without a login), add the foreign key, and require a value before a procedure can be marked completed. Historical rows go to the review queue for you to attribute.

## F3. Performed but unbilled

Verified real, not test data: 3 of 6 completed procedures have no invoice, dated June, June and August — nothing auto-bills a procedure and no screen lists the gap. Add a **"Performed but unbilled"** register (per project and global, with age) plus an "add to invoice" action. This is the same list that will later show unpaid consultant work.

## Sequencing

1. Snapshot tool + before-access matrix (read-only, no risk).
2. Organisation, entity flags, links, uniqueness, id columns — structure only, nothing reads them yet.
3. Backfill pass 1 + review queue screen.
4. Access function rewrite behind the fallback, then diff the matrix and sign off.
5. Module propagation (J5 order above).
6. F1 stable ids, F2 provider correction, F3 unbilled register.
7. Turn the name fallback off once the queue is empty.

Payout and rate-card work starts only after step 7.

## Remaining question

How do you want same-name records disambiguated when they do appear — by city, by an internal code you assign, or by refusing the second record outright? I have assumed **refuse the duplicate, and offer "add city to distinguish"**, which is the safest default and reversible.
