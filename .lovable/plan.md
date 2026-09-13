# Session lock — what it protected, and what is left to do

## What the single-session rule was actually protecting

Nothing commercial. There is no seat count, no licence check, no billing logic
anywhere that depends on one login being in one place. The only real thing it
protected was **truthful attribution**: if one login is shared between several
people, the history says "Dr A changed this price" when it was in fact whoever
happened to be holding the shared password. In a system that moves money and
records clinical decisions, that matters.

So the concern is real, but locking the second device out was the wrong tool for
it. It also punished the honest case — one clinician moving between the
operatory machine and a laptop — and it cost three concrete things: two blocked
verification runs and one wrong conclusion that a working fix had failed.

## Where the code already stands

The blocking dialog is already gone. Today each device keeps its own live
record, two devices work at once, the message is a dismissible notice, it is
removed from the page entirely when hidden, it waits while anything is being
saved, it appears at most once per browser session per other device, and
"Sign out other devices" really ends the other logins rather than rewriting a
row. So your three requirements — dismissible, never mid-submission, second
session possible — are met.

## What is still missing, and what I propose

1. **The attribution gap is still open.** We removed the lock, which was the old
   answer to shared logins, and have not yet put the replacement in place:
   nothing tells an administrator that one account is being used from several
   places at once. Proposal: on each person's page, a plain line — "signed in on
   2 devices" with the device descriptions and last-seen times — visible to
   admins. Sharing becomes visible instead of blocked.

2. **Record which device acted on sensitive changes.** Money and access changes
   already carry who; they should also carry which device. That is what keeps
   history honest once two sessions are allowed.

3. **Let a person end a session themselves.** A device list on their own profile
   with "sign out" beside each, rather than only the all-at-once button inside
   the notice.

## Options, and what each one means in practice

- **A — Visibility only (recommended).** Show device counts and device on
  sensitive history. Nobody is ever blocked; a shared password becomes
  something an admin can see and act on. Cost: someone must look.
- **B — Visibility plus a warning at an unusual place.** Same as A, but the
  notice is worded more firmly when the other device looks new or far away.
  Cost: occasional needless alarm when someone buys a new laptop.
- **C — Cap the number of devices (e.g. three).** Beyond the cap, the oldest is
  signed out automatically. Stops wholesale password sharing across a clinic.
  Cost: reintroduces "why was I signed out?", which is the failure mode you just
  paid for.

## Notes

No build in this turn. Nothing above changes who can see or do anything;
items 1 and 3 are display and self-service, item 2 adds a field to history.
