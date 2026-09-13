# Production status — open patterns and known gaps

## PATTERN 1 — Two writers, one reader (recurring, not caught by any guard)

**Shape of the failure.** Two independent code paths write the *same concept* in
*different shapes*. One reader is written against one shape only. Nothing fails
at write time; the break surfaces later, on read, often as a crash or an empty
screen, and only for the rows written by the second writer.

**Instances found so far (three):**

1. **Message attachments.** Case chat wrote `{ name, url, type, size }`; the
   direct-message composer wrote `{ asset_id, name, mime, size, storage_path }`.
   The thread renderer only understood the first, so
   `att.type.startsWith('image/')` threw and took the entire thread view down
   for any message written by the second composer.
   Fixed by a tolerant normaliser (`src/lib/message-attachment-view.ts`) plus a
   per-attachment renderer that degrades to "unavailable" instead of throwing.
2. **Direct messages stored with no thread id.** One writer recorded a thread
   key; the other left it null, so the detail view could never match the row the
   list view had shown.
3. **List query inventing a key the detail query could never match.** The
   list built a synthetic identifier; the detail query looked the real one up.

**Why the guards miss it.** All seven lint guards inspect *one* file or *one*
query at a time: uncapped queries, soft delete, schema drift, searchable
selects, notification coverage/links, offline cache, service worker, project
surfaces. None of them compares *two writers of the same field* against *the
readers of that field*, so a shape disagreement is invisible to every one of
them. It has been found three times by accident, never by a check.

**How it should be checked deliberately (not yet built).** For each shared
payload column written from more than one place — `communications.attachments`,
`communications.related_type` / `related_id`, `case_requests.attachments`,
`assets.tags`, event payloads in `domain_events` — assert that:

- every writer produces a shape the *declared* normaliser accepts, and
- every reader goes through that normaliser rather than reading raw fields.

Until such a guard exists, treat any newly shared JSON column as a review item:
name the single normaliser first, then let both writers and all readers use it.

**Rule adopted meanwhile.** A reader of a multi-writer payload must never throw
on an unexpected shape. Render what is understood, mark the rest unavailable,
and keep the surrounding record visible.
