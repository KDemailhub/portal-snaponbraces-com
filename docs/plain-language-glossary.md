# Plain-language wording guide

Every word a person sees must be simple, everyday language for busy clinic and
lab staff. Wording changes must never change behaviour.

## Golden rules

1. Say what it is or what it does, in the words a receptionist would use.
2. Short: buttons 1–3 words, page descriptions one short sentence.
3. No technical words on screen (list below). Explain the result, not the machinery.
4. Errors: what went wrong + what to do next. Raw database text goes through
   `friendlyError()` / `friendlyErrorText()` in `src/lib/friendly-error.ts`
   (error toasts already do this automatically).
5. Show statuses and roles as words, never raw keys: `in_progress` → "In progress",
   `customer_agent` → `roleLabel()` in `src/lib/role-vocabulary.ts`.
6. Keep professional terms clinic staff already know: aligner, IPR, ICD-10, CDT,
   HSN, VAT, GST, TDS, consent, invoice, receipt, estimate, credit, stock, lab,
   dispatch, procedure, treatment plan, phase, Quick Capture, Shop.
7. "Project" stays the word for a patient's case in navigation and headings;
   do not mass-replace "Patient" in field labels such as "Patient name".

## Never change while rewording

Object keys, status/enum values, values compared in code or saved to the
database, route paths and query strings, permission/module keys, template or
event names, `data-testid`, CSS classes, values passed to server functions.
If a string is both shown and stored/compared, add a separate display label.
Search keywords may keep old names so search still finds things.

## Word list (use the right-hand side)

| Avoid | Use |
|---|---|
| Kanban / Kanban Board | Status Board |
| CRM / CRM Hub | Contacts |
| Assets / Global Assets | Files / All Files |
| Command Center / Command Hub | Search & Ask |
| Inbox (next actions + captures) | My To-Do |
| Workbench | Overview |
| Graph / Relational Graph / Network | Connections Map |
| Case Graph / CareFlow | Project Timeline |
| Audit logs | Activity History |
| Critical transitions | Important status changes |
| Identity links | Unmatched names |
| Storefront | Shop Products |
| Contribution ledger | Earnings & Shares |
| Rate cards / settlement terms | Share rates & terms |
| Financial ledger / dashboard | Finance Overview |
| Presets / Preset forms | Forms & lists (or the thing itself: "Procedure list"). "Plan presets" and "Work order presets" stay — admins use those words. |
| Catalogue (Bulk I/O) | Import / export price lists |
| Module / modules (area of the app) | Area / feature / "part of the app" |
| Module switch / toggle | Turn on / turn off |
| Entity / entities | Record, or the real thing: clinic, doctor, lab, company |
| Tenant / organisation tenant | Organisation |
| Scope / scoped | Who can see it / limited to |
| Override | Special setting / exception |
| Provision / provisioning | Set up |
| Seed / seeded | Add starting data |
| Payload / token / schema / RLS / RPC / row / null / UUID | (do not show) — describe the result |
| Lifecycle / execution | Progress / steps / "done" |
| Execute / execution | Do / record |
| Lot / lots | Batch / batches |
| Vendor order | Outsourced order |
| Refinement (approved plan changes) | Revision / changes. Aligner "refinement" is a clinical term and stays. |
| Snapshot / frozen | Saved at the time |
| FX / FX rate | Exchange rate |
| Reconcile | Match up / check |
| Triage | Sort / review |
| Queue | List / waiting list |
| Sync / syncing | Saving / updating |
| Cache / realtime | (do not show) |
| Throughput | Output / how much was done |
| SLA | Due time / target time |
| Bulk | Many at once |
| Configure / config | Set up / settings |
| Telemetry / diagnostics | Checks |
| Journey | Care steps |
| Circle | Group / care team |
| Intent | (do not show) |

## Where shared names live

- Names of app areas (Contacts, Status Board, Files, Billing and so on) come from `src/lib/module-labels.ts`; use `moduleLabel(key)` instead of showing a raw key.
- Error messages go through `src/lib/friendly-error.ts`.
- Stored words such as `on_hold` are shown with spaces on screen; the saved value never changes.
