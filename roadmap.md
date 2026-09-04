# Roadmap — notifications & pre-project history

Approved order (revised by user 2026-09-04):

1. [done] Shared link builder for every notification/alert target + build-time guard that fails when a link has no matching page.
2. [done] Notification template hygiene screen (moved up from #6):
   - a. Live search over key/title/body + filters (has active rule / cannot fire / never fired / fired recently); show last-fired date and fire count per row.
   - b. [reported] Completeness audit: Event Type dropdown vs events actually emitted; placeholders offered vs payload fields available.
3. [done] Absolute (site-prefixed) links in email action buttons.
4. [done] Notify the submitter in-app on their own submission; notify assigned staff.
5. [done] Project timeline join for pre-project case-request history + backfill project id on historical `case_request.submitted` events.
