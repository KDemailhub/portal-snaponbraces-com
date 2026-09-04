# Case request wiring: service files, draft data, notifications

## What the live data says

- Rahul Ramesh has **two draft case requests** (created 3 Sep, 15:35 and 15:40). Nothing is lost or misplaced: both hold the service "Orthodontic Diagnosis Package + 3D simulation" (qty 1, rate 45) in the legacy `request_items` mirror, no patient link, zero case-level attachments.
- `case_service_attachments` is **completely empty** across the whole database — no service file was ever saved successfully by anyone yet.
- `case_request_items` has no rows for those drafts, because autosave only writes the case row; the structured item table is written only when "Save draft" / "Submit" is pressed.
- Notification/event wiring is healthy: `case_request.submitted` events exist and are `processed` (latest 3 Sep, processed 4 Sep). Rahul's rows never notified anyone because they were **never submitted** — they are still drafts.

## The three real gaps

1. **Service files are write-only.** `case_service_attachments` is read by exactly one component — the editor itself. The submitted/view surface (`SubmittedItemsCard`) and the Submitted Cases list file counts read only case-level `attachments`. So even a successful service upload disappears from view after submission. This is why "attachments show up, service files don't".
2. **Autosaved drafts lose detail.** The autosave mirror keeps only name/qty/rate/preset. Item code, unit, arch scope, tooth selection, parameters and notes are dropped, so reopening an autosaved draft looks emptier than what was typed.
3. **Silent upload failures.** Service upload shows a generic `Save failed: <name>` and still ends with a green "Attached to service" toast even when every row failed — so a permission or validation failure looks like success.

## Changes

### Make service files visible
- New `ServiceFilesStrip` component: reads `case_service_attachments` for a case + service index, signs private storage paths, renders image thumbnails / file chips (read-only).
- Render it inside each service card in `SubmittedItemsCard`; pass the case request id from `CaseSubmission` view mode.
- Submitted Cases list: include service-file counts in the per-row "N files" label so a case with service-only files no longer reads as having none.

### Preserve draft detail
- Enrich the autosave mirror in `buildDraftPayload` with the full item shape (item code, unit, arch scope, tooth selection, parameters, notes, sort order).
- Restore those fields in the legacy fallback loader, so reopening an autosaved draft shows exactly what was entered.

### Make failures loud
- Service upload: report the actual error message, count failures, and suppress the success toast when nothing was saved.

### Verification
- Upload a file to a service on a fresh draft, confirm a `case_service_attachments` row exists in live SQL, then submit and confirm the file renders on the view surface and is counted in the list.
- Submit a case and confirm a new `case_request.submitted` event reaches `processed` with in-app notifications and email rows, so the end-to-end alert path is proven on live data (not just on the older re-driven event).

## Notes

No schema or RLS changes are needed — the tables, policies and event reactions are already correct. The gaps are read-side wiring, draft fidelity, and error reporting.
