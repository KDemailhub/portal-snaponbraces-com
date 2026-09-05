# Visual hierarchy — proposal (nothing applied)

Refinement, not restyle. No new palette, no new fonts. Every rule below lands in
a shared primitive so the 112 pages inherit it instead of being edited one by one.
Existing tokens (`--card`, `--muted`, `--border`, `--warning`, `--info`,
`--destructive`, `--radius`) and existing components (`StatusBadge`,
`SubmitButton`, `SearchableSelect`, `EmptyState`, `Card`, `Accordion`) stay.

---

## 1. The four states — one prop, not four hand-built looks

Today "read-only" is expressed differently on almost every tab: sometimes a
disabled input, sometimes plain text, sometimes a greyed button with no reason
given. Proposal: one state vocabulary, rendered by two new primitives.

| State | Looks like | Says what |
|---|---|---|
| **editable** | normal input, `--input` border, focus ring | nothing extra |
| **read-only** | no box: label above, value in `--foreground`, thin left rule in `--border`. Never a disabled input | nothing extra; the absence of a box IS the signal |
| **not-permitted** | value as read-only **plus** a small lock glyph with a text reason on hover/tap | "Only a Platform Admin can change this" — always names who can |
| **busy** | field/row dims to 60%, keeps its box, spinner replaces the trailing affordance | present-tense verb ("Saving…") |

New primitives:
- `<Field state="editable|readonly|denied|busy" label reason>` — wraps input or value.
- `<StateSurface state>` — same four states for a whole card or section, so a
  read-only invoice card does not need 14 individually disabled controls.

`SubmitButton` already owns *busy* and offline/impersonation refusal; it gains
`deniedReason` so a not-permitted action shows the reason instead of a dead
button. Rule: **a disabled control must always carry a reason.**

---

## 2. Depth: page > section > card > row

Four levels, distinguished by *one* variable each — not by shadow stacking.

```
PAGE      bg --background · h1 21px/600 heading font · breadcrumb + status + primary action
 SECTION  no background · label 11px uppercase tracked --muted-foreground · hairline above
  CARD    bg --card · 1px --border · radius-lg · NO shadow at rest, shadow-sm on hover if clickable
   ROW    inside card · separated by border-b only · 44px min height · hover bg --muted/40
```

Rules that stop the current drift:
- Cards never nest inside cards. A card inside a card becomes a **row group**
  (heading row + rows), same content, one less border.
- One and only one primary (filled) button per page — in the page header.
  Everything else is `outline`, `ghost`, or a menu item.
- Shadows are reserved for *floating* things (dialog, popover, sheet). A resting
  card has a border, not a shadow. This alone removes most of the visual noise.

New primitives: `<PageHeader>`, `<Section>`, `<ContentCard>`, `<DataRow>`.

---

## 3. Collapsed sections announce themselves

Current collapsed sections look identical whether they hold 0 or 40 items, so
people miss content. Proposal — a collapsed section header always shows:

`▸  ATTACHMENTS · 13 · 2 added today`

- count badge (muted pill) — always, even when 0 ("None yet", not blank)
- one-line summary of the newest/most important item when collapsed
- a dot in `--warning` if it contains something needing attention
- collapsed state persists per user per section, so the same page reopens as left
- **never** auto-collapse a section that contains an error or an unsaved edit

Primitive: `<CollapsibleSection count summary attention>` wrapping `Accordion`.

---

## 4. Message tone — four, visually distinct, never a toast for a rule

| Tone | Token | Where | Example |
|---|---|---|---|
| informational | `--muted` bg, `--muted-foreground` text | under a field or section | "Rates are frozen once the invoice is issued." |
| instruction | `--info` tint, left rule, small step marker | top of a form/step | "Add at least one service before submitting." |
| warning | `--warning` tint, triangle | inline, above the action it concerns | "This clinic has 3 open cases. Renaming affects all of them." |
| error | `--destructive` tint, solid left rule, persistent | attached to the field or action that failed | "Could not save — the amount must be greater than 0." |

Rules: errors and warnings appear **next to the thing they are about** and stay
until resolved; toasts are for confirmations of completed actions only. Every
message ends with an action or a named who ("ask your administrator", "open the
case"). Primitive: `<Notice tone>`.

---

## 5. Clickable vs static — extend the chip rule everywhere

Existing chip rule (patient chip) generalised into `<RefChip>`:

- clickable: `--foreground` text, underline on hover, cursor pointer, chevron on
  hover only, focus ring, real `<Link>` so middle-click works
- static: `--muted-foreground`, no underline ever, `cursor-default`
- masked/opaque (hidden embed URLs): no href, small shield glyph, tooltip "opens
  in a protected viewer"

Same rule for table cells and rows: a whole row is clickable only if the entire
row navigates to one place; otherwise only the name cell is a link. No more rows
where half the cell is a link and half is not.

---

## 6. Action rows on content cards — solved in the primitive

The real defect: invoices, cases and production jobs each render up to six
actions crowded top-right, destructive sitting beside routine, four of them
icon-only with no accessible label. One primitive fixes all three.

`<CardActions primary secondary destructive>` with a fixed contract:

1. **At most two** visible actions on a card — the primary action and at most one
   frequent secondary. Everything else goes into a single `⋯` menu.
2. **Destructive actions live only inside the `⋯` menu**, in a separated group at
   the bottom, in `--destructive` text, and always route through
   `ConfirmDialog`/`DeleteImpactDialog`. Never a bare inline icon.
3. **No icon-only action without a label.** Icon-only is permitted only with
   `aria-label` + tooltip, and only for the 3 universal verbs (open, download,
   copy). Everything else shows text at `sm:` and up.
4. Order is fixed app-wide: view · edit · share · download · ⋯(everything else,
   then destructive). Same order on every module, so muscle memory transfers.
5. Actions are right-aligned in the card header, never mixed into the title line
   on narrow screens (see below).

Applied once in `ContentCard`, this changes invoices, cases and production jobs
without touching their page code.

---

## 7. Mobile / narrow viewport — the same rules, degraded predictably

- Header rows use `grid-cols-[minmax(0,1fr)_auto]` with `min-w-0` + `truncate`,
  promoting to flex at `sm:` (project convention already documented).
- On `<sm`: card actions collapse to **one** primary + `⋯`. The action bar moves
  below the title, full-width, 44px targets.
- Tables become stacked `DataRow` cards below `md:` — label above value, no
  horizontal scroll for the primary reading path (wide financial tables keep a
  deliberate scroll container with a sticky first column).
- Page-level primary action becomes a bottom-anchored bar on forms so it is
  reachable with a thumb; existing `BottomDockPanel` is reused, not replaced.
- Section labels stay visible when collapsed; nothing depends on hover on touch —
  every hover affordance has a tap equivalent (chevron always visible on `<sm`).

---

## Example screens

### A. Invoice detail — today vs proposed

```text
TODAY                                             PROPOSED
┌────────────────────────────────────────┐        ┌──────────────────────────────────────────┐
│ INV-2026-0032   [✎][⇩][⎘][🗑][✉][↗]   │        │ Billing / INV-2026-0032        [Draft]   │
│ ┌──────── card in card ─────────────┐  │        │ Rahul Ramesh · ₹45.00      [Issue] [⋯]  │
│ │ ┌── another card ──┐              │  │        ├──────────────────────────────────────────┤
│ │ │ amount (disabled input)         │  │        │ AMOUNT                                   │
│ │ └──────────────────┘              │  │        │  Total          ₹45.00                   │
│ └───────────────────────────────────┘  │        │  Rate  🔒 frozen once issued             │
│ ▸ Attachments                          │        │ ▸ ATTACHMENTS · 13 · 2 added today       │
└────────────────────────────────────────┘        └──────────────────────────────────────────┘
6 crowded icons, delete inline, card-in-card,     2 actions + ⋯, delete inside ⋯ behind the
disabled inputs with no reason                    impact dialog, read-only shown as values
```

### B. A person with no access (zero-access panel)

```text
┌────────────────────────────────────────────────────────┐
│ Dr. Kavita Kumar                       [Member]        │  page header
├────────────────────────────────────────────────────────┤
│ ACCESS                                     0 projects  │  section label + count
│ ┌────────────────────────────────────────────────────┐ │
│ │ ℹ You're linked to Dr. Kavita Kumar, but there are │ │  informational tone
│ │   no cases under it yet. They'll appear here as    │ │
│ │   they are created.                                │ │
│ └────────────────────────────────────────────────────┘ │
│ Linked record   Dr. Kavita Kumar  →                    │  clickable RefChip
│ Circle          Kavita Kumar (auto)                    │  static
│ Org role        Member  🔒 only an org owner can change │  not-permitted + who
└────────────────────────────────────────────────────────┘
```

### C. Production job card on a phone (`<sm`)

```text
┌──────────────────────────────┐
│ JOB-0184          [Printing] │  title truncates, status keeps its width
│ Rahul Ramesh · Aligner       │
│ ▸ STAGES · 4 · next: Trim    │  collapsed section announces itself
│ ⚠ Due today                  │  warning inline, above the action
│ ┌──────────────┐ ┌─────┐     │
│ │ Advance stage│ │  ⋯  │     │  one primary + menu, 44px targets
│ └──────────────┘ └─────┘     │
└──────────────────────────────┘
```

---

## What would be built if approved (no page rewrites)

New/extended shared primitives only:
`PageHeader`, `Section`, `ContentCard` + `CardActions`, `DataRow`, `Field`,
`StateSurface`, `Notice`, `RefChip`, `CollapsibleSection`; `SubmitButton` gains
`deniedReason`. Then a lint guard (same shape as the searchable-select guard)
with a frozen baseline, so pages migrate onto the primitives over time and no
new page can hand-roll a card header, an icon-only action, or a disabled control
without a reason.

Zero behaviour change, zero access change, no data or policy edits.
