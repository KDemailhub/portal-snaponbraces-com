# Full readiness sweep — walk every role, then every module, on phone and desktop

The remaining item from the last round is the eleven roles that have never been
walked signed in. That walk is also the right frame for everything else you
listed: almost every question ("can this person upload", "can they see the
watermark", "does the price show") is really "what happens when THIS kind of
person opens THAT screen". So the sweep is organised by role first, module
second, and every finding is recorded as one of: works, wrong wiring, missing,
or cosmetic.

Nothing here changes who can see what. Where a fix would change access, money
or history, it stops and is reported to you first as its own decision.

## How each check is done

Signed in as the actual role, in a real browser, at phone width and desktop
width, doing the thing — not reading the code and assuming. A screen counts as
passing only when: it opens, it shows real data or an honest "couldn't load /
nothing yet", the primary action completes, and the result is visible again
after a refresh.

## Phase 1 — the eleven roles (2 turns)

For each of doctor, clinic, lab, production, designer, dispatch, coordinator,
customer agent, accounts, sales and the default user: sign in, land on the home
screen, open the role's main journey end to end, and try one thing the role
should NOT be able to do. Output is one table row per role: landing correct,
journey completed, wrongly hidden, wrongly offered.

This is also where "roles/permissions wrong cross wiring" gets answered with
evidence instead of a matrix reading.

## Phase 2 — records, media and sharing (2 turns)

- Creating an account and giving it a role; the role's defaults matching what
  the person can actually do afterwards.
- Case request through to a created project; attachments on the request
  surviving conversion.
- Uploads: who may upload, who may see, who may download, whether the
  watermark appears when it should, and whether a download is refused when it
  should be.
- Project thumbnails: the default picture and the alternate rules.
- Companion and plan/phase link settings; shared-link media settings; guest
  remarks limits; appointment links.
- Consent templates: placeholders filling in, saving, and printing.

## Phase 3 — clinical and production chain (2 turns)

Voice to text and its dictionary, notes, plans and phases, aligner tracking,
send to production, stage progression, dispatch, and the automatic invoice and
stock movement at the end. Walked as one continuous case so a break shows up
where it happens rather than in isolation.

## Phase 4 — money, catalogue and stock (2 turns)

Billing, estimates, expenses, currency handling, receipts, storefront,
inventory, vendors, presets of every type, catalogue wiring, and the archive
behaviour. Read-only first; anything that would alter a figure is reported, not
changed.

## Phase 5 — the connective tissue (2 turns)

- Manage actions everywhere: edit, delete, archive, restore.
- Live search across modules.
- Knowledge base and the answering engine.
- Notification and email triggers, template management, internal and external
  messages and remarks.
- Organisations, Circles and workspace management, re-checked after all of the
  above.

Email sending stays untouched; only whether the app decides to send and to whom
is checked.

## Phase 6 — phone rendering pass and the closing report (1 turn)

Every module opened at phone width: nothing cut off, nothing unreachable, no
sideways scrolling, actions reachable with a thumb. Then one report listing
every finding by severity, what was fixed, what is left, and why.

## What gets fixed inside the sweep vs reported

Fixed immediately: crashes, a screen that can't open, a broken button, a wrong
label, anything cut off on a phone, a failure that still looks like an empty
list.

Reported first, not touched: anything that changes who can see or do something,
anything that changes a figure or a document that must stay as it was, and any
change to the shared record/organisation structure.

## Technical notes

- Role walks use real sign-ins driven through the browser, at 390px and 1280px,
  capturing console and network errors per screen; parity fingerprint
  (`access_parity_probe`, currently 2,247 cells / 435 grants) is taken before
  and after every phase and must be identical unless a change was approved.
- Guards (`scripts/lint-*.mjs`), typecheck, tests and the build run at the end
  of each phase; baselines are never raised silently.
- Findings are appended to `roadmap.md` per phase so the list survives between
  turns; the closing report lands in `docs/`.
- Total estimate: about 11 turns. Each phase ends with a short summary so you
  can redirect before the next one starts.
