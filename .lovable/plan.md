# Part A findings, then Part B and Part C build

## A1 — Why message content does not load

Direct messages are saved with **no thread id** (`related_id` is empty in every direct row I checked, including the "PeOT Riona" message that holds the mega.nz link).

The conversation list does not use the stored id. It invents one from the subject and the date, e.g. `direct-PeOT Riona-2026-09-07`, purely so the list can group rows.

When you click the conversation, the message pane asks for messages **whose stored thread id equals that invented value**. No row has it, so the pane gets zero rows and prints "No messages yet."

- List preview: reads the row itself, so the text shows.
- Detail pane: filters on `related_type = 'direct'` and `related_id = <invented key>` → always empty.

So it is not a permission error and not a lost message: the two screens key on different things. The message row exists, unchanged.

## A2 — Failures rendered as emptiness (sweep)

Confirmed instances, highest consequence first:

| Where | What fails | What you see today | What you should see |
| --- | --- | --- | --- |
| Aligner treatments list | active treatments read | "no active treatments" | could not load, with retry |
| Aligner schedule/changes | schedule read | empty schedule | could not load |
| Plans list for linking | plans read | empty picker | could not load |
| Lot financials for a project | totals/margins read | zero money | could not load |
| Patient invoices in financial view | invoices read | "no invoices" | could not load |
| Device/all lots tracker | lots read | empty tracker | could not load |
| Production jobs by assignee | jobs read | "no work assigned" | could not load |
| Visit workspace procedures | procedures read | no procedures this visit | could not load |
| Visit workspace invoices | invoices read | no invoices | could not load |
| User dashboard projects | projects read | empty dashboard | could not load |
| User dashboard case requests | requests read | "no cases assigned" | could not load |
| User dashboard phases | phases read | project looks phase-less | could not load |
| Quick capture gallery | captures read | empty gallery | could not load |
| Credit notes list | credit notes read | none returned | could not load |
| Clinical finding auto-link | link write | saved, link silently lost | warning that linking failed |

## A3 — List and detail disagreeing

| Where | Risk | Note |
| --- | --- | --- |
| Direct messages | **confirmed break (A1)** | invented id vs stored empty id |
| User dashboard case requests | high | list capped at 50; older active cases vanish from the list but open fine by link |
| User dashboard plans | medium | list filtered through phases; a plan on a removed phase disappears from the list |
| Estimates | medium | list capped at 300 and filters removed rows; detail has no such filter |
| Receipts/invoices list | medium | list built from a broad search; detail reads the row directly |
| Aligner treatments | low | list is deliberately active-only |
| Submitted cases | low | list filters in memory; detail reads the row |

## A4 — Direct messages and email

Composing a direct message **only writes the in-app row**. It does not create a notification and does not queue any email. Nobody is told.

By contrast, an @mention inside a conversation does raise a notification, and that path can send email when email is switched on.

To make direct messages notify, either option is small work on top of the existing notification path:

- **Every direct message emails**: notify each recipient at send time. Simple, immediate, noisy for back-and-forth threads.
- **Only when still unread after a window**: hold the message, and email if the recipient has not opened it within the chosen delay. Quieter, needs a scheduled sweep.

Your choice; nothing built, and nothing email-related will be built in this workspace.

## A5 — The four Illusion Aligners objects

Live counts for the organisation `Illusion Aligners`: 0 people, 0 projects, 0 rate cards, 0 settlement terms, 0 tools, 0 knowledge documents, 0 invoices, 2 records attached, 2 empty Circles, 1 parked invite.

Live counts for the records: the Lab record has 0 projects. The Vendor record has 0 vendor orders.

Your instinct is right with one correction: the Vendor record has no history behind it either, so "leave it if it belongs to real history" resolves to "it does not" — but it is also harmless, and it is the record Shivani's contact details actually sit on. Keep it unless you want a single Illusion Aligners record.

Safe order:

1. Cancel the parked invite for Shivani (it is the only thing pointing at the organisation).
2. Keep the Lab record and her Lab assignment. That is what will show her work once cases exist.
3. Remove (or archive) the organisation. With 0 people and 0 dependents this is safe: the removal check counts people, records, Circles, projects, invoices, money and content, and all are zero or removable-empty. Its 2 empty Circles go with it.
4. Leave the deleted Clinic record alone — it is already removed and referenced by nothing.
5. Decide separately whether to keep both the Lab record and the Vendor record, or fold contact details onto one.

Removing an organisation with 0 members is safe here, and the app already refuses the removal if anything real hangs off it.

## A6 — Why finalise failed

The exact recorded reason on Shivani's invite:

> Refusing to complete provisioning for shivani@illusionaligners.com: it would grant access to 0 projects

The rule is: a person is not finished unless they would actually see something. Her Lab record `Illusion Aligners` has no cases under it, so the count was 0 and the finish step refused. That is why she went to a parked "created with no access yet" state, and why the second attempt — external user attached directly to the Lab record — appeared to work: it skipped the finish check.

So it never failed for a technical reason. It failed a deliberate rule that was never explained on screen.

## A7 — The two structural questions

1. **Does creating an organisation require a matching record?** No. An organisation is created on its own, with its module set and optionally an owner. No clinic/lab/doctor/vendor record is created with it. That is exactly how you ended up with an organisation and a separate Lab record of the same name.
2. **Can a record later become an organisation without duplicating?** Not today. There is no promote path: a record and an organisation are separate rows with separate ids, and the only way to get both is to create both. A promote step would need to attach the existing record to the new organisation rather than copy it.

Both answers will be written into the docs and shown at the moment of creation.

---

# Part B — the blocking bugs

### B1 Message thread reads
- Key direct conversations on something real. Group by the stored subject plus participants, and have the detail pane query the same rows the list grouped, instead of an invented id.
- Backfill nothing destructive: existing rows keep their content; the read path stops asking for an id that was never written.
- New direct messages get a stable thread id at send time so future threads key on one value everywhere.
- Failed reads say "Couldn't load this conversation — retry", never "No messages yet". Empty and broken become two different screens.

### B2 Pickers
- Recipient picker closes on selection, on click-away, and when focus moves to Subject or Message; no re-focusing the search after picking.
- Message body always visible and focusable; the list never overlaps it.
- Send stays disabled until subject, at least one recipient and body/attachment are present.
- Then audit every other dialog with a search-and-pick control for the same shape and fix any that repeat it.

### B3 Failure-vs-empty
Fix the A2 list in order: money and clinical first (lot financials, invoices, procedures, production work, aligner schedule), then dashboards and galleries. Each place gets a real failure state with retry, and keeps its genuine empty state separate.

---

# Part C — workspace structure

### C1 Guardrail at creation
- First question, before any form: "What are you setting up?"
  - a business that will sign in and manage its own people → organisation
  - a lab, clinic, doctor or vendor you send work to → record (the common case, marked as such)
- Name check across every object type in every organisation before creating. If the name exists, warn in plain words — "A Lab record named 'Illusion Aligners' already exists. Use that instead?" — with a button to use it. Warn, never refuse.
- Show the A7 answers inline: creating an organisation does not create a record, and a record cannot be promoted later without help.

### C2 The rest of the workspace work
- Guided stepper that stays visible while working inside an organisation.
- Explicit naming of each object: login, organisation membership, record assignment, Circle.
- Before-save summary: what will be created, whether a login is made, which record is assigned, projects visible now, and that a Circle grants shared tools/documents only.
- Parked state gets explicit choices instead of a dead end: add a case under this record, point the assignment at a record that has cases, keep parked without a login, or cancel.
- Per-person access summary on every row, with the two-state zero-access wording already agreed.
- Reconciliation panel listing look-alike objects across types and organisations, read-only, with safe guided actions only.

### C3 Write/read parity
Walk every role as that role and prove each can read what it may write — starting with the two known cases (Circle managers, organisation-owner record creation). Parity snapshot before and after; the check must be able to fail.

---

## Standing rules honoured
- One change per turn for access or money.
- Parity snapshot around anything access-related.
- Verified against live data, not migration files.
- Each check reports the mechanism that made it pass, not just the outcome.
