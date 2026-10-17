# Companion access — Pass 1

## Applied boundary

Migration 0039 adds `companion_access(text,text)` as the SQL authority for archive, revocation, inclusive expiry (`<= now()`) and salted companion PIN. The existing portal/extras/action routines call it before clinical reads or writes. The action API keeps its existing signature; `_payload._companion_pin` is checked and removed before persistence. Plaintext and unsalted PIN fallbacks are no longer accepted; live inspection showed zero configured PINs before this change.

Server paths using the same authority:
- `appointment-companion-request.server.ts`
- `appointment-companion-counter-respond.server.ts`
- `appointment-companion-mint-booking-link.server.ts`
- `get-companion-asset-url.server.ts`
- `portal-photo-upload.server.ts` (both upload and signing)

Derived booking links store `parent_companion_token_hash` on mint. Resolve and submit recheck the parent's current token hash, archive/revocation/expiry/PIN and self-booking switch via `companion_booking_access`. One existing unbound companion booking link deliberately fails closed; reopen booking from the active companion portal to reissue it. No guessing or backfill. Independent provider links are unaffected.

## Evidence

- Before implementation: six archived-handler tests and three missing-media-PIN tests failed. The initial positive assertion had a dotted-path assertion mistake; corrected to bracket access and excluded from failing-first evidence.
- Clean signed-out browser, active existing portal: opened successfully; active extras read succeeded.
- Real anonymous Data API calls on the archived J1 token: `get_patient_portal`, `get_patient_portal_extras`, `submit_patient_portal_action` all returned `revoked`.
- Real generated server-function calls on the same archived token: photo signing, photo upload, record signing, booking mint, appointment request and counter response all threw `revoked`.
- Archived `/p` page shows “Unable to open portal”; no patient screen.
- Latest application validation: build OK.
- Live SQL confirms all three direct portal routines call `companion_access`; no plaintext fallback remains.

Access fingerprints before/after (direct current predicates over public profiles; not older snapshot rows):

| Kind | Rows | Granted | Checksum, unchanged |
| --- | ---: | ---: | --- |
| permission | 1160 | 522 | 7bf3cc2c4c94cbff5146e06265ec0cfc |
| project | 56 | 18 | 2c1fe0845d31262b3f2055249653cc16 |

## Limits and next proof

No existing patient or financial rows changed. The archived action refusal wrote nothing. Live configured-PIN/expiry/token-rotation positive/negative checks and derived booking mint/submit readback remain to be exercised with controlled fixtures; unit checks do not substitute for those walks. Successful action/booking side effects were not re-exercised in this pass.

Pass 1 does not revoke already-issued storage URLs or retract delivered bytes. Access-checked clinical media delivery remains Pass 2. Full shared-link sweep, link-family stop-access mapping, plan immutability and production access work remain open. This is not production sign-off.