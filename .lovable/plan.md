# Share links: fix the PIN refusal, then finish the export work

## What I found (checked live, not assumed)

There are **three** public link families, and they do not all use the same token:

| Link | Address | Token lives on | Where its PIN/expiry is set |
|---|---|---|---|
| Companion mini-app | `/p/<token>` | the project | "Companion link settings" |
| Journey timeline | `/journey/<token>` | **the same project token** | "Companion link settings" (same place) |
| Phase link | `/phase/<token>` | the phase | "Phase share link settings" |
| Plan report | `/report/<token>` | the plan | "Plan share link settings" |

So your assumption is correct: the Journey link and the Companion link are **one link with two views**, and one settings panel governs both. Nothing on screen says that — which is the confusion.

### Why the PIN said "forbidden"

The companion PIN action is the only project action that does not recognise a platform administrator. Every other path — opening the project, editing it, setting a phase or plan PIN — allows an administrator explicitly; this one checks only "is this person attached to the project". Your four real projects are attached to Apeksha, not to you, so the phase PIN saved and the companion PIN was refused. It is a rule gap, not a code bug, and not something you did.

Three other actions share the same gap and will misbehave the same way for an administrator: issuing a capture token, and the two "unbilled / unquoted" registers (which quietly show an administrator fewer rows than exist).

### Two more defects found while checking

- In the phase settings panel, **Copy current link** builds a Journey address around a phase token, so the copied link cannot open. The "Phase Link" button on the project page builds the correct one — two buttons, two different links.
- In the relationship rail, **Open journey** passes an internal record number instead of a share token, so it always lands on "link not found".

## What I will do

**Turn 1 — the PIN refusal and the link wiring (one access change, verified in the browser)**
- Allow a platform administrator to set or clear a companion PIN, matching every other project action. No other rule changes; access snapshot taken before and after, and I stop if any other cell moves.
- Same alignment for capture-token issuing and the two registers, so an administrator sees the full list.
- Fix the phase panel's copy button to produce `/phase/<token>`, and the rail's "Open journey" to use the project's share token.
- Make the panel say plainly what it governs: "This PIN protects both the companion mini-app and the Journey timeline — they are the same link." Phase and plan panels get the equivalent one-liner naming which view they protect.
- Then in the browser: set a PIN on Rahul's companion link, open both `/p/` and `/journey/` and confirm both ask for it; set a phase PIN, copy the phase link, confirm it opens; confirm the plan report still behaves as before.

**Turn 2 — the bulk loader** (the pending step from the approved export plan): one screen next to the export that takes the ZIP or a single CSV, shows per sheet how many rows would be created, updated, and skipped with the reason, and only writes after you approve — through the app's existing guarded paths, for the 24 loadable sheets.

**Turn 3 — the selective cleanup counts**: I re-print exactly what goes and what stays from live data, and delete nothing until you confirm.

## Question for you

Do you want the **Journey timeline** to become its own link with its own PIN and expiry, separate from the Companion link? Today they share one token, so revoking one revokes both. Keeping them shared is simpler and is what the app was built around; separating them is a real change to how links are issued. My recommendation: keep them shared and just label it clearly (as above).
