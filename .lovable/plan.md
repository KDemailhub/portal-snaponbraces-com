# Rendering + email delivery confirmation pass

Two things to close: prove every screen we built actually renders for the roles that
should see it, and prove message/notification emails leave the app correctly.

## What I already found (checked in the code and the live database)

1. **Shop is reachable, but hard to find and not shareable from the sharing screens.**
   - The menu does show *Shop* and *My orders*, and `/shop` is open to admin, accounts,
     reception, sales, coordinator, doctor, clinic, lab and staff users.
   - But the app-wide search/command list only knows *Storefront* and *My orders* —
     typing "shop" never offers the Shop page itself.
   - *Share price list* only appears for people allowed to manage the storefront. On the
     project sharing panel and the sharing audit page there is no shop price-list row at
     all, so a shared price list can't be reviewed, PIN-protected, expired or revoked from
     the same place as every other link. That matches what you saw.

2. **Emails are wired end to end.** Messages, remarks and events go through one path:
   the event fires, recipients are resolved (project people, records without a login,
   admins, chosen roles), then one in-app notice plus one email per person. 76 event
   types exist, 41 currently send email, and the branded templates for messages,
   remarks and events are all registered. What has *not* been proven is a real signed-in
   send for each family, which is what this pass will do.

## The pass

**A. Sharing the price list (one change)**
- Add the shop price list to the same sharing panel used for project links: one row per
  live price list showing who it was made for, whether it needs a PIN, when it expires,
  with the same set/replace PIN, change expiry, copy and revoke actions.
- Add those links to the sharing audit page so opens are visible alongside other links.
- Make *Shop* findable in search and the command list.

**B. Rendering walk (no behaviour change)**
Signed in for real, at desktop and phone width, open every surface we built and record
what renders: shop, my orders, public price list, estimates, invoices, receipts,
projects, plans, phases, journeys, sharing panel, production, inventory, lots, vendor
orders, organisations, workspace setup, people and access, notifications, messages,
admin exports and bulk load, health, identity, design system. Any screen that shows a
blank state where data exists, or fails silently, is reported with the exact screen.

**C. Email proof (send-by-send)**
- Direct message to a person who has a login: expect in-app notice + branded message email.
- Remark on a project: same, using the remark template.
- One event of each family with email switched on: project/case, plan, invoice or payment,
  appointment, shipment, low stock.
- One person without a login (a referring doctor or clinic record) to prove the fallback
  email to the record's own address.
- After each send, read the delivery record and the app's own send history, and report
  sent / suppressed / refused with the plain reason.

**D. Migration note**
Nothing in this pass hard-codes this workspace's sender. When you move to the original
workspace, the only thing that must be re-pointed is the verified sending address; every
template, event and recipient rule travels with the app. I'll list exactly what to check
after the move.

## Technical notes

- Sharing rows reuse `shop_links` + `shop-link.server.ts`; PIN/expiry/revoke follow the
  existing `ShareSettingsDialog` contract so each link keeps its own token.
- `nav-catalogue.ts` gains an `m.shop` entry; no route or role change.
- `AdminShareAudit.tsx` currently reads only `share_link_views`; shop link views join the
  same table, so this is a read addition, not a schema change.
- Email walk uses the existing `sendTemplateEmail` path and `email_send_log`; no template
  is recreated and the events receiver path is left untouched.
- Access parity snapshot before and after part A; stop if any cell moves.
