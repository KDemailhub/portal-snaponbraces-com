# Same name, two things — making the difference visible

## Your question, answered first

Nothing breaks. A record (a clinic, lab, company, vendor — the thing work is booked to) and an
organisation (a tenant that has its own people and logins) are stored separately, and neither
blocks the other from using the same name. So "Illusion Aligners" can exist as a record with one
person attached, and later as an organisation with five people in it, and both keep working.

The real problem is the one you named: on screen they look identical. Today the only help is the
warning that appears while you type a name that already exists. Once created, the two objects are
indistinguishable in lists, search, pickers and chips — which is exactly how the four Illusion
Aligners objects happened.

## What I would build

### 1. One label, everywhere (the "adjoining tab" you described)

A small kind tag that always sits next to a name, in one fixed style, wherever a name appears:
lists, search results, pickers, chips, dialog titles, page headers.

```text
Illusion Aligners  [Lab]              a work location, work is booked here
Illusion Aligners  [Organisation]     a tenant, has its own people and logins
Shivani Ghoglale   [Person]           a login
Kavita Kumar       [Circle]           a group that grants visibility
```

Same tag, same colour rules, same position — so after a day nobody has to think about it. Records
also keep their type word (Clinic / Lab / Company / Vendor) so a lab is never mistaken for a clinic.

### 2. Tie the pair together instead of letting them drift

When an organisation and a record are genuinely the same real-world business, they should say so.
I would add an explicit "this record belongs to this organisation" link, offered at two moments:

- while creating, right inside the existing name warning: "There is already a Lab called this —
  is this the same business? Link them." One click, no duplicate.
- afterwards, from either page, so the existing pairs can be joined.

Once linked, both pages show the other, and search shows one result with two tags rather than two
confusing rows.

### 3. "Give this record a login"

The follow-up from last turn, now concrete: a button on any record page that creates a person and
attaches them to that record, with the record pre-filled and locked. Same zero-project warning as
the guided flow. Plus a "People who can see this" list on the record page, so it is obvious who
already has a login here before anyone adds another.

### 4. C2 — the guided flow (still open)

The chooser exists; the walk-through after it does not. What is missing:

- a stepper that names the object in plain words at each step and ends with a
  "here is what will be created" summary before anything is saved
- the parked state offered as a choice ("this record has no cases yet — attach anyway, or wait")
  instead of a silent refusal or a silent success
- a per-person access summary at the end: how many projects they will actually see
- a reconciliation panel listing look-alike pairs and unlinked records, so cleanup is visible
  work rather than something only found by accident

## Visual hierarchy — yes, sorted

It was applied: the shared building blocks (page header, section, content card, card actions, data
row, field states, notices, reference chips, collapsible sections) are in place and there is a
reference page at Admin > Design System. The kind tag in item 1 becomes part of the reference chip,
so it inherits that work rather than adding a parallel style.

## Everything still pending, in the order I would do it

1. This turn's items: kind tag, record/organisation link, "give this record a login"
2. C2 guided flow (the four gaps above)
3. Backend security-warning triage (pre-existing, 192 warnings)
4. Email: direct-message notifications, external-user delivery, magic-link sign-in — all held for
   the workspace where the sending domain is configured. Nothing email-related is built here.

## Technical notes

- No unique constraint spans `organisations.name` and `settings_entities.entity_name`; collision is
  cosmetic, not structural. Existing read-only check: `src/lib/name-collision.ts`.
- Kind tag lands inside `src/components/ui/ref-chip.tsx` plus a small shared `objectKind` helper, so
  lists/pickers/search inherit it without per-page edits.
- Record/organisation pairing needs one nullable `org_id` on `settings_entities` (or the existing
  affiliation bridge), with grants and policies in the same migration, and a parity snapshot before
  and after because it touches an access-adjacent table. One access change per turn holds.
- "Give this record a login" reuses the guarded provisioning path; no new attach path is created.
