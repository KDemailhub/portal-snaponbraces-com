# Clean start: one workbook in, one workbook out

Two facts I confirmed first, because they shape everything:

- **This copy's database is completely empty.** No people, records, organisations, projects, catalogue, inventory — and, importantly, **the permissions grid itself has zero rows**. Right now only the platform administrator can do anything; every other role would see nothing, because the grid that decides access has nothing in it.
- **I can read the original app's code, but not its data.** So I cannot list your real projects and people from here. The real-data list has to be produced by the original app's own export, or typed into the workbook below.

You chose: curated rebuild from spreadsheets, `inkd-catalog-CLEAN.xlsx` as master, no financial history, inventory with consumption recipes.

## Step 1 — The gaps in what you uploaded

`inkd-catalog-CLEAN.xlsx` is genuinely clean: I checked every sheet, zero duplicate keys. Compared with `clinical-catalog.xlsx` (44 duplicated work orders, 22 duplicated plan presets, 18 duplicated request types) it is clearly the better master.

What is missing or nearly empty in it, and what I will pre-fill for your review:

| Sheet | In your file | What I will propose |
|---|---|---|
| Expense_Items | empty | ~20 standard clinic/lab expense heads (rent, salaries, courier, lab outsourcing, consumables, utilities, marketing, equipment service, software) |
| Tags | 1 | ~14 working tags (urgent, VIP, rework, insurance, follow-up needed, aligner, implant, paediatric, awaiting payment…) |
| Consent_Templates | 1 | 6 templates (extraction, implant, orthodontic/aligner, root canal, anaesthesia, photo/media use) |
| Procedure_BOM | empty | consumption recipes — see Step 2 |
| Taxes / Discounts / Fees | 8 / 11 / 9 | reviewed for completeness against Indian GST practice; anything I add is flagged so you can delete it |

The clinical lexicon CSV you uploaded (283 spoken-variant terms) has nowhere to go today — nothing imports it. I will add a **Lexicon** sheet to the same workbook so it loads with everything else.

## Step 2 — Inventory and consumption recipes

Items and stock are already supported. The missing half is "what gets used up when work is done". I will propose a recipe per procedure/work order, for example:

```text
Aligner set        → aligner sheet x14, model resin 80g, attachment kit x1, pouch x1
Crown (single)     → impression material 30g, die stone 150g, temp material x1
Retainer           → retainer sheet x1, model resin 60g, case x1
Implant guide      → guide resin 40g, sleeve x1
Extraction         → anaesthetic x1, gauze x2, suture x1 (as applicable)
```

You review quantities and delete whatever does not apply. Once loaded, completing a job or procedure deducts stock automatically — the app already has that behaviour; it just has no recipes to act on.

**Layman note on risk:** recipes only *reduce* stock. If a quantity is wrong, your stock number drifts — nothing is billed wrong, nothing is lost. Easy to correct later.

## Step 3 — The people, organisations and access workbook (new)

Today the workbook round-trip covers only the catalogue. I will extend it with the human side, so it becomes one file for everything:

| New sheet | What you fill | Import creates |
|---|---|---|
| Organisations | name, kind (clinic / lab / company / vendor / practice), city, GST | the organisation and its automatic Circle |
| Records | name, type (Doctor / Clinic / Lab / Vendor / Contact), email, phone, belongs to which organisation | the record, plus a lightweight contact if email-only |
| People (logins) | name, email, role bundle, organisation, "can they invite others" | the login invitation and the role |
| Role_Bundles | bundle name, what it can see and do | rows in the permissions grid |
| Permissions_Grid | page/feature × role × level (none / view / full) | the grid that decides everything |
| Circles | circle name, organisation, which records and people are members | Circle membership (shared access) |
| Assignments | person × what they can reach (clinic, doctor, organisation, project) | direct reachability |
| Projects | project name, patient details, doctor record, clinic record, organisation | the projects themselves |
| Lexicon | term, spoken variants | voice/AI recognition terms |

Your `inkd-roles-and-setup-TEMPLATE.xlsx` is a good written explanation but not machine-readable. I will fold its 12 role bundles and 5 record kinds into the importable **Role_Bundles** and **Records** sheets so your intent survives.

Every sheet keeps the same two control columns already used today: `__id` (blank = new) and `__delete` (put `x` to remove). That is what makes it a genuine **round trip** — export, edit in Excel, re-upload, and it updates rather than duplicates. Matching is by code or name, case-insensitive, so re-uploading the same file twice cannot create a second copy.

**Before anything is written**, upload shows a preview: *will create X, will update Y, will delete Z, N rows blocked and why*. Nothing is saved until you press Apply.

## Step 4 — Seed the permissions grid, then verify

The grid is empty, so I will seed it from the role definitions the app already ships with (13 roles), then walk it: for each role, check what pages open, what menus appear, and confirm links, share links, direct messages, Shop, Tools, downloads and Files all obey the same grid — no hardcoded role checks left anywhere. I will report the walk as a table, per role.

## Step 5 — Direct messages and the count badges

- **Recipient badge** — the picker already shows a badge (Vendor / Record / Doctor / Platform administrator / contact). I will make the same badge show in the sent thread and in the thread list, with the email address shown when the recipient has no login.
- **Email confirmation** — I will send one real labelled test message with an attachment to an email-only record and show you the delivery result. Sending needs `secure.snaponbraces.com` verified in this workspace; until then it will queue rather than deliver, and I will say so plainly instead of reporting success.
- **Badge de-duplication** — today Messages, Notifications and Inbox each count separately and the same item can be counted twice. I will define each badge once: Messages = unread conversations only; Notifications = unread alerts, excluding anything already counted as a message; Inbox = things needing an action from *you*. Then verify no item appears in two badges.

## What you get, in order

1. One workbook, pre-filled with the CLEAN catalogue plus my proposed additions (expenses, tags, consents, recipes, lexicon) and the new people/organisation/access sheets — every row I add is marked as a suggestion.
2. You edit it, rename and remap freely, delete what you do not want, re-upload.
3. Preview, then Apply. Then the role walk and badge/messaging verification.
4. From then on: **Admin → Catalogs → Download** gives you the same workbook back with live data, for bulk edits at any time.

## Technical notes

- Extends the existing `CATALOG_REGISTRY` in `src/lib/catalog-xlsx.ts` (sheet → table → key column → validators) rather than building a second importer; new registry entries for `organisations`, `settings_entities`, `entity_users`, `circles`/`circle_members`, `user_assignments`, `permissions`/`role_permissions`, `custom_roles`, `patients`, `kb_lexicon`.
- Login creation stays invite-based; no passwords ever travel in a spreadsheet.
- Import runs through an authenticated server function with an admin check, in a transaction per sheet, with a dry-run mode reusing the existing preview pattern in `AdminExports.tsx`.
- No schema changes expected; if one is needed it will be a migration, shown to you first.
- Financial tables stay untouched and empty, per your choice.
