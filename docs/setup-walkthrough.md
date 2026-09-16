# Snapon Braces — Setup Walkthrough
### Creating organisations, records, people and Circles, and what each one changes

Written in plain language. Every step says **what you click**, **why it exists**,
**what it changes for the person on the other side**, and **what goes wrong if you skip it**.

---

## 0. The one idea that makes all of this simple

The app answers two separate questions about every person, and it never mixes them up:

| Question | What decides it | Where you set it |
|---|---|---|
| **What can they DO?** (which pages, which buttons, can they download, can they share) | Their role in the permissions grid | Admin → Roles & Permissions |
| **What can they SEE?** (which projects/patients) | The records attached to them, and the Circles they belong to | The person's page, and Circles |

A role never widens what somebody sees. Attaching a record never widens what
somebody can do. If you remember only one thing, remember this — it is the answer
to almost every "why can't they see it" question.

**Why it was built this way:** visibility is *worked out*, not maintained by hand.
The moment you create a new project under a clinic, everybody attached to that
clinic can see it — nobody has to remember to share it. The price of that
convenience is that a setup can look finished while one link is missing, which is
why the app now shows you the result (see §6).

---

## 1. Do it in this order

Setting up out of order is the most common cause of a person signing in to an
empty app.

```text
1. Organisation   (the business the work belongs to)
        ↓
2. Records        (the clinics, doctors, labs, companies, vendors you work with)
        ↓
3. People         (logins — attached to a record)
        ↓
4. Roles          (what each person can do)
        ↓
5. Circles        (only when a whole team must share the same view)
        ↓
6. Check          (the app tells you what each person can actually reach)
```

---

## 2. Step 1 — Create the organisation

**Where:** Workspace Setup → Organisations → **Add organisation**

**What to enter**
- **Name** — the business name as you'd write it on an invoice.
- **Kind** — clinic, lab or company. This is only a label for *the business itself*;
  it does not restrict which roles you can hand out later.
- **Owner** — the person who runs it.

**What it changes**
- Everything else lives inside an organisation: people, records, Circles, numbering
  for invoices and receipts, branding on printed documents and emails.
- An **owner** can invite their own staff and manage their own organisation, but
  cannot make anybody a platform administrator — that request parks for your approval.
- You can switch whole **modules** off per organisation (Finance, Production, Shop…).
  A module you never touch stays on, so adding a new feature later never silently
  disappears for an existing organisation. Settings and page access can never be
  switched off wholesale, so you can always get back in.

**If you skip it:** there is nowhere to put records and Circles, and printed
documents fall back to default branding.

---

## 3. Step 2 — Create the records

**Where:** Workspace Setup → Records → **Add record** (the same list also appears in Catalogue → Records)

A **record** is a name work is booked to. Five kinds:

| Kind | Use it for | Typical purpose |
|---|---|---|
| **Clinic** | A practice you receive work from or work at | Projects are booked to it |
| **Doctor** | An individual dentist or specialist | The treating/referring doctor on a project |
| **Lab** | An in-house or outside lab | Production and dispatch |
| **Company** | A corporate account or group | Billing and reporting |
| **Vendor** | A supplier | Purchase orders, inventory restocking |

**What to enter:** name, kind, contact person, email, phone, city/state, GST number
if you bill them. Email matters — it is what direct messages and share links go to
for people who have no login.

**Why records exist separately from logins:** most names in a dental business never
sign in. A referring doctor, a supplier, a corporate account — they all need to
appear on projects, invoices and orders without a password. Records let you run the
whole business first and hand out logins only where somebody actually needs one.

**The rule that matters:** every project should point at a **record**, not a
typed-in name. A typed name that has no record behind it looks fine on screen but
grants nobody any visibility — and it will be listed under "Things that quietly
hide work" in System Health.

**If you skip it:** you can still create a person, but they will see zero projects,
because there is nothing to attach them to.

---

## 4. Step 3 — Create the person (login)

**Where:** Workspace Setup → People → **Add person**

1. **Name and email.** An invitation is emailed; they set their own password.
   You never type or see anybody's password — you cannot, by design.
2. **Global role** — what they can do everywhere. Choose from: admin, coordinator,
   receptionist, customer agent, accounts, sales, production, dispatch, designer,
   doctor, clinic, lab, user, patient.
   *The kind of record you attach does not limit the roles offered.* A person at a
   clinic can be given the accounts role; a lab contact can be a coordinator.
3. **Organisation role** — owner, admin, manager, member or viewer. This is
   authority *inside that organisation*, and it can never exceed the global role.
   A viewer can look and work but cannot change other people's access.
4. **Attach a record** — the clinic, doctor, lab or company whose work they should
   see. **This is the step that gives them anything to look at.** You can set an
   expiry date for temporary staff or locums.
5. **Read the preview before saving.** The dialog tells you how many projects they
   will be able to open. If it says zero, the save is refused with an explanation,
   rather than creating somebody who signs in to a blank app and quietly assumes
   the system is broken.

**What the person experiences**
- An email invitation → they set a password → they land on a home screen that only
  shows what their role allows.
- Pages their role does not allow are not merely locked — they are **absent from
  the menu**, and empty menu groups disappear entirely. That is deliberate: a menu
  full of doors that refuse to open feels broken.

**Two-factor / password:** the person controls their own. You can re-send an
invitation and you can revoke access; you cannot read a password.

---

## 5. Step 4 — Roles and permissions

**Where:** Admin → Roles & Permissions

- **This grid is the single source of truth.** Which pages open, which modules
  appear, whether somebody can create share links, download files, or use Tools —
  all of it is here, nowhere else.
- A cell is **module + action** (for example "invoicing → approve"). Some cells have
  finer sub-items: invoice, estimate, credit note, receipt, expense.
- **Page switches** sit under the `route` module — one switch per page. Switching a
  page off removes it from the menu *and* refuses to open it if somebody has the
  address bookmarked.
- **How a decision is made, in order:** platform administrator → always yes; then a
  per-person override; then the role's setting; otherwise no.
- **Per-person overrides** live on the person's page under "Adjust permissions".
  Useful for one exception; painful if you use them for twenty people — change the
  role instead.
- **Custom roles** let you save a named bundle ("Front desk — senior") and assign it
  like any other role. The custom role decides what they can do; the base role still
  caps what the database will hand over, so a custom role can never be used to
  quietly widen access to data.

**Impact to keep in mind:** turning a page off for a role affects everybody on that
role immediately, including people mid-task. Turning **download** off is felt
straight away — people lose the ability to save files locally, which is usually the
point, but say so before you flip it. Turning **share links** off does not revoke
links that already exist; withdraw those from Admin → Share audit.

---

## 6. Step 5 — Circles (only when you need them)

**Where:** Workspace Setup → Circles

A **Circle** is a group that shares the same view. Every record automatically gets
one; you can also create custom ones ("Aligner team", "Weekend cover").

- **Members** can be people *or* records. Adding a record adds everybody currently
  attached to it — one click instead of ten.
- **A Circle hands out:** the projects of its source record, plus any tools and
  knowledge documents you list under "What this Circle hands out".
- **Circles are never nested.** Reach is always one hop, so you can always explain
  in one sentence why somebody can see something.
- **Adding a member asks first** and states the consequence in numbers — for example
  "This makes 4 projects visible to 2 people." Read that line; it is the whole
  impact of the click.

**When to use a Circle instead of attaching a record:** when several people who
belong to *different* records must all see the same body of work — a shared aligner
team, a locum covering two clinics, an accountant reviewing three practices.

---

## 7. Step 6 — Check the result (do not skip this)

Setting access is not finished until you have looked at the outcome.

- **Person page** — shows the number of projects they can see *and how*:
  "5 projects visible — 5 named on the project · 5 via Circle · 5 via doctor record".
- **Project → More → Lifecycle → "Who can see this project"** — lists every person
  and their route in. **If it says only an administrator, nobody in the business can
  open that work.** That is the single most valuable screen in the app; the panel
  also tells you how to fix it.
- **System Health** — two registers:
  - *Who can reach what* — every record, its projects, how many people reach them.
  - *Things that quietly hide work* — projects nobody can see, records with nobody
    attached, projects written as a plain name with no record behind them, Circles
    with no members.

All these numbers come from one calculation, checked against the live access rule
before it is displayed. If they ever disagreed, the app shows nothing rather than
something false.

---

## 8. People who never sign in

| Who | How you include them | How long it lasts |
|---|---|---|
| A patient or doctor who should see one plan, phase or journey | **Share** on the project, or **Link settings** to set several links at once | Optional PIN, optional expiry, revocable any time |
| A patient who should be able to comment | The same link with remarks switched on (off by default) | Same as the link |
| An outside person receiving a direct message | Messages → pick them, or (administrators only) type an email; typed addresses are saved as reusable contacts | File links in the email last 30 days |
| Somebody replying to a message | The reply link in the email — they type into a page | Reply link 30 days, up to 20 replies |

**Why replies work by link and not by email:** the app does not accept incoming
mail. If it did, anyone who learned an address could push messages into your
Messages list. The reply link keeps the conversation in one place and keeps
strangers out.

Guests never get a login, never see other projects, and every view of a share link
is recorded in Admin → Share audit.

---

## 9. Bulk work — the one spreadsheet

**Where:** Catalogue → Bulk import / export

- **Download current** gives you one workbook with every managed list:
  findings, procedures, services, fees, taxes, discounts, request types, work orders,
  plan presets, inventory, expense items, tags, consent templates, **Organisations,
  Records, Circles, Lexicon**, plus material recipes.
- Edit in Excel, upload it back. You get a **dry-run preview** first — new / changed
  / unchanged / removed — and you approve before anything is written.
- **Removing a row from the workspace sheets archives it; it never erases it.**
  History and links survive.
- **Deliberately not in the spreadsheet:** people/logins, roles, the permissions
  grid, assignments and projects. Those need the invitation and access checks to
  run, and bulk-pasting them is how people accidentally hand out access. Create
  those on their own screens, where the app can show you the consequence first.

---

## 10. Troubleshooting — "I can't see anything"

1. **Open their person page.** If it reads 0 projects, the reason is printed there.
2. **No record attached** → attach the clinic, doctor or lab whose work they need.
3. **Record attached but holds no projects** → the work is booked to a *different*
   record. Fix the project, not the person.
4. **They see projects but a page is missing** → that is the permissions grid, not
   visibility. Switch the page on for their role.
5. **A patient can't open a link** → check the PIN and the expiry in Link settings;
   Share audit shows whether they ever reached it.
6. **Still stuck** → System Health → "Things that quietly hide work" names the exact
   fault and links to the screen that fixes it.

---

## 11. Five mistakes worth avoiding

1. **Creating a person before the record exists** — they sign in to an empty app.
2. **Typing a clinic name on a project instead of picking the record** — looks
   correct, grants nobody anything.
3. **Using per-person overrides instead of roles** — after a dozen, nobody can say
   who can do what.
4. **Making somebody an organisation owner "to save time"** — owners can invite
   people; that is a bigger decision than it looks.
5. **Not reading the "Who can see this project" panel** — it is the only screen that
   proves your setup worked.
