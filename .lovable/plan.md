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

## E. Making people, roles, circles and organisations simple

Today the same outcome is reachable from nine screens (two add-person paths, a change-role dialog, an org-role dialog, an assignment editor, a per-person exceptions grid, a role grid, a read-only matrix, a Circles tab). Nothing is broken — it is just spread out, so no single screen answers "what does this person actually have, and why?".

Proposal — one console, four plain questions. No new access rules, no new authority; every existing dialog stays as the editor behind the scenes.

1. **People list becomes the front door.** One table: person, organisation, bundle, projects they can reach, status. Filters for "can see nothing", "no bundle", "no record attached". Add Person is one button, one flow.
2. **One person page, four questions** — replacing the dialog hunt:
   - Who are they? (name, login, organisation, org role)
   - What can they do? (bundle + the switches it turned on, editable inline)
   - What can they see? (projects count, and the reason: owner / assignment / Circle)
   - Where do they belong? (records and Circles, with add/remove)
   Each block has one Edit that opens the existing guarded dialog, and a one-line explanation of what that choice changes.
3. **Plain-language everywhere a choice is made.** "Bundle decides what they can do. Record and Circle decide what they can see." shown at the point of choosing, with a live preview of the result before saving.
4. **A single access review page** (admin): every person against the things that matter — bundle, pages they can open, share links, downloads, projects visible — one screen, exportable, with a search box. This replaces reading the big grid to answer everyday questions; the grid stays for fine-tuning.
5. **"Who can see this?" on every project** — names each person who can reach it and why, and warns in red when the answer is "only the administrator".
6. **Health card** — standing counts of the three silent failures: projects only the administrator can reach, people who can see nothing, records with no login attached. Each row links to the fix.

What this does not do: it does not remove the advanced grid, the Circles tab or the org pages — they stay reachable from an Advanced row, within two clicks, so nothing you rely on disappears. Risk is low because none of it changes who may do what; if a number looks wrong on these pages it is showing you an existing setup problem, not creating one.


## Technical notes

- Access decisions keep coming from the one permissions grid; bundles write into it, they are not a second authority.
- Bundle storage: reuse `custom_roles` + `role_permissions` (a bundle is a named custom role plus its route/module switches) and a new nullable `bundle_key` pre-fill on the add-person dialog — no change to `has_permission`.
- Two guards are currently 2 and 9 items above baseline (`lint:soft-delete` 80/78, uncapped queries 249/240) from recent feature work. I fix the offending files back under baseline rather than raise the numbers.
- Sequence: A → B → C → D → E, one access change per turn, live SQL verification and parity snapshots either side of D.
