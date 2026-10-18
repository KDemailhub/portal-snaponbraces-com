# Organisation service assignment proposal — review required

## Status
No catalogue rows, service availability, prices or permissions changed.
Source: authenticated organisation pricing export on 18 October 2026: 374 active, non-deleted rows loaded by the existing pricing screen. This is not a complete catalogue census: its query does not include case-category fees.

## Proposed groups, not applied

| Group | Proposed organisation module | Reason / review boundary |
| --- | --- | --- |
| 323 dental procedures | clinical | Chairside patient treatment; review exceptions before bulk assignment. Enabling clinical never substitutes for the person's permission. |
| Aligner plan, analysis, simulation and design-only services | case_planning | Client requests planning from the supplying lab; this is purchasing, not internal design authoring. |
| Physical trays, aligners and appliance fulfilment | aligner_manufacturing | Candidate purchasing entitlement. Confirm this switch represents ordering, not internal production execution; do not infer rights from the label. |
| Reboot and refinement | Pending review | Could be planning-only, replacement manufacture or combined service. Need actual deliverables. |
| Express processing | Pending review | Should follow the underlying eligible service, not independently expose other modules. |
| Self-ligating brackets and veneers | Pending review | Could be Shop product, lab design or clinic procedure; distinguish catalogue rows before assigning. |

## Concrete catalogue inconsistencies

- 323 procedure rows and 22 service rows have no module tags.
- 28 services use legacy `case_requests, billing`, not current tenant switch keys.
- One service uses `clinical, financial, production`.
- Same/similar names have separate IDs/codes: Both Arches Aligner Plan, Case Discussion, DMLS, trays/aligners, Reboot, Refinement, Single Arch Aligner Plan, Zr Design and Zr Design Premium Plus.
- Orthodontic Diagnosis Package + 3D simulation has two rows sharing the same code, one unclassified and one with legacy tags. They cannot be silently merged: historical references may target either ID.
- Inactive custom prices currently mean use standard, not exclude service. Service exclusions need their own explicit state.

## Safe implementation boundary

1. Produce ID-level proposed assignments from the complete live catalogue, including fee rows, with duplicates and ambiguities flagged.
2. Administrator approves assignments without changing historical references or billed amounts.
3. Implement canonical module eligibility and separate organisation exclusions, enforce matching read/write paths and run before/after access parity.
4. Enable organisation-scoped workbook preview and atomic apply only after server eligibility checks exist. Never trust workbook organisation IDs to grant access.
5. Integrate the same authoritative rules into onboarding and ongoing Finance setup. Standard display FX remains dynamic; saved transactions remain frozen.

## Existing readiness gates remain open
Seller setup and successful ordering/approval; separate patient-billing seller; archive financial reader; plan revision immutability; offline expiry; non-admin transaction/isolation walks; shared-media revocation; monitoring and restore proof. Email and legal configuration remain deferred, not certified.