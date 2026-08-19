# Backup & Restore Safety (Item 6)

Admin → Backup & Restore (`/admin/exports`) is the only supported path. Nothing
here needs a database console.

## What a backup is

A ZIP containing:

- `data/<table>.json` — one JSON array of rows per selected dataset.
- `manifest.json` — `generated_at`, `generated_by`, `format_version`,
  `schema_version`, `table_checksums`, `file_checksums`, `datasets`, `errors`.
- `README.md` — restore instructions for whoever finds the file later.

Secrets never leave the database: any column whose name contains `password`,
`hint`, `pin_hash`, `secret`, `api_key`, `token_hash`, `access_token` or
`refresh_token` is nulled before it is written out. Those columns therefore
cannot be restored either — they are re-established by the app, not by a
restore.

## The two checksums, and why both exist

| Field | Computed over | Answers |
| --- | --- | --- |
| `table_checksums` | the **live database** at export time, by `public.backup_manifest()` | what the database looked like when the ZIP was made |
| `file_checksums` | the **rows written into the ZIP**, by `src/lib/backup-integrity.ts` | is this file still exactly what was exported |

`file_checksums` is the one restore enforces. Row order does not affect it (rows
are hashed individually, then the hashes are sorted), and JSON key order does
not affect it (keys are canonicalised). Truncation, a partial download, a
re-zipped folder, or hand-editing any `data/*.json` all break it.

## What restore refuses to do

Restore is refused outright — before any write — when:

1. the manifest has no `schema_version`;
2. `schema_version` does not match `public.restore_schema_version()` for the live
   database;
3. the manifest has no `file_checksums` block (a pre-v2 backup);
4. any `file_checksums` entry fails (row count or content).

In cases 3 and 4 the Dry run and Run restore buttons stay disabled, so the
refusal is visible before anyone clicks.

## How a restore runs

One server call into `public.restore_transactional`, whose body is a single
transaction:

- tables are written in the fixed order from `public.restore_table_order()`, so
  parents land before children (`patients → phases → treatment_plans →
  plan_sections`, and so on);
- any failure in any table rolls back everything, including replace-mode
  deletes — a replace restore can never leave a table emptied;
- `_dry_run = true` reports per-table insert/update/delete counts and writes
  nothing;
- `public.restore_blocked_for_replace()` blocks replace mode on
  `profiles`, `user_roles`, `entity_users`, `audit_logs`, `edit_history` and
  `assets` — wiping those would orphan logins and destroy the audit trail;
- every restore writes an `audit_logs` row at `critical` severity.

## Modes

- **merge** (default, safe) — upsert by `id`.
- **replace** — delete the table's rows, then insert from the backup. Blocked on
  the tables listed above.
- **duplicate** — strip `id`/`created_at` and insert as new rows.

## Known limits — read before relying on this

- **Storage objects are covered by a separate action, not by this ZIP.** The
  database ZIP still carries `covers_storage_objects: false`. Admin → Backup &
  Restore → *Storage backup (files)* is the path for binaries: the server lists
  every object in every bucket and returns metadata plus a 6-hour signed URL per
  object; the browser fetches each object straight from storage, computes its
  SHA-256, writes it to a folder you pick (or a ZIP under 1 GB), and saves
  `storage-manifest.json` with path, bucket, size, digest, content type and the
  referencing row where one is known. File bytes never pass through a server
  response. Restore of binaries is manual re-upload — there is no automated
  storage restore.
  Measured 2026-08-19: 189 objects / 293 MB — 22.6 s to build the manifest,
  88.6 s to fetch and hash, 111 s wall total at 4 concurrent fetches.
- **Auth users are not covered.** `profiles` and `user_roles` rows can be
  restored, but the underlying login records cannot. A restore into an empty
  project produces rows without logins.
- **Redacted columns stay null** after a restore (see above).
- **Schema drift is fatal, deliberately.** A backup taken before a migration
  cannot be restored after it. Keep a fresh export alongside any risky change.

## Behaviour at large totals

The manifest is O(objects), not O(bytes) — signed URLs only, so a 5 GB set costs
the same server call as a 300 MB one. What changes is the fetch:

| total | folder mode | ZIP mode |
| --- | --- | --- |
| 293 MB (today, 189 objects) | 111 s measured | works |
| ~1 GB | fine, one file in memory at a time | at the ceiling; refused above 1 GB |
| 5 GB | ~26 min at the measured 3.2 MB/s, ~70 min on a 10 Mbit clinic line; within the 6 h URL life | refused |

Folder mode is the only supported path above 1 GB, and needs Chrome or Edge.
While a run is in progress the tab warns before closing, so a close is
deliberate. If a run is interrupted anyway, re-run it into the **same folder**:
the card reads the existing `storage-manifest.json`, re-hashes each file still on
disk, skips every object whose SHA-256 still matches, and fetches only the
remainder. It reports `resumed — N of M already present` and records
`resumed_from_existing` / `newly_fetched` in the new manifest. A file that was
half-written when the tab closed fails its hash check and is re-fetched.
Individual failures are listed rather than aborting the set, and
`storage-manifest.json` records them.

## What to do with the exported folder — the operating instruction

This is a **manual** backup. Nothing runs it on a schedule. It protects the
practice only on the days somebody runs it.

**Cadence:** run *Storage backup (files)* **every Monday**, and additionally
**before** any risky change (a migration, a bulk import, a bucket or policy
change). Run the database backup ZIP in the same sitting — the two are only
useful as a pair, since the rows point at the files.

**Where to keep it:** name the folder `inkd-backup-YYYY-MM-DD/` and keep both
the storage folder and the database ZIP together inside it. Then:

1. **Primary copy** — an external drive or NAS kept at the clinic, not the
   laptop that made it.
2. **Off-site copy** — the same folder synced to cloud storage the practice
   controls (Google Drive / OneDrive / S3). One copy in one building is not a
   backup.
3. **Retention** — keep the last 4 weekly folders, plus the first backup of each
   month for 12 months. Delete nothing newer than that.

**Prove it works, quarterly:** pick one file from `storage-manifest.json`,
re-hash it locally (`sha256sum <file>`) and confirm it matches its recorded
digest; then run a **dry-run restore** of the database ZIP and read the
per-table counts. A backup nobody has ever restored is an assumption.

Keep a one-line log — date, who ran it, object count, wall time — next to the
backups. It is the only way to notice that the weekly run has quietly stopped
happening.

## Storage-layer upload limits (2026-08-19)

App-code limits in `src/lib/upload-limits.ts` are now mirrored on the buckets
themselves, so a direct API call cannot bypass them:

| bucket | cap | notes |
| --- | --- | --- |
| case-files | 200 MB | STL/PLY/OBJ/3MF/DAE, DICOM, ZIP/TAR/GZ, RAW (CR2/DNG), images, docs, A/V, plus `application/octet-stream` for unlabelled scanner exports |
| patient-portal-photos | 50 MB | images + TIFF/DNG |
| kb-assets / tools | 25 MB | images + documents (tools also archives) |
| product-images | 10 MB | images |
| branding | 5 MB | images + icons |

Proven live: 6 MB PNG into `branding` → 413 `EntityTooLarge`; `text/plain` into
`product-images` → 415 `InvalidMimeType`; `model/stl` and `application/dicom`
into `case-files` → 200.

Uploads above ~6 MB go through `src/lib/resumable-upload.ts` (TUS). The creation
request declares size and content type, so an oversize or wrong-type file is
refused **before** the bytes transfer, and a dropped connection resumes instead
of restarting.