# Gap Register — ranked, with a decision for each

Every option below uses the six-point format. Nothing here has been changed yet.

## G1 — Auto-created follow-up tasks never appear in the inbox (48 rows invisible)

1. WHAT CHANGES — Tasks created by clinical extraction get the status the inbox actually looks for, and an owner.
2. WHO NOTICES — Everyone. Follow-ups you were promised start showing up in the inbox instead of hiding inside one project.
3. WHAT BREAKS IF WRONG — Inbox gets noisy: 48 historical tasks appear at once.
4. REVERSIBLE? — Yes, one settings-level change plus a data update.
5. WHAT IT COSTS ME LATER — Nothing; it removes a special case.
6. RECOMMENDATION — Fix it, and assign existing unowned tasks to the project's primary owner. Highest-value fix in this audit.

## G2 — Analytics revenue counts estimates as income; plan approvals always show zero

1. WHAT CHANGES — The analytics figures exclude estimates and count plans by the status they really use.
2. WHO NOTICES — Anyone reading `/analytics`; today it over-reports revenue and under-reports clinical activity.
3. WHAT BREAKS IF WRONG — Reported revenue drops (to the correct figure) — it will look like a decline.
4. REVERSIBLE? — Yes.
5. WHAT IT COSTS ME LATER — Nothing.
6. RECOMMENDATION — Fix now. Numbers you cannot trust are worse than no numbers.

## G3 — Chips that look clickable but go nowhere (findings, remarks, work orders, plan options, jobs)

1. WHAT CHANGES — Each chip opens the right record; the duplicate job route is retired.
2. WHO NOTICES — Anyone clicking a highlighted name in notifications, audit logs, kanban or the inbox.
3. WHAT BREAKS IF WRONG — A chip could land on the wrong record — caught easily in testing.
4. REVERSIBLE? — Yes.
5. WHAT IT COSTS ME LATER — One shared map to maintain instead of copies in each screen.
6. RECOMMENDATION — Fix, and move the nine modules that still print raw names onto the shared chip.

## G4 — Event reactions barely run (5 runs for 129 events); 31 email templates never fire

1. WHAT CHANGES — Event names are unified on one spelling, duplicate templates are removed, and reaction rules are aligned with the events actually emitted.
2. WHO NOTICES — Patients and clinics: the notifications you believe are being sent start being sent.
3. WHAT BREAKS IF WRONG — Duplicate or unwanted messages if a rule matches twice.
4. REVERSIBLE? — Yes, rules can be switched off individually.
5. WHAT IT COSTS ME LATER — One naming convention to remember when adding events.
6. RECOMMENDATION — Do it, but only after the sender domain is verified, otherwise you unify a pipeline whose last hop is still closed.

## G5 — The dispatch/lot/vendor/aligner half of the app has never carried a real record

1. WHAT CHANGES — One scratch project is pushed through lots → shipment → dispatch → inventory, and one aligner treatment through lots → confirm → photo → reschedule, then deleted.
2. WHO NOTICES — Nobody in production; it is a test.
3. WHAT BREAKS IF WRONG — Test rows left behind, or a real bug is exposed (which is the point).
4. REVERSIBLE? — Yes, the scratch records are removed afterwards.
5. WHAT IT COSTS ME LATER — Nothing.
6. RECOMMENDATION — Do it before go-live. Right now four modules are untested code, including the inventory-consumption and auto-invoice triggers.

## G6 — Visits are not durable records

1. WHAT CHANGES — Opening a visit creates a visit record and stamps notes/findings/procedures with it.
2. WHO NOTICES — Clinicians reviewing "what happened on that day" and anyone billing per visit.
3. WHAT BREAKS IF WRONG — Duplicate visit rows if a workspace is reopened; needs a one-visit-per-appointment rule.
4. REVERSIBLE? — Partly: new records would carry a visit id, history would not.
5. WHAT IT COSTS ME LATER — One more record type in reporting.
6. RECOMMENDATION — Do it. Alternative (cheaper) option: delete the `visits` table and accept the appointment as the visit — but then per-visit reporting is off the table permanently.

## G7 — Patient portal requests are invisible to staff

1. WHAT CHANGES — Portal requests appear in the inbox and on the project page.
2. WHO NOTICES — Patients who asked for something and got silence.
3. WHAT BREAKS IF WRONG — Extra inbox items.
4. REVERSIBLE? — Yes.
5. WHAT IT COSTS ME LATER — Nothing.
6. RECOMMENDATION — Fix. A request nobody can see is worse than no portal button.

## G8 — Manual re-keying between plan → estimate → invoice, and procedures → invoice

1. WHAT CHANGES — "Build estimate from plan" and "add completed procedures to invoice" carry line items across.
2. WHO NOTICES — Whoever quotes and bills — the biggest daily time sink found.
3. WHAT BREAKS IF WRONG — Wrong prices carried over; needs a review step before saving.
4. REVERSIBLE? — Yes, it is an optional action, not an automatic one.
5. WHAT IT COSTS ME LATER — Price/preset mapping must stay tidy.
6. RECOMMENDATION — Do it after G1–G4; it is the highest-value new wiring rather than a repair.

## G9 — Navigation truth problems

Sidebar "Kanban Board" opens the ledger, not the board; `/finance`, `/analytics`, `/search`, `/admin/automation`, `/admin/share-audit` are reachable only by typing the URL; seven page files are dead; `production pipeline` command mapping resolves to nothing.

1. WHAT CHANGES — Menu entries point at the screens they name; unreachable-but-useful screens get menu entries; dead files are deleted.
2. WHO NOTICES — Everyone navigating.
3. WHAT BREAKS IF WRONG — A deleted file that was still wanted — checked before removal.
4. REVERSIBLE? — Yes.
5. WHAT IT COSTS ME LATER — Nothing.
6. RECOMMENDATION — Fix; it is cheap and removes daily friction.

## G10 — Vocabulary: patient / project / case / work order for the same thing

1. WHAT CHANGES — One label per concept across every screen ("Project" for the patient record, "Work Order" for a case request), including chip labels and ID prefixes.
2. WHO NOTICES — New staff, who currently learn three names for one record.
3. WHAT BREAKS IF WRONG — Saved searches or habits referencing old labels.
4. REVERSIBLE? — Yes, labels only; no data change.
5. WHAT IT COSTS ME LATER — Nothing.
6. RECOMMENDATION — Do it as a labelling pass alongside G3, since both touch the same components.

## Not gaps (verified healthy)

Estimate → invoice conversion, invoice → receipt → balance, share-link lifecycle with PIN/expiry/revoke and 219 logged views, case → job → stage conversion, asset signing and upload limits, money rounding and column precision, audit logging of state changes, knowledge/lexicon → voice repair, role granting.