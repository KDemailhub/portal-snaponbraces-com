# Quick Capture on the go + bulk media download

## What the screenshot buttons do
On **Global Assets** (admin only), "All Viewable" and "All DL" are bulk permission switches, not downloads: they flip `is_viewable` / `is_downloadable` to true for **every asset currently matching your filters**. Nothing gets downloaded. They will be relabelled ("Mark all viewable" / "Mark all downloadable") with a confirm step showing the count, because today one tap silently changes permissions on hundreds of files.

## What already exists
- Quick Capture sheet: intent chips, note + dictation, teeth chart, multi-file attach, labels, optional patient hint, event name/session grouping.
- Inbox triage with search, date range, session rename/split, and attach-to destinations (patient assets, finding, case request, plan section, phase note, message, clinical note, appointment, production job, invoice).
- Patient search and attach already run through row-level security, so each user only ever sees projects they are allowed to see.

## What is missing (this plan)
### 1. Camera capture on mobile
- Add a **Camera** button next to "Add files" that opens the phone camera directly (rear camera, multi-shot: shoot, return, shoot again — thumbnails stack up in the sheet).
- Each shot gets a live thumbnail, remove button, and a shot counter.

### 2. Naming prefix so files are findable later
- New **File prefix** field in the capture sheet, auto-suggested from context:
  - existing patient picked -> prefix = patient name/code
  - no patient yet -> prefix = whatever name you type (e.g. an unregistered patient's name)
- Optional **Series** chip row (Pre / Post / Mid / Ortho / X-ray / custom) appended after the prefix.
- Saved file names become `PREFIX_SERIES_YYYYMMDD-HHMM_01.jpg` and increment across the batch, so a patient's photos always sort together.
- The prefix is also stored as a label, so typing that name in Inbox search or Global Assets search finds every file from that session.

### 3. Auto-tagging when the patient gets registered
- When a capture has a text prefix but no linked project, it stays in the Inbox as "unlinked".
- Attaching later (existing flow) will now also **rename the stored files** to the real project prefix and carry the series label across, so nothing has to be re-uploaded or re-named by hand.
- Inbox gets an "Unlinked" quick filter so on-the-go dumps are easy to clear at the end of the day.

### 4. Access safety (unchanged behaviour, verified)
- Patient picker, attach destinations and asset writes keep using the existing per-role rules: users only see and tag projects they already have access to; captures stay private to their owner (admins see all).
- No new public or anonymous access is added.

### 5. Admin bulk download with prefix
- On Global Assets, for selected files (or the whole filtered set), a **Download selected** action that zips the files and lets you set a **filename prefix**; every file inside the zip is named `PREFIX_originalname.ext`, with duplicates de-duplicated by an index.
- Respects download permissions and skips non-downloadable/synthetic rows, reporting how many were skipped.
- Zip is built client-side with the JSZip library already in the project.

## Technical notes
- `QuickCaptureSheet.tsx`: second file input with `capture="environment"`, prefix/series state, filename builder shared with the upload loop (`uploadAsset` gets the renamed `File`).
- New helper `src/lib/capture-naming.ts` for prefix/series/sequence naming, used by both capture upload and attach-time rename.
- `AttachToDialog.tsx`: on attach, update `assets.original_name` and `quick_capture_attachments.file_name` to the project prefix; keep storage paths untouched (no re-upload).
- `GlobalAssets.tsx`: relabel the two bulk permission buttons + confirm dialog; add `BulkDownloadDialog` using JSZip and signed URLs via the existing asset-url helper.
- No schema changes needed; prefix/series ride on existing `labels` and `event_name`.
