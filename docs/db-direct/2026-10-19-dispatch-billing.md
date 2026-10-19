# Dispatch billing correction — 19 October 2026

Production fulfils an existing sale. Live auto_create_invoice_on_job_completion now returns NEW without invoice writes; trigger entry point remains compatible. Case conversion owns case-service invoices and their explicit supplying-lab issuer, clinic buyer, taxes/discounts, numbering and frozen FX. Standalone jobs lack authorised monetary payloads and use explicit Billing, not automatic zero-value invoices.

No historical invoices, receipts, retained job states or access changed. Prior accidental test draft ZZC-2026-0001 remains untouched; do not issue. Inventory/event triggers unchanged.

## Persistent real-write regression

dispatch_charge_selftest is service-only, exposed through admin-checked run_dispatch_charge_selftest. Each scenario inserts a job on the retained test project and updates ready to completed/dispatched. Entire subtransaction rolls back, including inventory, events and counters.

Authenticated administrator RPC output before correction:
```json
[{"rule":"converted_case_not_rebilled","passed":false,"error":"Dispatch inserted 1 extra invoice(s)","rolled_back":true},{"rule":"standalone_job_not_zero_billed","passed":false,"error":"Dispatch inserted 1 extra invoice(s)","rolled_back":true}]
```

Same RPC after correction:
```json
[{"rule":"converted_case_not_rebilled","passed":true,"error":null,"rolled_back":true},{"rule":"standalone_job_not_zero_billed","passed":true,"error":null,"rolled_back":true}]
```

Live pg_get_functiondef confirmed installed function has no invoice INSERT. Probe retained in migrations 0054/0055; correction in 0056.

Administrator browser opened original SB-2026-0002: original seller, $30 charge, existing $5 receipt/$25 displayed balance intact. Authenticated case invoice read returned same two retained bills and original issuer 41b8ea9c-22b5-4a26-a117-715f79726caa. No page exceptions. Dispatch writes this turn were rolled-back RPC tests, not a new retained shipment through Dispatch UI.

237 tests passed across 33 files; latest checked preview build OK at 08:18:50 UTC.

One money/access correction per turn remains binding. Receipt persisted reconciliation, delivery propagation, consent signing/clinic identity and broader readiness gates remain unresolved. No blanket use-ready certification.