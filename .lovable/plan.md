# Clean start: one workbook in, one workbook out

Two facts I confirmed first, because they shape everything:

- **This copy's database is completely empty.** No people, records, organisations, projects, catalogue, inventory — and **the permissions grid itself has zero rows**. Right now only the platform administrator can do anything; every other role would see nothing, because the grid that decides access has nothing in it.
- **I can read the original app's code, but not its data.** So the real-data list has to come from the original app's own export, or be typed into the workbook below.

You chose: curated rebuild from spreadsheets, `inkd-catalog-CLEAN.xlsx` as master, no financial history, inventory with consumption recipes.

## Step 1 — The gaps in what you uploaded

`inkd-catalog-CLEAN.xlsx` is genuinely clean: zero duplicate keys in every sheet. `clinical-catalog.xlsx` has 44 duplicated work orders, 22 duplicated plan presets and 18 duplicated request types, so CLEAN is the right master.

What is missing or nearly empty, and what I will pre-fill for your review:

| Sheet | In your file | What I will propose |
|---|---|---|
| Expense_Items | empty | ~20 standard clinic/lab expense heads (rent, salaries, courier, lab outsourcing, consumables, utilities, marketing, equipment service, software) |
| Tags | 1 | ~14 working tags (urgent, VIP, rework, insurance, follow-up, aligner, implant, paediatric, awaiting payment…) |
| Consent_Templates | 1 | 6 templates (extraction, implant, orthodontic/aligner, root canal, anaesthesia, photo/media use) |
| Procedure_BOM | empty | consumption recipes — Step 2 |
| Taxes / Discounts / Fees | 8 / 11 / 9 | reviewed against Indian GST practice; anything I add is marked as a suggestion |

Your clinical lexicon CSV (283 spoken-variant terms) has nowhere to go today. I will add a **Lexicon** sheet so it loads with everything else.

## Step 2 — Inventory, consumption and stock-take reconciliation

**Your question, answered.** You understood it correctly, and your worry is the right one. A recipe is an *estimate* of what a job consumes. When a job completes, the app deducts the recipe quantity. If your real usage differs, the on-screen stock drifts away from what is on the shelf. So the recipe alone is not enough — the plan adds the second half:

- **Stock take (physical count).** You enter what you actually counted. The app shows *expected vs counted*, the difference, and whether it is over- or under-consumption. You confirm, and it posts a single correction entry with the reason — so the history says "adjusted after count", not a silent overwrite.
- **Variance report.** Per item and per period: how much was consumed by recipes, how much by manual entries, and how much the counts corrected. A recipe that is consistently off shows up here, and you can fix the recipe once instead of correcting stock every week.
- **Nothing financial is affected.** Recipes never touch invoices or prices; they only move stock numbers.

Proposed recipes for your review (you edit quantities, delete what does not apply):

```text
Aligner set        → aligner sheet x14, model resin 80g, attachment kit x1, pouch x1
Crown (single)     → impression material 30g, die stone 150g, temp material x1
Retainer           → retainer sheet x1, model resin 60g, case x1
Implant guide      → guide resin 40g, sleeve x1
Extraction         → anaesthetic x1, gauze x2, suture x1
```

**Live search** is missing on the Use / Restock item pickers, as you noted. I will fix it there and complete the same sweep everywhere a list is picked (recipients, projects, doctors, records, organisations, catalogue items, inventory items, vendors, assignees) using the shared searchable picker the app already has — the `lint-searchable-select` guard exists and its baseline will be driven to zero.

## Step 3 — The people, organisations and access workbook (new)

The workbook round-trip covers only the catalogue today. I will extend it with the human side:

| New sheet | What you fill | Import creates |
|---|---|---|
| Organisations | name, kind (clinic / lab / company / vendor / practice), city, GST | the organisation and its automatic Circle |
| Records | name, type (Doctor / Clinic / Lab / Vendor / Contact), email, phone, organisation | the record, plus a lightweight contact if email-only |
| People (logins) | name, email, role bundle, organisation, may-invite | the invitation and the role |
| Role_Bundles | bundle name, what it can see and do | rows in the permissions grid |
| Permissions_Grid | page/feature × role × level (none / view / full) | the grid that decides everything |
| Circles | circle name, organisation, member records and people | shared access |
| Assignments | person × what they can reach | direct reachability |
| Projects | project name, patient details, doctor record, clinic record, organisation | the projects |
| Lexicon | term, spoken variants | voice/AI recognition terms |

Your `inkd-roles-and-setup-TEMPLATE.xlsx` is a written explanation, not machine-readable; its 12 role bundles and 5 record kinds fold into the importable sheets.

Every sheet keeps the two control columns already in use: `__id` (blank = new) and `__delete` (`x` = remove). Matching is by code or name, case-insensitive, so re-uploading the same file twice cannot create a second copy. Upload always shows a preview — *will create X, update Y, delete Z, N rows blocked and why* — and nothing is saved until you press Apply.

## Step 4 — Seed the permissions grid, then walk every role

Seed the grid from the 13 role definitions the app ships with, then walk it role by role and confirm pages, menus, links, share links, direct messages, Shop, Tools, downloads and Files all obey the same grid, with no leftover hardcoded role checks. Reported as a per-role table.

## Step 5 — Notifications, Messages and Inbox: no item in two places

Today each badge counts independently, so the same thing can appear in two or three places. I will define each surface once:

| Surface | Contains | Badge counts |
|---|---|---|
| Messages | conversations with people/records only | unread conversations (one per thread, not per line) |
| Notifications | system alerts about things that happened | unread alerts, **excluding** anything already shown as a message |
| Inbox | only things needing an action **from you** — approvals, overdue items, unanswered requests | open actions, **excluding** items already counted above |

Then verify with a real check: every open item is listed, and no item appears in two badges. I will also list what feeds each surface so nothing quietly disappears.

**Direct messages** — the recipient badge (Vendor / Record / Doctor / Administrator / contact) already shows in the picker; I will show the same badge in the sent thread and the thread list, with the email address shown when the recipient has no login. Then send one real labelled test with an attachment to an email-only address. Delivery needs `secure.snaponbraces.com` verified in this workspace; until then it queues, and I will say so rather than claim success.

## Step 6 — Cross-module wiring and render sweep

A single pass over every module you listed, checking two things each: does it **open and render** for the roles allowed, and are its **links to other modules** present and live. Covered: Dashboard, Command Centre, Projects, Kanban, Workspace/Network, Clinical, Plans, Appointments, Kiosk, Assets, Messages, Inbox, Notifications, Inventory, Production, Dispatch, Vendor, CRM, Orders/Estimates, Shop, Finance, Logs, Archives, Knowledge Base, Catalogue, Tools, Users/Roles/Permissions, Workspace Setup, and every shareable link type (plan, phase, journey/companion, report, booking, shop price list, capture, reply). Result is a table: module, renders, links out, links in, anything broken — and I fix what the sweep finds.

## What you get, in order

1. One workbook: CLEAN catalogue + my proposed additions + the new people/organisation/access sheets, every suggested row marked.
2. You edit, rename, remap, delete, re-upload.
3. Preview → Apply. Then the role walk, badge de-duplication, live-search sweep and the render/wiring sweep.
4. From then on, **Admin → Catalogs → Download** returns the same workbook with live data, for bulk edits any time.

## Technical notes

- Extends `CATALOG_REGISTRY` in `src/lib/catalog-xlsx.ts` (sheet → table → key → validators) rather than adding a second importer; new entries for `organisations`, `settings_entities`, `entity_users`, `circles`/`circle_members`, `user_assignments`, `permissions`/`role_permissions`, `custom_roles`, `patients`, `kb_lexicon`.
- Stock take posts `inventory_transactions` rows of a `count_adjustment` kind with expected/counted/variance and reason, so the ledger stays append-only.
- Badge de-duplication centralises the three counts in `useNavCounts`, with the exclusion rules expressed once and covered by a test.
- Login creation stays invite-based; no passwords in a spreadsheet. Import runs through an admin-checked server function, per-sheet transaction, dry-run first.
- Financial tables stay untouched and empty, per your choice. Any schema change is a migration shown to you first.
