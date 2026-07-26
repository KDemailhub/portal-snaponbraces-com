## Goal

Turn the one-shot estimate builder into a full estimate lifecycle: client-first creation, a managed list, edit/duplicate/delete rules, a branded shareable document, and a share link that becomes the printable unpaid invoice the moment the client approves.

## 1. Client autocomplete (the broken bit)

Today only the **Project** field searches; the "Client details" block is plain text inputs, which is why typing there shows no dropdown.

- Add a **Client** live-search above client details, querying `settings_entities` (company, clinic, doctor, lab; `is_deleted = false`) by name, contact person, email, phone.
- Results show name + type badge + city. Picking one auto-fills name, email, phone, address (address/city/state/country joined), GST, contact person, and the entity type/id (stored in `client_details` so chips can link back to CRM).
- Project stays as-is and optional; picking a project pre-selects its linked client via the existing CRM resolver (company > clinic > doctor priority) but the client remains independently editable/replaceable.
- Free-text client entry still allowed for one-off clients.

## 2. Estimates list

- New **Estimates** tab in `BillingTabs` → `/billing/estimates`, plus a card/table list reusing the Billing list patterns (search across client, project, doctor, clinic, company, estimate number; status + date filters; list/grid toggle).
- Each row/card shows: estimate number, client, project chip, total, created/valid-until, and two status signals:
  - **Stage**: Draft / Sent / Approved / Rejected / Expired
  - **Converted**: "→ INV-xxxx" chip linking to the child invoice when one exists (`invoices.parent_invoice_id`).
- Row actions, gated by stage:
  - Draft/Sent → Edit, Duplicate, Copy share link, Delete
  - Approved/Rejected → View (read-only), Duplicate, Open invoice. No edit, no delete — locked, managed from the invoice onward.

## 3. Edit / duplicate / delete

- Route `/billing/estimate/:id` reuses the builder in edit mode (loads the row, saves via update, re-emits `estimate.updated`). Editing a *sent* estimate keeps the same share token so the client's link stays live.
- **Duplicate**: clones lines, client/merchant blocks, dynamic flag; new EST number, status draft, no share token, no parent link.
- **Delete**: soft delete for drafts/sent (same `is_deleted` pattern as invoices), blocked with a clear message once approved.

## 4. Share link document

Bring the public page to the layout you attached:

- Header: merchant block (org profile — name, address, GST, contact, logo) on one side, "Billed to" client block on the other, estimate number, date, validity.
- Items table with image thumbnails → lightbox (already built), totals block.
- Terms & Conditions section from the org profile / estimate snapshot.
- Dynamic mode: each line gets explicit **✓ / ✗** buttons (not a bare checkbox) plus an editable accepted-quantity field on ticked lines; totals recompute live so the client sees exactly what they are approving.
- Comment box next to Approve / Reject.

## 5. Approve → invoice on the same link

- On approve, `estimate-decide` (already service-role) creates the final invoice `status = unpaid` containing only ticked lines at accepted quantities, copies client/merchant/T&C snapshots, and stamps the estimate `approved` + locked.
- The **same share token stays valid**: after approval the public page re-renders as the **Invoice** view (invoice number, unpaid badge, only accepted items) with a **Print / Save as PDF** action using the existing invoice print styles.
- In the app the invoice appears in the Billing list immediately (realtime already subscribed) so staff mark it paid through the normal flow; receipts, ledger and expenses then behave as usual.

## 6. Internal comments thread

- Client comments from approve/reject/modify land in an **internal notes thread** on the estimate (`client_details.internal_notes`, already the storage shape) and are copied to the child invoice.
- Render as a proper timeline card ("Client notes — internal") on both the estimate editor and the invoice editor: author = client, timestamp, decision tag. Never printed, never on the public document.
- Each new client comment emits a domain event so the existing notification/email dispatcher alerts the estimate owner.

## 7. Wiring sweep

- Relational chips on estimate rows/detail: project, doctor, clinic, company, source case, child invoice — all navigable via `RelationalChip`.
- Estimate events registered in the event/notification template map (`estimate.sent`, `.approved`, `.rejected`, `.commented`) so emails fire through the existing Lovable transactional path — no new provider.
- Command palette + sidebar get "Estimates" alongside "New Estimate".
- Billing list keeps excluding `type = 'estimate'` rows so there is no duplication between the two tabs.

## Technical notes

- No new tables: estimates remain `invoices` rows with `type = 'estimate'`, chained by `parent_invoice_id`. Any migration would be limited to an index on `(type, is_deleted, created_at)` for the list.
- Public page reads via the existing anon share-token RLS policy; all state transitions stay in the `estimate-decide` edge function under service role.
- Accepted-quantity changes are validated server-side against the original line ids so a client cannot inject or reprice lines.
