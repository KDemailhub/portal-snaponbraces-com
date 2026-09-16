# Export everything, clean only the test leftovers, and make access understandable

Nothing is deleted or changed until you approve. Section C is the part you asked to review and edit.

## A. Full export (first)

One run, one ZIP: a CSV per table, a combined `workbook.xlsx`, a README with row counts and the date, plus the storage backup (every uploaded file, with a manifest naming which record it belongs to). Passwords, PINs and tokens stay blank.

Tools already exist on the Exports page; I run both in the same sitting and confirm the file counts match the manifest.

## B. Selective cleanup (only after the export is saved)

What actually remains of the test world today:

| Goes | Count |
|---|---|
| Test project "Test Patient Four (TEST-004)" | 1 — **cannot** be deleted: it holds an issued credit note and a paid invoice, which the money-history rule refuses to unlink. Stays, renamed and archived so it never appears in working lists. |
| Test logins `test.owner@` / `test.accounts@inkd-test.local` | 2 — already stripped of every role and membership, so they grant nothing. Kept only because they own that locked money history. |
| Duplicate circle "Illusion Aligners (lab)" and empty duplicate circles | 3 empty duplicates from the stuck-dialog bug |
| Deleted-but-listed record "Illusion Aligners (clinic)" | 1 already marked deleted; kept as-is |

| Stays | Count |
|---|---|
| Real projects | 27 (1 archived billing shell) |
| Plans / phases | 27 / 27 |
| Invoices | 104 (incl. locked and paid) |
| Organisations | 3 — Snapon Braces, Pan Dental Surgery, Illusion Aligners. **No junk organisations exist**; the two from the stuck dialog were already removed. |
| Records (clinics, doctors, labs, vendor) | 16 |
| Logins | 9 (2 inert test) |

So the cleanup is small: three empty duplicate circles, nothing else. Exact go/stay counts printed again immediately before anything is touched.

## C. Preset role bundles — please review and edit

One choice in the add-person flow pre-fills everything; every box stays editable, and the zero-access refusal still applies (nobody can be saved with no reachable page).

| Bundle | Base role (data reach) | Org role | Can | Explicitly does NOT include |
|---|---|---|---|---|
| **Clinic Coordinator** | coordinator | member | Home, Projects, Plans, Files, Kanban, Appointments, Messages, Invoices, Receipts; create/manage share links; download files; tools | Expenses, Finance, rate cards, CRM settings, Roles & Permissions, delete anything |
| **Treating Doctor** | doctor | member | Home, own Projects, Plans, Clinical notes, Files, Appointments, Messages; share links; download files | Invoices/Receipts editing, Expenses, Finance, Production, Inventory, admin pages |
| **Lab Technician** | lab | member | Home, Production, Jobs, Kanban, Shipments, Inventory, Files, Messages | Clinical notes, Billing of any kind, Finance, CRM, sharing links, admin pages |
| **Accounts** | accounts | member | Home, Invoices, Receipts, Expenses, Finance, rate cards, Contribution ledger, exports | Clinical notes, Production, Files download, share links, Roles & Permissions |
| **Front Desk** | receptionist | member | Home, Appointments, Booking requests, Kiosk check-in, Projects list (read), Messages | Clinical notes, any Billing, Files download, share links, Production |
| **Read-only Observer** | viewer | viewer | Home, Projects (read), Plans (read), Appointments (read) | Any create/edit/delete, Files download, share links, Billing, Production, admin |

Rules of the bundles: a bundle only ever pre-fills switches; it never grants anything the base role's data rules would refuse, and the person's reach over records still comes from their organisation/Circle membership, not the bundle. Bundles are saved rows, so you can rename them or change a switch later and it only affects people added afterwards.

**Say if you want bundles added, removed or renamed, or a switch moved, before I build this.**

## D. Fix the projects only the platform admin can reach

Six real projects are reachable by nobody except the platform administrator:

- Anisa Omary (Empire Dental Clinic)
- Safa Juma, Evergrace Muvara, Priscilla Zengeni ×2 (The Esthetic Zone)
- Fatima Rashid (Elite Dental Clinic)

Cause: those clinics exist as records with a Circle, but no working login is attached to the clinic, so nobody inherits the projects. Fix: attach the responsible clinic/doctor record to a real login (or add that login to the clinic's Circle) — one change at a time, with a before/after access snapshot, and no widening of anyone else's reach. I will list the candidate login per clinic and ask you to confirm each pairing, since it decides who sees patient data.

## E. Making "who sees what" understandable

Three additions, no new access rules:

1. **Access review page** — one table: every person, their role bundle, how many projects they can reach, and why (owner / assigned / Circle). Click a person to see the exact list.
2. **"Who can see this?" on every project** — a small panel on the project page naming each person who can reach it and the reason, plus "nobody but the administrator" as a red warning when true.
3. **Health check card** — standing counts: projects reachable by only the administrator, people with no reachable project, records with no attached login. These are the three ways a record goes quietly invisible.

## Technical notes

- Access decisions keep coming from the one permissions grid; bundles write into it, they are not a second authority.
- Bundle storage: reuse `custom_roles` + `role_permissions` (a bundle is a named custom role plus its route/module switches) and a new nullable `bundle_key` pre-fill on the add-person dialog — no change to `has_permission`.
- Two guards are currently 2 and 9 items above baseline (`lint:soft-delete` 80/78, uncapped queries 249/240) from recent feature work. I fix the offending files back under baseline rather than raise the numbers.
- Sequence: A → B → C → D → E, one access change per turn, live SQL verification and parity snapshots either side of D.
