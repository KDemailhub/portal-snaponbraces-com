# Direct messages: reply link, typed addresses, longer file links

## Answers to your questions

- Files go as **private download links** in the email, not as real attached files — Lovable's email service does not support attachments. The link opens the file directly, no sign-in needed.
- The 7-day life was my own safety choice, not a limit. Changing it to **30 days**.
- Sending to a typed address is not possible today. Adding it, admins only.
- Replying by email into the app needs a mail-receiving service, which we are not adding. Instead each email gets a **Reply button** that opens a private, single-thread page.

## What will change

### 1. File links live 30 days
Same private links, valid for 30 days instead of 7. The email says when the link expires.

### 2. Admins can type an email address
In the New Message recipient box, the search now matches people, records **and their email addresses**. For admins and super-admins only, typing a full address that matches nothing offers "Send to this address".

When used, a lightweight contact record is created (name from the typed name or the address, type "Contact", marked as created from a message) so the address is reusable, appears in the recipient list next time, and shows in reports. If that address is later attached to a login or an existing record, past and future messages follow it automatically, because the contact record is what messages point at.

Non-admins see no typing option — they pick from existing people and records, as today.

### 3. Reply button in the email — no login needed
Every message email gets a "Reply to this message" button carrying a private one-off code for that thread and that recipient. It opens a small page showing the thread and a reply box (text plus file upload). The reply appears in Messages as a normal reply from that person, and everyone else on the thread gets their own email copy.

Guardrails, so nothing random reaches Messages:
- The code only exists for someone we already emailed, and only for that one thread.
- No code, wrong code, expired code, or revoked thread — the page just says the link is no longer valid, and nothing is created.
- The page can only add replies to that one thread. It cannot start a new thread, cannot see other threads, projects, invoices or people.
- Codes expire (30 days, matching the file links) and can be revoked per thread.
- Reply rate is capped per code, so a leaked link cannot be used to flood the thread.

Nobody can create a message in the app by sending mail from outside — there is no receiving address at all.

## Implications and risks, plainly

- **Clutter**: replies can only land in a thread the app itself started, from an address the app itself emailed. Nothing else can create a message.
- **Link sharing**: anyone forwarded a reply link could post a reply as that recipient for 30 days. Same trade-off as the existing companion links; revoke the thread to kill it. A PIN can be added later if you want it stricter.
- **Contacts list growth**: typed addresses create contact records, so the records list grows over time. They are marked as message-created and can be merged into a real record later.
- **Other modules**: messages, notifications and the records/CRM list are touched. Projects, billing, production and access rules are untouched; no access rule changes and no financial history changes.
- **Email delivery** still waits on your other workspace's sending address; all of this works the moment that is in place.

## Technical notes

- `LINK_TTL_SECONDS` in `direct-message-email.server.ts` -> 30 days; template wording follows.
- New table `message_reply_tokens` (communication id, recipient email, contact/user id, token hash, expiry, revoked, use count) with grants, RLS admin-read-only, and a security-definer resolver; token is never selectable by the client.
- New public route for the reply page, plus a server function that validates the token, inserts the reply into `communications` with the inherited `recipient_ids`, links uploads via `linkAssetToMessage`, and fans out emails through `handleSendTransactionalEmail`.
- Typed-address path inserts a `settings_entities` row (`entity_type` 'Contact', source flag) gated on admin, then treats it as the existing entity recipient kind; `Messages.tsx` search extended to match email.
- Reply page reads only the one thread through the definer function; no direct table access from the public route.
