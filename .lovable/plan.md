# Export everything, then a selective clean-up (no full reset)

## What the live database actually says

I checked before writing this. Some of it differs from what you remembered.

- **35 projects**, not 4. 8 are the labelled test ones (`Test Patient One–Eight`,
  `TEST-001`…`TEST-008`). 27 are real, incl. 4 under Dr. Apeksha Anand and 14 under
  Pan Dental Surgery.
- **You are right about the dependency.** Projects carry real links to the
  clinic/doctor/lab records (`doctor_id`, `clinic_id`, `lab_id`). Those links are
  set to "empty" if the record is deleted — so the project survives but silently
  loses who it belongs to. And who may open a project comes from a person being
  attached to one of those records, or from a Circle. Delete the people, records
  and Circles and **every project becomes unopenable, including for you.**
  Plans hang off phases which hang off projects; procedures and appointments link
  to projects. So "delete everything, keep projects" leaves 35 orphans nobody can
  reach and nobody can re-link reliably, because the only clue left would be a
  name typed years ago.
- **The junk organisations you named are already gone.** There are only 5
  organisations: Snapon Braces, Pan Dental Surgery, Illusion Aligners, and 2
  labelled ZZ TEST. `dasfcasdfcasdf`, `jhnkijshdnf`, `DUMMY organisation` do not
  exist any more. What *is* junk: 2 probe Circles (`Browser Check Circle`,
  `probe-1786783687953`) and one already-deleted duplicate `Illusion Aligners`
  clinic record.
- **69 of the 108 invoices are not attached to any project** — they are the
  legacy Pan Dental billing history keyed by name only. Nothing dangling or
  broken, but it means invoices are *not* safe to treat as "delete with the
  projects". They should stay: real money history, and 67 are paid and locked.
- **Storage holds 236 files, ~316 MB** (case-files 228, tools 5, product images 2,
  portal photo 1) — not 189. All of it is covered by the existing storage backup.

## Part 1 — the export (build this first, delete nothing)

Admin → Backup & Restore already produces a database ZIP (one JSON file per table,
plus checksums) and a separate storage-file backup. What it does not produce is
what you asked for: spreadsheets. I will add, on the same page:

**"Spreadsheet export (CSV + Excel)"** — one click produces a ZIP containing:

- `csv/<table>.csv` — one file per dataset, headers from the real column names.
- `workbook.xlsx` — the same data, one sheet per dataset, so you can read it all
  in one file. Sheets are named after the dataset and frozen at the header row.
- `README.md` — every file, its row count, the date and time, and a plain-language
  line saying what that dataset is.

Datasets covered (all of your list): projects, phases, plans, plan options, plan
sections, clinical notes, findings, procedures, case requests, appointments,
invoices, receipts, credit notes (they live in invoices, flagged), credit lots,
expenses, vendor orders, presets and catalogue (products, variants, categories),
inventory items and transactions, fee schedules and lines, settlement terms,
organisations, entity records, people with their roles, assignments, Circles and
memberships, consents, and an assets manifest.

Then, in the same sitting, run the existing **Storage backup (files)** into a
folder next to the ZIP, as the docs prescribe — the two are only useful as a pair.

I will run the export myself once and check the row counts against live SQL before
handing it to you.

## Part 1b — making the export re-importable (and where that is honest)

You asked that the export be good enough to put data back in bulk. Here is the
straight answer, because a promise of "import anything" is where new errors come
from.

**Already the true restore path:** the existing backup ZIP. It restores every
dataset in dependency order, in one transaction, with checksums and a dry run.
Spreadsheets cannot beat that, because a spreadsheet loses the internal ids that
hold plans to projects and receipts to invoices.

**So the spreadsheets get two jobs, and I will label them in the README:**

1. *Round-trippable sheets* — you may edit these and load them back:
   - presets and catalogue (products, categories, variants, price fields)
   - inventory items
   - fee schedules and their lines, settlement terms
   - clinic / doctor / lab / company / vendor records
   - projects (new ones, matched by their label)
   - people: name, email, role, organisation role, attached record, Circles

   Every one of these sheets carries its `id` column. On load, a row with a known
   `id` updates that row; a row with a blank `id` creates a new one. Nothing is
   ever deleted by an import.

2. *Read-only sheets* — money and clinical history: invoices, receipts, credit
   notes, credit lots, expenses, procedures, findings, notes, consents, appointments,
   assets manifest. These export but do not import, because paid documents are
   locked by design and re-inserting them would break numbering and history. If you
   ever need them back, that is what the backup ZIP restore is for.

**One thing no export can carry: passwords.** People's logins live in the sign-in
system, not in these tables. So the people sheet re-creates the *person, role,
permissions, organisation and attachments* — and each person gets an invite to set
their own password. That is safer than any file could be.

**How the loader works** (one screen, same page as the export): pick the ZIP or a
single CSV → it tells you, per sheet, how many rows will be created, how many
updated, and every row it cannot place and why → you approve → it writes through
the same guarded paths the app already uses, so roles, permissions and access rules
apply exactly as if you had typed each row. Nothing bypasses them.


## Part 2 — the selective clean-up (proposed, nothing runs without your yes)

Instead of a reset, remove only what is deliberately labelled or provably junk.
Exact counts, from live SQL:

**Would be REMOVED**

| What | Count |
| --- | --- |
| Test logins (`*.inkd-test.local`) | 14 |
| Test projects (`Test Patient …`, TEST-001–008) | 8 |
| Their phases / plans / invoices / receipts | 1 / 1 / 2 / 1 |
| ZZ TEST organisations | 2 |
| ZZ TEST records (clinic, doctor, lab) | 3 |
| ZZ TEST Circles + probe Circles | 4 + 2 |
| Deleted duplicate `Illusion Aligners` clinic record | 1 |

**Would REMAIN untouched**

| What | Count |
| --- | --- |
| Real projects | 27 |
| Phases / plans / plan sections | 27 / 27 / ~146 |
| Clinical notes, findings, procedures | 2 / 21 / 8 |
| Invoices (incl. 67 paid, locked) | 106 |
| Receipts / expenses / credit lots | 85 / 3 / 3 |
| Real people with logins | 7 |
| Real organisations / records / Circles | 3 / 15 / 15 |
| Presets, inventory, fee schedules | 940 / 8 / 1 |
| Stored files | 236 (~316 MB) |

**Invoices: keep them.** They are real billing history, most are paid and locked,
and two thirds are not tied to a project at all — deleting them would destroy
history without simplifying anything. Keeping them creates no problem for a fresh
access layer, because who may *see* an invoice is decided by the person's role and
attachments, not by anything stored on the invoice.

**Then rebuild access, not data.** With the noise gone I will show you the 7 real
people: role, organisation, which record they are attached to, how many projects
they can see (the one shared definition), and every Circle they are in. You fix
what is wrong from that page; nothing is deleted and recreated.

## Open decision for you

Four projects look like leftovers but are **not** labelled test data, so I have
left them in the "remain" column: `Sample` (Sample Case), `John Does`,
`Liam Hayes` (DEMO-P04), `Anisa Omary`. Say if any should go.

## Order of work

1. Build the spreadsheet export, run it, verify counts. **No deletions.**
2. Build the loader for the round-trippable sheets, tested by exporting presets and
   catalogue and loading them straight back with zero changes and zero surprises.
3. You download the ZIP + run the storage backup.
4. I re-print the removal list from live SQL (it may shift by a row or two).
5. You approve; I remove the test world and junk in one guarded pass, children
   before parents, with a history entry, then re-print the counts.
6. Access review of the 7 real people.

Roughly 4 turns: export, loader, verification pass, then the clean-up.

## Technical notes

- Export runs in the browser off admin-only reads; CSV via the existing
  `src/lib/csv.ts` helpers, Excel via the already-bundled `xlsx`, ZIP via the same
  path as the storage backup card. No new tables, no schema change.
- Import reuses `parseCsvRecords` and goes through existing services and server
  functions (catalogue, entities, patients, provisioning) — no direct table writes,
  so RLS and permissions apply unchanged. Existing `BulkImportDialog` for projects
  writes to `patients` directly and will be routed through the same path so one
  import behaves identically everywhere.
- Removal uses the existing `test-world` remove function for anything it owns and
  plain scoped deletes for the rest, children first, inside one transaction so a
  failure removes nothing.
- Access parity is snapshotted before and after the removal; test-world rows are
  expected to disappear, and **no other cell may move**.
- Roadmap gets two entries: "Spreadsheet export + bulk loader" and "Selective
  test-world clean-up".

