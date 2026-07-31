# Fix: Tools Library "Add Tool" cannot save

## What I found (verified against the live backend)

- The `tools` table currently holds **0 rows** — no tool has ever saved successfully.
- Table permissions, RLS policies, the private `tools` storage bucket and its admin upload/read policies all exist and are correct, so the blocker is in the upload form itself, not the backend.
- The form rejects anything outside a hard-coded extension list (`html, htm, css, js, json, png, jpg, jpeg, svg, webp, pdf, csv, txt, woff, woff2, zip`) with the prompt `Unsupported file type .xxx`, and it also blocks anything over 20 MB. Office files (`.docx`, `.xlsx`, `.pptx`), video, and audio are all refused — that matches the "prompt, cannot proceed" behaviour.
- Failures surface only as a small toast, and the audit-log write runs after save in the same try block, so an audit failure would also look like a save failure.
- Related gap: the category access card lists categories only from existing tools, so with an empty table there is nothing to grant, and the two lucide/category fields are free-text with no guidance.

## Fix plan

1. **Accept the real document set** — extend the allowed types to Office docs (`docx, xlsx, xlsm, pptx, doc, xls, ppt`), `gif`, `heic`, `mp4`, `webm`, `mp3`, `m4a`, `wav`, plus the existing web/app types, and keep the `accept` attribute on the file input in sync so the picker shows them.
2. **Raise and clarify the size cap** — bump to 50 MB, show the selected file's name and size inline, and state the limit next to the field instead of only failing on submit.
3. **Make errors legible** — replace the generic toast with an inline error block on the form that shows the exact backend/storage message, and never lose the form state on failure.
4. **Never let logging break a save** — move the `logAction` call out of the critical path (its own try/catch) so a save that succeeded is reported as success.
5. **Guard duplicate slugs** — if a slug already exists, append a numeric suffix instead of failing with a raw unique-constraint error.
6. **Cancel & exit** — add the standard cancel/discard control to the Add/Edit Tool dialog, consistent with the other editors.
7. **Category handling** — offer existing categories as a dropdown with a "new category" option, so category access grants line up with what is actually used.
8. **End-to-end verification** — after the fix, upload one document, one image and one HTML app through the real UI in a headless browser as an admin, confirm the rows land in `tools`, confirm each opens in the tool viewer via the signed-URL function, and confirm a non-admin sees only assigned tools.

## Notes on "confirm all modules are working"

A full-application sweep is a separate, much larger pass. I will run the typecheck plus the existing test suite and the project's own wiring/notification lint scripts as part of this change and report anything they flag, but I will not silently refactor unrelated modules in this pass. If you want another broad audit round after this, say so and I will scope it as its own plan.

If the prompt you saw was **not** "Unsupported file type" — for example a permission or "file too large" message — tell me the exact wording and I will adjust step 1/3 accordingly.
