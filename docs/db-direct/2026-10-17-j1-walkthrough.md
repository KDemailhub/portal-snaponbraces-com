# J1 real workflow verification — 17 October 2026

## Executed, not inferred

- Reception account reopened retained request `eebf7889-0b43-4f9f-8d5a-cced8ebcab2b` through `/case-submission/$id`.
- Authenticated browser data API hostile-ID insert `17e9efa7-a00f-44a4-afcb-cea6e9c4dde1`: clinic `929dcea4-6c30-4119-8ad7-adb769014ad3`, doctor NULL, lab NULL, company NULL. Queue contained rejected UUID under doctor_id with `unaffiliated_id`, plus unmatched doctor_name with `no_match`. Client converted_at update refused `conversion_staff_only`. Temporary request and queue rows removed.
- Admin null-clinic request `4c9153b6-c024-4729-bced-359b09da73ee`: converted_at update refused `missing_clinic_id`; temporary row removed.
- Administrator clicked **Accept** in actual request screen. Created project `d4036ccf-29f9-401a-9649-a7c52ea5498f`, draft plan `727e17bf-0f09-455d-9ff2-27d170a4de6b`, production job `02fb867c-dcaf-4d2e-b730-201137cf8d58` and invoice `d8988eec-af32-4539-b38f-7518a02e1120` / `INV-2026-0036`.
- Invoice read from live SQL: USD 15.00 local and base; line GST 0; status draft. No payments made.
- Administrator published plan through **Publish**; public report opened in a clean browser. Uploaded a clearly synthetic JPEG through plan image input, saved, and saw the image render in signed-out report. No actual patient scans were used.
- Reception created appointment through **New**, selected test project, set 19/10/2026 10:30, clicked **Create**. Live saved row `3d1ed3c5-fdc5-4220-82f4-1a614b7f28bc` had created_by reception and status scheduled.
- Administrator called existing `void_unpaid_invoice` with an explicit J1 reason. Readback: retired, is_deleted=true; amount_base and amount_usd both 15.00. This is a real void, not a client-side dry run.

## Findings

1. **CONFIRMED DEFECT, corrected:** archived project still served report and image. Clean signed-out browser reproduced this after setting archived_at. Shared report, phase and journey handler now refuses missing/archived parent; report also refuses missing/deleted phase. These checks run before clinical sections/media signing. No production row backfill.
2. **CONFIRMED DEFECT, outstanding:** signed-in plan displayed “This content may have been modified or removed” after image save, while public report rendered the same image correctly. Investigate signed-in private-path resolution; do not make the bucket public.
3. **R1 still open:** published plan remains editable in place with is_finalized=false; walkthrough added synthetic image after publication, demonstrating existing mutation path. Revision/lock changes were not deployed in this pass.
4. Slow-connection/saving warnings occurred despite successful persistence. Conversion success temporarily appeared alongside stale request UI until fresh navigation. No silent-save claim; records were independently read back.
5. MIME allowlists remain NULL for all seven buckets; native managed bucket-update tool lacks MIME setting, and platform instructions explicitly prohibit storage.buckets UPDATE SQL. No claim that allowlists were applied.

## Cleanup and retention

Test project archived. Request, appointment and production job soft-deleted. Invoice retired via supported void routine. Test plan, synthetic image and parent spine remain under archived project to preserve invoice/audit references; this is not a complete physical deletion. No real patient or existing production invoice was changed.

Previously issued signed media URLs may remain usable until their existing six-hour TTL expires; rejecting the report does not retroactively invalidate an already minted storage URL.

## Verification

Before/after access snapshots (prior to cleanup), identical:

| Kind | Rows | Granted | Checksum |
|---|---:|---:|---|
| permission | 1305 | 522 | 742f04f3486432da0a7c61bed0d79764 |
| project | 63 | 18 | be1c517e6282122e2bceea8185788b89 |

Focused tests cover active and archived report/phase/journey parent rules. Clean browser now shows retired/unshared report notice, no patient details or image. Focused upload and identity tests also pass. Preview build logs show build OK.

## Not a full production-readiness sign-off

Still outstanding: R1, production_jobs policy walkthrough, full public-link matrix including Shop/companion/booking and PIN/expiry/revocation, actual scans/videos/PDFs, email delivery, invoice self-tests and billing steps 4–6. Legal data/email configuration remain external dependencies. Sole application administrator stays unchanged; strict AAL2 enforcement remains OFF.