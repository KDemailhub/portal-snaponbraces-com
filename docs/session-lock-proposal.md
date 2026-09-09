# Session lock — what it does today, and what to change

## What it does today

- Every signed-in page is wrapped by a guard. It reads one row per person that
  records which browser currently "owns" the account.
- If the row names a different browser and was refreshed in the last 90 seconds,
  a dialog appears: "Another session detected", with only two choices —
  "Sign out here" or "Use this device".
- The dialog cannot be dismissed. Clicking outside is deliberately ignored, and
  there is no close button and no Escape.
- The dialog can appear at any moment: the owning browser refreshes its claim
  every 30 seconds, and every other browser re-checks on window focus and on tab
  visibility change. So it can land in the middle of typing or saving.
- Its container stays mounted even when hidden, which is why clicks near the
  centre of the page can be swallowed with nothing visible.
- Tabs of the same browser share one id, so a second tab never triggers it; only
  a genuinely different browser or device does.

## What the rule was protecting against

There is no licensing or seat-count logic anywhere in the project that depends on
it — nothing breaks commercially if two sessions run. The only real protection it
gives is against one login being shared between several people (a shared clinic
account, or a password passed around), which would make the audit trail lie: the
audit row would name a person who was not the one acting.

That is a genuine concern for a clinical and money system, but it is an audit
concern, not a technical one — and locking the second device out is a blunt way
to address it, because it also hits the legitimate case of one clinician moving
between an operatory machine and a laptop.

## Proposed change

1. **Two sessions are allowed.** Stop treating a second browser as an error.
   Keep the ownership row, but use it as a record of where the account is signed
   in, not as a gate.
2. **Notice, not a lock.** Replace the blocking dialog with a dismissible notice:
   "Your account is also open on another device." Actions: "Dismiss", "Sign out
   the other device". Escape and click-away both close it.
3. **Never mid-action.** Suppress the notice entirely while any form submission,
   upload or save is in flight, and while a dialog or drawer is open; it waits and
   shows afterwards. Nothing appears on top of work in progress.
4. **Nothing invisible over the page.** The notice is unmounted when not shown,
   so it can never absorb a click.
5. **Once per session, not every 30 seconds.** Show it at most once per browser
   session unless the other device changes.
6. **Keep the audit honest instead.** Record device and session on the sensitive
   audit rows, and surface a "signed in on 2 devices" line on the person's row in
   Workspace Setup → People, so a shared login becomes visible to an
   administrator rather than being blocked at the door.

## What this gives up

If a password really is shared, both people can now work at once. The audit trail
stays truthful about *which device* acted, but the account name is the same for
both. Option 6 is what makes that detectable. If you would rather keep a hard
limit, the alternative is to keep the lock but make it dismissible for a grace
period and never let it interrupt a save — weaker on convenience, stronger on
account sharing.
