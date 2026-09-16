# INKD Portal — User Manual

How every module works, who can use it, and what it changes downstream.
Dates are DD/MM/YYYY HH:mm. In the UI a **Project** is a patient/case record — its
id is the single key that ties clinical, production, dispatch and billing together.

---

## 1. Getting in

| Thing | How it works |
|---|---|
| Sign in | Email/password or Google, at `/auth`. Accounts must be pre-registered — self-signup goes to Admin → Signup Requests for approval. |
| Install app | The **Install app** prompt appears only on the login screen. On mobile it collapses to a pill; installing gives you offline quick capture and camera burst mode. |
| One active device | If you sign in elsewhere, the older tab shows *Session expired* with **Use this device** — clicking it claims the session and releases the others. |
| No access screen | If your role can open a module but not a sub-area, you now get a friendly “No access to …” card naming the permission needed, instead of being bounced to home. |

**Allied impact:** roles come from Admin → Roles/Permissions matrix; changing a role updates the sidebar, quick-capture defaults and every register filter immediately (realtime).

---

## 2. Home / Today

- **Today strip** is role-aware: appointments due, cases waiting, jobs in production, unpaid invoices, unlinked captures.
- Each tile deep-links into the filtered register — no manual filtering.

**Allied impact:** counts are derived live; closing an item anywhere (paying an invoice, completing a job) removes it from the strip.

---

## 3. Projects (patients / cases)

- Open a project for demographics, owner context chips (clinic / doctor / lab / company), clinical tabs, plans, assets, billing, history.
- **Owner chips are navigational** — click to jump to that clinic/doctor/company across the app.
- **Entity Rail** (side drawer) lists everything linked to the project: plans, cases, jobs, shipments, invoices, estimates, appointments, tasks, assets.
- **Record history** panel shows the audit trail (who changed what, when).

**Allied impact:** everything else keys off the project. Reassigning its clinic/doctor changes visibility for scoped users, and re-routes notifications for future events.

---

## 4. Clinical (findings, charting, notes, procedures)

- **Chart & findings**: FDI tooth notation, severity mild/moderate/severe.
- **Voice notes**: record → transcript → optional **AI Analyze**.
  - The transcript is auto-corrected using your practice vocabulary (patient/doctor names, catalogue items, codes and the admin lexicon). The dialog lists each correction with **Use original** to revert.
  - AI Analyze proposes findings, plan, tooth chart, procedures, and (unified mode) execution updates against existing procedure records. Nothing is saved until you accept.
- **Procedures**: planned → in progress → completed. Voice execution capture can advance them.

**Allied impact:** completing a procedure can deduct inventory and create billable lines; findings/plan feed the treatment plan; notes are auditable and appear in the project ledger.

---

## 5. Treatment plans, presets & shared links

- Build a plan from a **preset** (sections and sub-sections). Section names and order always come from the preset; sub-sections can be reordered with ↑/↓ in edit mode and saved.
- Attach PDFs, images and tables per section; tables support paste and Excel import.
- **Share** a plan / phase / journey link, with or without a PIN. Link settings control which cards the patient sees; asset watermarking and download rules follow Admin → Asset policies.

**Allied impact:** publishing a plan drives Kanban stage, production planning (aligner/device lots) and estimate/invoice line suggestions. Shared-link views read the same preset ordering as the app, so app and link always match.

---

## 6. Appointments & booking

- Calendar with per-provider availability, blocks and slot generation; can be filtered to one project.
- **Public booking links / QR** let patients request or book slots; PIN optional.
- **Change requests**: patient asks to move a confirmed slot → you Approve / Reject / Propose new; sibling requests auto-supersede.

**Allied impact:** confirmations, reschedules and reminders emit events → notifications + queued emails. Check-in feeds the Visit Workspace (clinical + billing in one screen).

---

## 7. Patient companion (portal)

- Token link (plus optional PIN) shows the patient their plan, aligner progress, consents, balance and appointments — each card individually toggleable in **Share settings**.
- Patients can upload multiple photos; uploads land as assets tagged to the project.

**Allied impact:** companion uploads appear in Assets and in Aligner tracking progress photos; consents signed there update the consent register and unlock procedures that require them.

---

## 8. Quick capture (and offline)

- Capture note / photo / voice / file from anywhere. **Burst camera** shoots multiple frames in one session; torch and camera flip supported where the browser allows (browser cameras cannot use the flash — use Shoot photo mode for flash).
- Label with a prefix even when the patient isn’t registered yet; captures then sit in **Inbox → Unlinked** for later tagging to a project, case, message, note or event.
- Offline captures queue in the device and sync when connectivity returns (the connection pill at top-centre is informational only).

**Allied impact:** tagging a capture attaches its assets to the chosen record — they then obey that record’s access, watermark and share rules.

---

## 9. Inbox & Kanban

- **Inbox** aggregates everything needing you: tasks, alerts, change requests, unlinked captures, overdue items. `/inbox/next` walks them one at a time.
- **Kanban** shows projects by stage with SLA colouring and doctor-specific filtering; cards deep-link to the project, plan or appointment.

**Allied impact:** Kanban stage is derived from real state (plan published, job stage, dispatch, payment) — it is never edited in isolation.

---

## 10. Production, dispatch & inventory

- **Production**: single page with List/Kanban toggle; each job has a Stage Strip and an Execution Lifecycle (activity + lifecycle merged).
- **Lots & vendor orders**: device/aligner lots can be approved for production, sent to a vendor, received and acknowledged.
- **Dispatch**: shipments with tracking; lifecycle events notify the clinic/patient.
- **Inventory**: items, variants, stock; jobs and procedures consume stock automatically; low stock raises an alert.

**Allied impact:** job completion can auto-create an invoice and deduct stock; shipment milestones update patient tracking and aligner progress; vendor performance analytics read from these records.

---

## 11. Catalogue & Storefront

- Manage product categories, products, variants, prices and **multiple images** per item (used in estimates and the public estimate view).
- Clinical codes / procedures catalogue feeds charting and billing pick-lists.

**Allied impact:** catalogue names also feed the AI lexicon, so voice notes spell your own product and procedure names correctly.

---

## 12. Estimates → Invoices → Receipts → Ledger

1. **Estimate**: pick client (live search) or project; merchant details, GST and bank details auto-fill from Settings → Org profile. Add catalogue items with images, T&Cs, notes. Save as draft, publish, or **Cancel & exit** (available in all editors).
2. **Share link**: client sees merchant/client details, item images and T&Cs. In dynamic mode they tick ✓/✗ items and adjust quantities, then approve; comments stay internal.
3. **Approval** mints an **unpaid invoice** containing only accepted items, decrements stock where applicable, and marks the estimate *Converted* with a chip that navigates to the invoice.
4. **Invoice**: print/PDF with full particulars, place of supply optional, currency formatted consistently; record history panel included.
5. **Receipts** record payments; overpayment becomes a credit. **Ledger** shows the project’s running balance.

**Allied impact:** estimates are excluded from revenue metrics until converted; invoices feed Finance/Analytics, patient balance in the companion portal, and overdue-invoice alerts.

---

## 13. Expenses & Finance

- Expenses with FX frozen at entry; Finance dashboard aggregates invoices, receipts, expenses and vendor costs.
- All registers support live search across clinic, doctor, lab and company, plus **Saved views** for your own filter presets.

---

## 14. Assets & watermarks

- Central Assets browser with filters, bulk ZIP download, and per-role policies (view own/others, download own/others, forced watermark).
- Shared links honour the same policy, so a patient or clinic only sees what the policy allows.

---

## 15. Messages, notifications & email

- **Messages**: global hub plus plan-scoped chat; entity chips inside messages navigate to the referenced record.
- **Notifications**: template-driven per event (case submitted/converted, appointment confirmed/rescheduled, consent signed, job stage, shipment, invoice paid/overdue, estimate published/approved). Recipients are role-based; Notification Settings controls in-app vs email.
- **Email**: queued in the database and dispatched by the scheduled queue processor from your own domain. *Email sending stays paused until you configure the domain in the new workspace — notifications still record in-app and queue safely in the meantime.*

---

## 16. Knowledge Engine & AI brain (admin)

`/admin/knowledge-base`

- **Add to library**: paste text or upload PDF/markdown/image. Choose:
  - **Visibility** — *Global* (hidden brain: never shown to users, only steers the AI), *Role*, *Org*, *Public*.
  - **Used for** — Knowledge answers, Voice transcript repair, Clinical/code suggestions.
- **Re-index all (semantic)** backfills embeddings for older documents. Retrieval is hybrid: keyword matching for codes and product names, semantic matching for paraphrased questions.
- **AI lexicon**: add correct spellings plus the misheard variants (e.g. *Invisalign* ← “invisiline”). Used by voice transcription and clinical extraction.
- Ask questions from the Command Center / Brain widget; answers cite visible documents only — global guidance is used silently and never quoted.

**Allied impact:** better lexicon and knowledge → more accurate voice notes, better code/diagnosis suggestions in clinical and billing pick-lists. Knowledge tables stay isolated from patient data.

---

## 17. Admin & governance

- **Team / Users**: invite, assign role, assign scope (clinic / doctor / lab / company / patient) with optional expiry. Scope decides which projects and registers a user sees.
- **Permissions matrix**: module × action grants per role; per-user overrides supported. Denials now show the friendly No-access card.
- **Presets**: tags, sections, request types, expense items, report presets.
- **Audit logs / Share audit / Critical transitions**: who did what, which share links were viewed, which sensitive state changes happened.
- **Health, Data quality, Exports, Archives, AI usage**: operational dashboards; AI usage enforces a per-user daily token cap.

---

## 18. Recommended first-week routine

1. Settings → Org profile (brand, GST, bank) — required for correct invoices.
2. Admin → Team: add users, set role + scope.
3. Catalogue: products, prices, clinical codes.
4. Presets: plan sections, tags, request types.
5. Knowledge base: upload SOPs as *Global*, then add ~20 lexicon terms (doctor names, appliance brands, top procedures) — biggest accuracy win for voice notes.
6. Configure the email domain in the new workspace, then send a test notification.

---

## 19. People, roles, permissions, organisations, records and Circles — the complete guide

This section is the whole access model in plain language. Read it once and every
screen in Workspace Setup will make sense. For a click-by-click walkthrough with
the purpose and consequence of each step, see `docs/setup-walkthrough.md`.

### 19.1 The four things a name can be

Two of them are often given the SAME name, which is the single biggest source of
confusion, so the app tags every name with which one it is.

| Thing | What it is | Example |
|---|---|---|
| **Organisation** | A tenant. It owns people, logins and settings. | "Pan Dental Surgery" |
| **Record** | A place work is booked to — a clinic, lab, doctor, company or vendor. Projects point at records. | "Pan Dental Surgery (clinic)" |
| **Person** | A login. Somebody who signs in. | "Dr Apeksha Anand" |
| **Circle** | A group that shares tools, documents and reach. | "Pan Dental Surgery (clinic)" Circle |

### 19.2 The two questions that decide everything

- **What can they DO?** → their role and the permissions grid. Nothing else.
- **What can they SEE?** → the records attached to them, and the Circles they are in. Their role never widens what they see.

Because visibility is *derived*, a new project is shared correctly the moment it
is created — nobody maintains a list. The price is that a setup can look complete
while a link is missing, so the app now shows you the result (19.8).

### 19.3 Creating a person, step by step

1. **Workspace Setup → People → Add person.** Enter name and email. An invitation
   is emailed; the person sets their own password. You never type their password.
2. **Choose the global role** (what they can do everywhere). Roles available:
   admin, coordinator, receptionist, customer agent, accounts, sales, production,
   dispatch, designer, doctor, clinic, lab, user, patient. The record kind changes
   which *records* you can attach — never which roles are offered.
3. **Choose the organisation role** (owner, admin, manager, member, viewer). This
   says where they have authority. It can never exceed the global role.
4. **Attach a record** — the clinic, doctor, lab or company whose work they should
   see. This is the step that grants project visibility.
5. **Read the preview before saving.** The dialog states how many projects they
   will be able to open. If it says zero, the save is refused with an explanation
   rather than creating a person who signs in to an empty app.

### 19.4 Roles and permissions in detail

- **One grid decides everything.** Admin → Roles & Permissions is the single
  source of truth: which pages open, which modules appear, whether someone can
  create share links, download files or use Tools.
- **A cell is module + action** (for example `invoicing.approve`), and some cells
  have finer sub-items (invoice, estimate, credit note, receipt, expense).
- **Page switches** live under the `route` module — one switch per page. Switch a
  page off and it disappears from the menu as well as refusing to open; empty
  menu groups vanish entirely.
- **Order of decision:** platform administrator (always yes) → a per-person
  override → the role's grant → otherwise no.
- **Per-person overrides** are on the person's page under "Adjust permissions" —
  use them sparingly; the role is easier to reason about.
- **Custom roles** (Admin → Roles & Permissions → Custom roles) let you save a
  named bundle of grants and assign it to a person. The custom role *replaces*
  the base role for what they can do, while the base role still caps what data
  the database will hand over.

### 19.5 Organisations

- Create one in Workspace Setup → Organisations. Give it a name and a kind
  (clinic, lab, company).
- Appoint an owner. An owner can invite members and manage their own
  organisation, but **cannot grant platform-admin or owner rights** — such an
  invitation parks for platform-admin approval.
- **Modules** can be switched off per organisation (Finance, Production, and so
  on). A module with no row is enabled — a newly added module never silently
  disappears for an existing tenant. Settings and page switches can never be
  switched off wholesale, so you can always get back in.
- Retiring an organisation shows an impact preview first and never deletes
  financial history.

### 19.6 Records and mapping

- Records live in Workspace Setup → Records (also the Catalogue).
- Every project should point at a **record**, not just a typed name. A typed name
  with no record behind it grants nobody anything — those cases are listed in
  "Things that quietly hide work".
- Attaching a person to a record is done from the person's page or the
  organisation's People card, with an optional expiry date.

### 19.7 Circles

- A Circle is created automatically for each record, and you can create custom
  ones.
- Members can be **people** or **records**. Adding a record adds everyone
  currently attached to it.
- A Circle hands out: the projects of its source record, plus the tools and
  knowledge documents listed in "What this Circle hands out".
- Circles are never nested, so reach is always one hop and easy to reason about.
- **Adding a member now asks first** and states exactly what it changes, for
  example "This makes 4 projects visible to 2 people."

### 19.8 Seeing who can reach what

- **Person page** shows the number of projects they can see *and the route*:
  "5 projects visible — 5 named on the project · 5 via Circle · 5 via doctor record".
- **Project → More → Lifecycle** has "Who can see this project": every person and
  how they reach it. If it says only an administrator, you are looking at work
  nobody else can open, and the panel tells you how to fix it.
- **System Health** has two registers: "Who can reach what" (every record, its
  projects, and how many people can reach them) and "Things that quietly hide
  work" (projects nobody can see, records with nobody attached, projects written
  as a name with no record, Circles with no members).
- All of these come from one calculation, which is proved against the live access
  rule before any number is displayed. If it ever disagreed, the app withholds
  the number rather than showing something false.

### 19.9 People who never sign in

Not everybody needs a login. Four supported ways to include them:

| Who | How | Life |
|---|---|---|
| A patient or doctor who should see one plan, phase or journey | **Share** on the project, or **Link settings** to configure several links at once | Optional PIN, optional expiry, revocable at any time |
| A patient who should be able to comment | Same share link with remarks switched on (off by default) | Same as the link |
| An outside person receiving a direct message | Messages → type or pick their email. Only administrators may type an address that is not already known; it is saved as a reusable contact | File links in the email last 30 days |
| Somebody replying to a message | The reply link in the email — they type into a page, not an email client. No inbound mail is accepted, so nobody can push a message into your app | Reply link 30 days, 20 replies |

Guests never get a login, never see other projects, and every view of a share
link is recorded in Admin → Share audit.

### 19.10 If somebody says "I can't see anything"

1. Open their person page. If it reads 0 projects, the reason is printed there.
2. No record attached → attach the clinic, doctor or lab whose work they need.
3. Record attached but it holds no projects → the work is booked to a different
   record; fix the project, not the person.
4. They can see projects but a page is missing → that is the permissions grid,
   not visibility. Switch the page on for their role.
5. Still stuck → System Health → "Things that quietly hide work" names the exact
   fault and links to the screen that fixes it.
