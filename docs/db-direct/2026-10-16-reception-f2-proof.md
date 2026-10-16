# Reception submission and F2 proof

Real browser form, authenticated as reception@kdx.8shield.net. Saved request `eebf7889-0b43-4f9f-8d5a-cced8ebcab2b` (`ZZ E2E ESTHETIC 20261016`, Case Discussion, pending):

| Field | Saved value |
|---|---|
| clinic_id | 929dcea4-6c30-4119-8ad7-adb769014ad3 |
| doctor_id | 8044008a-708b-4f4e-bfa9-ccdc343290f8 |
| lab_id | NULL (not specified) |
| company_id | NULL (not specified) |

No identity-review entries. Saved detail reopened as reception with USD 15.00. Submit showed a slow-connection warning; successful persistence was established separately by record readback.

F2 migration `0036_f2_case_request_id_only_read_scope` removed free-text tenancy from both SELECT policies, retaining ownership, linked-project, typed active assignment-ID and explicit staff entity paths.

| Kind | Rows | Granted | Checksum before and after |
|---|---:|---:|---|
| permission | 1305 | 522 | 742f04f3486432da0a7c61bed0d79764 |
| project | 54 | 14 | b5efe1e395756810d0c36d3ba81e14aa |

Paginated probe: 1,359 cells, zero changed/missing. Case-policy matrix: 56 cells, zero predicted movement. After F2, reception reading its request plus Pan Dental `2951a44f-bacc-40ad-981b-1cf7da8d7569` returned only its own request, without error.

Test request retained for J1. Full conversion/plan/billing/share/media/appointment walk and cleanup remain open; no production-readiness claim.