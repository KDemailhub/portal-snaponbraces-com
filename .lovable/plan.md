# Verified findings + fix plan (4 items + upload caps)

## What I checked against the live database, not the changelog

| Claim | Reality |
|---|---|
| 1. Two rival "last updated" trigger functions (`touch_updated_at` + `update_updated_at_column`) | **Already one.** `touch_updated_at` does not exist in the database at all. There are 27 triggers, all on `update_updated_at_column`: 26 on our own tables, 1 on Supabase's internal storage table (not ours to touch). Nothing to consolidate. |
| 2. Four email queue functions missing `search_path` | **Already fixed.** `enqueue_email`, `delete_email`, `move_to_dlq`, `read_email_batch` all carry `search_path = public, pgmq`. |
| 3. No storage bucket has a size limit or file-type allow-list | **True.** All six buckets (`case-files`, `patient-portal-photos`, `product-images`, `branding`, `kb-assets`, `tools`) are unrestricted. |
| 4. Anonymous companion-link photo upload broken by `ppp_staff_write` | **Not broken.** The companion page no longer writes to storage directly. `src/pages/PatientPortalPublic.tsx` posts the image to the server function `portalPhotoUpload` (`src/lib/portal-photo-upload.functions.ts` → `.server.ts`), which validates the share token (not revoked, not expired), rate limits (20 uploads / 10 min per link), checks type and 8 MB size, then stores with the service role — which bypasses the policy. Staff then read it back through a signed URL. The aligner-confirm link works the same way. The only other anonymous-looking page, `/snap/:token`, deliberately requires login before writing. |
| Uncapped list queries "257" | Our own linter counts **281** today. Rising, yes. |

So items 1, 2 and 4 need **no change**. Items 3 and the two upload caps are real work.

---

## Item 3 — Storage limits

1. WHAT CHANGES — Each file store gets a maximum file size and a list of allowed file types, so nobody can upload a 2 GB video or an executable into a patient folder.
2. WHO NOTICES — Anyone uploading: staff on the project Files/Assets tab, product photos in Storefront, admin branding/knowledge-base uploads, and patients on a companion link. An oversized or wrong-type file is refused with a clear message instead of silently succeeding.
3. WHAT BREAKS IF WRONG — If a limit is set too low or a legitimate type is left off the list, a genuine upload (a large scan, a DICOM-ish export, a HEIC phone photo) gets rejected and the person thinks the app is broken. No existing file is affected.
4. REVERSIBLE? — Yes, immediately. It is one setting per bucket; raising a limit or adding a type takes seconds and applies to the next upload.
5. WHAT IT COSTS ME LATER — Small: when a new file type becomes part of your workflow, someone must add it to the list once.
6. YOUR RECOMMENDATION — Do it. Proposed: patient photos 15 MB (images only), case files 50 MB (images, PDF, ZIP, plain docs, STL/PLY), product images 10 MB, branding 5 MB, knowledge-base 25 MB, tools 25 MB. Existing files untouched.

## Item 4' — 100 MB total per project, and per shared link

1. WHAT CHANGES — Each project gets a 100 MB total storage budget across all its files; the same 100 MB cap applies to everything uploaded through a shareable/companion link for that project. Once full, further uploads are refused with the current usage shown.
2. WHO NOTICES — Staff on the project Files tab and patients on the companion link see remaining space, and a clear "project storage full (100 MB)" refusal at the limit.
3. WHAT BREAKS IF WRONG — A busy real case (many photos plus scans) hits the ceiling mid-treatment and staff cannot attach a needed record until someone deletes files or raises the cap. That is a workflow stall, not data loss.
4. REVERSIBLE? — Yes. The number lives in one place per project and there is a global default; raising it is instant and retroactive.
5. WHAT IT COSTS ME LATER — You will occasionally need to grant exceptions for heavy cases, and someone should watch which projects sit near the limit.
6. YOUR RECOMMENDATION — Do it, but as a **100 MB soft default with an admin override per project**, and warn at 80%. A hard, unraisable cap on a clinical record is the kind of rule that eventually blocks care.

## Guard against new uncapped queries

1. WHAT CHANGES — A check runs on every build that counts unlimited "fetch the whole table" queries and fails if the number goes **up**. The existing 281 stay allowed for now and can be paid down gradually.
2. WHO NOTICES — Nobody using the app. Only whoever is building it, at build time.
3. WHAT BREAKS IF WRONG — A false alarm blocks a build until the number is corrected — minutes, and the baseline can be nudged.
4. REVERSIBLE? — Yes, delete one line from the build config.
5. WHAT IT COSTS ME LATER — Almost nothing, and it stops the backlog growing while we shrink it.
6. YOUR RECOMMENDATION — Do it now, before touching the 281. A leaking bucket should be plugged before bailing.

---

## Technical steps

**Storage limits (one migration)** — `update storage.buckets set file_size_limit = …, allowed_mime_types = …` per bucket, with the values above. Applies to future uploads only.

**Per-project 100 MB quota**
- `assets.file_size` already records bytes, so usage is a `sum(file_size)` per `patient_id`; companion uploads insert through the same path.
- Add `public.project_storage_limit_bytes` app setting (default 104857600) plus an optional `patients.storage_limit_bytes` override, and a `public.project_storage_usage(_patient_id)` SQL function.
- Enforce in two places: `src/services/assets.ts` (staff uploads) and `src/lib/portal-photo-upload.server.ts` (anonymous link uploads, which is the only path that can bypass client checks), both refusing with a typed `quota_exceeded` error.
- UI: usage bar + remaining space on the project Files tab and on the companion upload card; 80% warning toast.

**Uncapped-query ratchet** — add `scripts/lint-uncapped-queries.mjs --max=<baseline>` support, commit the current count as the baseline, and call it from the build script so any increase fails.

No changes to triggers or the email queue functions — both are already in the desired state.
