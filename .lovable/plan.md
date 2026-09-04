# Investigation report + proposed fixes: notification links, case-request emails, pre-project history

No code was changed this turn. Everything below is from the live database and the current source.

---

## 1. Notification navigation — it is a class, not an instance

Confirmed with your case request `093d9508` (Rahul Ramesh). The six alert rows created for it all carry:

`/case-submission?focus=093d9508-...`

The id **is** in the link, but the destination page reads the record id from the URL *path* (`/case-submission/<id>`), never from a `focus=` query value. So the page opens as an empty new request form. Same shape in three other places: a query value is written that the receiving page never reads.

### Audit table

| # | Alert / chip / email | Target written | Route exists | Id present | Lands on the record? |
|---|---|---|---|---|---|
| 1 | case request submitted | `/case-submission?focus=<id>` | yes | yes | **No — opens blank new form** |
| 2 | case request (fallback) | `/cases` | **No such page** | no | **No — dead link** |
| 3 | case converted | `/patient/<id>` | yes | yes | Yes |
| 4 | role granted / new user | `/admin/team` | **No such page** (real one is `/team`) | no | **No — dead link** |
| 5 | activity feed → case | `/submitted-cases?focus=<id>` | yes | yes | **No — lands on the list** |
| 6 | activity feed → appointment | `/appointments?focus=<id>` | yes | yes | **No — lands on the calendar** |
| 7 | activity feed → production | `/production?focus=<id>` | yes | yes | **No — lands on the board** |
| 8 | action centre → captures | `/inbox?tab=captures` | yes | n/a | **No — page reads `view=`, not `tab=`** |
| 9 | test-world seed alert | `/patients/<id>` (plural) | **No such page** | yes | **No — dead link** |
| 10 | invoice / receipt / estimate alerts | `/billing/<id>`, `/billing/estimate/<id>` | yes | yes | Yes |
| 11 | plan, aligner, consent, visit, work order, production job alerts | `/plan/<id>`, `/patient/<id>?tab=…`, `/visit/<id>`, `/work-order/<id>`, `/production/job/<id>` | yes | yes | Yes |
| 12 | entity chips (patient, invoice, plan, case, job, finding, plan option, remark) | path-based, id included | yes | yes | Yes — the chip layer is healthy |
| 13 | every email action button | the same stored relative path, e.g. `/patient/<id>` | n/a | yes | **No — no site address is prefixed, so the button does not open from an email client** |

Broken items with locations:

- `src/lib/event-dispatcher.server.ts:665` and `:671` — `?focus=` link and `/cases` fallback.
- `src/lib/create-user.server.ts:126`, `src/lib/manage-user.server.ts:113` — `/admin/team`.
- `src/components/feed/RecentActivityFeed.tsx:60, 82, 88` — three `?focus=` links.
- `src/hooks/useActionCenter.ts:255` — `tab=` vs `view=`.
- `src/lib/test-world.server.ts:253` — `/patients/<id>`.
- All templates in `src/lib/email-templates/` render the raw relative link (fed from `src/lib/notifications.ts:303`).

Healthy: the notification page's own link-to-chip parser already handles `/work-order/` and `/production/job/`; the chip system resolves records correctly.

---

## 2. Were the emails actually sent for that case request?

Yes. Your expectation of "in-app only, nothing left the system" is not what happened.

Trace for case `093d9508`:

- Event `case_request.submitted` recorded 16:27:49, processed 16:28:05, no errors.
- Rule `notify_case_submitted` matched (admin + coordinator roles, template `case-submitted`).
- 6 in-app alerts created at 16:28:00.
- 7 email attempts, of which 3 genuinely left the system with message ids:
  - `testkd@kdx.8shield.net` — sent, id `20260904162801.146e60f8…`
  - `info@snaponbraces.com` (organisation inbox) — sent, id `20260904162804.bb858ff1…`
  - `apeksha9@hotmail.com` (Dr. Apeksha Anand, the person who submitted) — sent, id `20260904162805.b1067f79…`
  - 4 ZZ TEST accounts — suppressed, reason `undeliverable_domain` (they use a fake `.local` address).
- Conversion at 17:45 also emailed Dr. Apeksha, id `20260904174558.f86eff86…`, and created her in-app alert plus 10 invoice alerts.

Who should have been notified vs was:

| Party | In-app | Email |
|---|---|---|
| Requesting user (Dr. Apeksha) | **No** for submission (only on conversion) | Yes |
| Platform admins / coordinators | Yes (6) | Yes where the address is real; 4 test accounts suppressed |
| Organisation inbox | n/a | Yes |
| Assigned staff for the request | **No** — no rule targets the assignee | **No** |

So: two real gaps — the submitter gets no in-app confirmation of their own submission, and an explicitly assigned staff member is not notified at all.

Coverage counts: 76 notification templates exist; **60 have never fired once**, and **55 have no active rule at all** — they cannot fire. On the other side, **6 rules listen for events that are never emitted** (`estimate.created`, `estimate.sent`, `job.stage_changed`, `new_remark`, `plan.published`, plus the disabled `plan_finalized`).

---

## 3. Case requests as pre-project history

Links exist in both directions: the case request stores the project it became (`patient_id`, plus `converted_at`), and plans, invoices, production jobs, device lots and service files each store the case request they came from. Nothing needs copying.

What the project timeline shows today: it reads events filtered by project. **17 of 20 "case request submitted" events carry no project id** (the project does not exist yet at that moment), so the originating request is invisible on the project's timeline. The "converted" event does appear, but with no clickable target and no detail of who asked, what was asked, or what was decided.

### Proposed fix (no duplication)

- On load, the project timeline additionally fetches the one case request whose `patient_id` is this project, then fetches that request's own events by its id, and merges them in as a "Before the project" group. Pure read, joining rows that already exist.
- Render three synthetic-but-derived entries from the existing request row: requested (by whom, when, what was asked, from the stored items), any decision recorded in the request's status/history, and converted (date), each linking to `/case-submission/<request id>`.
- Backfill the project id onto historical `case_request.submitted` events where the request has since been converted, so future timeline reads are a single query.

---

## Proposed work if you approve

1. **One shared link builder.** A single function that maps `(entity type, id)` to a real path, used by the dispatcher, the activity feed, the action centre, and user-management alerts. Fix all nine broken links above through it; delete the `?focus=` pattern in favour of `/case-submission/<id>`, `/production/job/<id>`, `/submitted-cases` + record path, `/team`, `/patient/<id>`.
2. **A guard that fails the build** when an alert link does not match any real page, so this class cannot come back a fourth time.
3. **Absolute links in email.** Prefix every email action button with the configured site address.
4. **Notify the submitter in-app** on their own submission, and notify the assigned staff member.
5. **Timeline join** for pre-project history, plus the historical project-id backfill.
6. **Template hygiene report** in the admin area listing templates that can never fire and rules listening for events never emitted, so the 60/6 numbers become visible instead of hidden.

Suggested order: 1 + 2 first (one turn), then 3 + 4, then 5, then 6.
