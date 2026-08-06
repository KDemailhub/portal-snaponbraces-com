# Security Fix Pass — keep sharing and role access intact

Four of the seven reported issues are already fixed in the current code; the scan report is stale for those. One is a real, serious hole in invoice/estimate share links. Two are database hygiene warnings.

## 1. Real hole: anyone can read every invoice (must fix)

Today the database rule for public access says: "allow reading an invoice if it has *any* share token and hasn't expired." Because every invoice gets a token automatically, that effectively means **anyone on the internet can list all invoices** — patient names, amounts, GST/bank details, and even the share PIN that is supposed to protect the link.

Example of the implication: a stranger can query the billing table with the public app key and download your whole revenue book without ever having a share link.

Fix, without breaking the client-facing estimate link:

- Add a public endpoint `estimate-resolve` (no login required) that takes only the token, looks the document up server-side with elevated rights, checks the token matches exactly, checks expiry, checks the PIN when one is set, and returns only the fields the client page needs. The PIN itself is never sent back.
- Point the public estimate page (`src/pages/PublicEstimate.tsx`) at that endpoint instead of reading the billing table directly. Approved-estimate → child invoice display keeps working because the same endpoint returns it.
- Then remove the "Public can read invoices via share_token" rule. Staff/role access rules (admin, owner, care-team via `can_access_patient`) are untouched, so nothing changes for logged-in users.
- Log each view into `share_link_views` like the plan share links already do, so you keep the audit trail.

Nothing else in the app reads invoices anonymously (checked), so this is the only page affected.

## 2. Database hygiene warnings

- Set a fixed `search_path` on the four email-queue functions (`enqueue_email`, `read_email_batch`, `delete_email`, `move_to_dlq`). No behaviour change.
- Trusted-function execute rights: instead of a blanket change (which would break public booking, share links and capture tokens), audit which trusted functions are actually needed by not-logged-in visitors — public booking slots, booking creation, share-token validation, capture-token resolution — keep those, and withdraw anonymous execute rights from the rest. Signed-in access stays as-is. Each removal is checked against the public pages first so no public flow breaks.

## 3. Already fixed — will be marked resolved with an explanation

- `ensure-root-admin` now requires a signed-in caller (verified in code).
- `auto-tag-image`, `ai-clinical-notes`, `transcribe-audio`, `parse-document`, `classify-intent` all reject requests without a bearer token and enforce per-user AI spend caps.
- `ai-capture-review` already filters captures by `user_id`, so one user cannot read another's capture.

## Verification

- Open a real estimate share link (unauthenticated) and confirm: document renders, PIN gate works, item toggles and approve/decline still work, approved link shows the converted invoice, print layout unchanged.
- Confirm an anonymous query against the billing table now returns nothing.
- Confirm a logged-in admin, an owner user, and a care-team user can each still open their invoices.
- Run the test suite and typecheck.

## Question for you

The PIN on estimate links: today the page can technically see the PIN. After the fix, PIN checking happens on the server, so a wrong PIN returns "invalid PIN" instead of silently loading. That is the safer behaviour — I will implement it that way unless you prefer PIN-free links.
