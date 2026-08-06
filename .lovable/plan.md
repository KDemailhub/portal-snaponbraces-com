# Notifications & Email Wiring — Production Pass

## The bug on Notification Templates

The screen crashes with `(a.recipient_roles || []).includes is not a function`.

Confirmed cause (queried live data): the `recipient_roles` field is stored as JSON, and 8 rows hold an
empty **object** `{}` instead of an empty **list** `[]` — `clinical_finding.created`, `estimate.created`,
`estimate.sent`, `estimate.approved`, `estimate.rejected`, `invoice.sent`, `production.stage_changed`,
`user.role_assigned`. The page assumes a list, so it breaks on those rows. All other 44 rows are fine.

Fix: normalise the 8 bad rows to `[]`, add a guard so only lists can be stored going forward, and make the
page defensive so a bad value can never blank the screen again.

## Estimate + comment notifications

Estimates already emit events on create / send / approve / reject, but only **approve** and **reject** have a
delivery rule attached — so creating or sharing an estimate produces no notification. Comments are wired for
plan remarks and @mentions, but a client's note left on a shared estimate does not notify anyone.

Work:
- Add delivery rules for `estimate.created` and `estimate.sent` to the billing/coordinator stakeholder set.
- Notify the estimate owner + billing roles when a client leaves a note or approves/rejects with a comment.
- Add the estimate events to the admin Notification Templates picker (they are currently invisible there,
  so you cannot edit their wording or toggles) with their available placeholders.
- Make every estimate notification link to the estimate record, and the converted-invoice notification link
  to the invoice.

## Coverage & consistency audit

- Reconcile duplicated event names (`invoice.sent` vs `invoice_sent`, `plan.published` vs `plan_published`,
  `appointment.rescheduled` vs `appointment_rescheduled`): keep one canonical name per event, keep the old
  name as an alias so nothing already emitting breaks, and remove the redundant template rows.
- Verify every event actually emitted anywhere in the app has: a template row, an email template mapping,
  and (where it should reach someone other than the actor) a delivery rule. Fill gaps found.
- Run the existing notification-coverage check so this is provable, not assumed.
- Confirm the background dispatcher that turns events into notifications is scheduled and has no stuck
  or dead-lettered events; clear/re-drive anything stuck.

## Email domain

All shareable links and email senders resolve from one place, so the later workspace move only needs the new
domain set once. I will confirm the link builder and sender constant both read from that single source, that
no Lovable-branded fallback URL remains, and that email sending degrades gracefully (in-app notification
still delivered) while the new domain is unverified.

## Technical notes

- Migration: `UPDATE notification_templates SET recipient_roles = '[]'::jsonb WHERE jsonb_typeof(recipient_roles) <> 'array'`,
  then a CHECK constraint `jsonb_typeof(recipient_roles) = 'array'`.
- `src/pages/NotificationSettings.tsx`: coerce with a small `asRoles()` helper (mirrors the existing
  tolerant read in `src/lib/notifications.ts`) instead of trusting the raw value.
- New rows in `event_reactions` for `estimate.created` / `estimate.sent` using the existing
  `notify_billing_stakeholders` handler; no new handler code needed.
- `src/services/estimates.ts` + `supabase/functions/estimate-decide/index.ts`: pass note/comment text in the
  event payload so the notification body can render it.
- `src/lib/notifications.ts`: extend `EMAIL_TEMPLATE_MAP` for any gap the coverage check reports; alias map
  for legacy/dotted event-name pairs.
- Verify with `tsgo`, the existing vitest suite, `node scripts/lint-notification-coverage.mjs`, and a browser
  pass over Notification Templates + an estimate create/send/approve round trip.
