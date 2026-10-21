# Consent identity correction

The shared consent resolver now reads the active project and its typed clinic, doctor and lab links. Missing details remain blank rather than substituting platform branding. Both Consent Forms Render and Generate use this resolver. Latest treatment plans are scoped through phases.patient_id; selected treatment options require the same patient_id. Failed context reads leave no saveable generated HTML.

## Evidence

- Live project c12379ce-79d4-4c89-bf01-8bf99d411a43 references clinic 6444c7c9-db07-4263-a649-60ad91e3388e, named ZZ Test Clinic. Its clinic phone/address and doctor_id are NULL; no values were invented or changed.
- Four regression cases failed before the correction and passed afterward: linked clinic despite partial picker data; missing clinic does not use platform/lab; patient-scoped latest plan; patient-scoped selected option.
- All 241 tests in 34 files passed.
- Signed-in administrator browser rendered ZZ Test Clinic, generated the same clinic wording, and saved a draft with a visible Draft saved confirmation.
- Live SQL readback: draft b9b42f5a-3e92-447f-91dd-d59d7699d701, patient_id c12379ce-79d4-4c89-bf01-8bf99d411a43, status draft, correct_clinic=true, wrong_clinic=false.
- Historical drafts 497af566-add9-4738-8477-0c3e2a467cbe and 9c69fccc-a36d-4975-b983-f1e179191eb0 remain unchanged, including their incorrect old platform clinic wording. They are not approved documents.
- Test script retries saved additional test drafts; no real consent or signature was edited or deleted.
- Latest observed preview result: build OK, 2026-10-20 04:55:29 UTC (sandbox clock differs from the user's message date).

## Limitations

Follow-up browser proof: the latest test draft reopened via Clinical → Plans → Edit → HTML with ZZ Test Clinic and no platform substitution. Print & save opened a printable window with the same correct clinic. Complete structured-field round-trip is still not certified; those blanks were not filled. Delivery propagation is now repaired; receipt reconciliation and signature persistence remain unresolved alongside broader roadmap gates. Historical consent wording was not regenerated.