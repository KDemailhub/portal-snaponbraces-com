# Own-domain links, capture dump-and-tag, inbox fixes

## 1. No Lovable branding in any shared link

One helper decides the public base URL for every outbound link:
- If the app is served from a real custom domain (anything that is not `*.lovable.app` / `*.lovableproject.com` / localhost), links use that same domain.
- Otherwise they fall back to the configured production domain.
- Localhost keeps using localhost so development still works.

Then route every link builder through it:
- Estimate share links (`shareUrlFor`) — currently uses the raw browser origin, which is why your preview link showed a Lovable URL.
- Share settings dialog copy actions, consent verify links, QR code targets, booking / capture / report / journey links.
- Server-side links: signup decision emails, auth email hook, email templates — driven by one site-URL value instead of two different hardcoded domains.
- Page metadata (`og:url`, canonical, manifest) aligned to the same domain.

Also checked: the "Edit with Lovable" badge is already hidden on published deployments, so public pages carry no badge.

## 2. Emails and notification wiring

- Keep Lovable email infrastructure only (no Resend path remains), with sender/domain values in config so reconnecting your domain later needs no code change.
- Re-check that every notification trigger has a matching template, and that links inside emails use the domain helper above.
- Report anything that has a trigger but no template (or a template nothing fires) rather than leaving a silent gap.

## 3. Dump now, organise later (Quick Capture upgrade)

The dump surface already exists (Quick Capture, reachable from the dock and bottom nav). Work needed:

**Search over dumped data** — a real search box in the capture inbox matching text, labels, event/session name, attached file names, plus a date range and pending/attached/archived filters with counts.

**More tag destinations** in "Attach to…" (today: files, finding, new case, plan section, phase note, patient timeline, invoice). Adding:
- Clinical note (new note or appended to an existing one)
- Message thread (communication hub or plan-scoped chat)
- Appointment / visit record
- Production job or dispatch record

Each attachment writes the same back-link and audit trail as today, and files travel with the capture so images stay viewable in the destination.

**Reorganise before tagging** — rename a capture session, edit labels, move captures between sessions, and split/merge a selection so one bulk dump can be broken into the right pieces before filing.

## 4. Inbox fixes

- Fix the crash in your screenshot (`cannot add postgres_changes callbacks ... after subscribe()`): the inbox live-update channel uses one shared name, so when two parts of the screen mount it at once the second throws. Each mount gets its own channel, matching the fix already used by captures.
- Inbox tab counts (Next / Action Center / Captures / All users) served from one source so badges match the lists.
- Every inbox row's deep link verified to open the right record, including the new capture destinations.

## Technical notes

- `src/lib/share-utils.ts` gains custom-domain detection; `src/services/estimates.ts`, `ShareSettingsDialog.tsx`, `ConsentSignDialog.tsx`, QR/booking link builders and the relevant edge functions switch to it.
- `useInbox` channel name becomes instance-unique; `useNavCounts` stays the single count source.
- `AttachToDialog` gains four destination kinds writing to `clinical_notes`, thread-scoped `communications`, `visits`/`appointments`, and `production_jobs`, each with an `attached_to` back-link and an `audit_logs` entry.
- Capture search runs over the fetched rows plus a capped server query when a date range is set; no schema change beyond editable session name / labels.
- No RLS or role-scoping changes: sharing, public links and role visibility behave exactly as today.