# Shop seller safeguard — 18 October 2026

## Implemented scope
- Organisation Profile offers the platform administrator an explicit Shop seller selection, persisted through existing admin-only app-settings RLS and read back after save.
- Both signed-in and token-linked Shop order writers resolve that selected organisation, require its legal name/address/prefix and save an issuer ID plus legal snapshot. Buyer organisation still governs buyer prices, not seller authority.
- Shop estimate approval inherits the saved issuer and numbering prefix, never the current Shop setting. Legacy Shop estimates without a complete saved seller fail closed.
- Ordering refusals stay visible beside the basket. No historical bill, entity, organisation, access policy or cleanup row was changed.

## Evidence
- Live app_settings has no shop_seller_org_id; organisations currently have no supplying-lab organisation. No seller was guessed or selected during testing.
- Signed-in administrator opened Organisation Profile and saw the seller selection control.
- Signed-in administrator added a real catalogue product to a basket and submitted it. The server refused missing seller configuration, the basket remained visible, and no document was created.
- Before/after live invoice counts: 9 / 9; Shop documents: 0 / 0; all nine existing empty merchant snapshots unchanged.
- Seller snapshot/approval and writer-level tests cover distinct buyer/seller, absent seller, archived seller, required legal fields, saved prefix and unchanged USD rate-1 amounts.
- 28 focused tests passed. Deliberately substituting buyer organisation for issuer made the writer test fail; restoring seller authority made it pass. Query-signature lint stayed at 234, schema/search checks passed, latest preview build OK.
- Successful seller configuration save and complete estimate→approval readback are **not live-verified**: they need the administrator's actual seller selection and real legal values. Tests are not a substitute for that walk.

## Open readiness gates
1. Configure the actual Shop seller in Organisation Profile and its legal billing details under Finance; then complete the live positive walk.
2. Case conversion must use the supplying lab's typed organisation and keep clinical patient billing in a separate draft. No conversion change shipped in this turn.
3. Add direct non-draft INSERT validation after seller paths are coherent; Step B remains open.
4. Step C: receipts, production jobs, audit logs, then archive financial reader — separate access changes with before/after parity and role proofs.
5. R1 lineage/functions/UI/locks; no historical backfill without explicit approval.
6. Non-admin Step A proof awaits the user-named account. Sharing/media revocation, offline TTL, monitoring and restore tests remain open.

Verdict: this is a verified missing-seller safeguard, **not unrestricted production readiness**. Country-law work and email remain user-deferred, not certified.