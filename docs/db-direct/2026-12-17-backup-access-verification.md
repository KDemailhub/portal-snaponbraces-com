# Backup execution restriction verification

## Scope

Only execution privileges for `public.restore_transactional(jsonb,text,boolean,text)`
and `public.backup_manifest(text[])` changed. Their bodies, restore modes, table
allowlists and server authorization handlers were not changed. The applied
migration is `0075_restrict_backup_client_execution`.

## Live permission results

| Function | Anonymous before / after | Signed-in before / after | Server before / after |
| --- | --- | --- | --- |
| backup_manifest | false / false | true / false | true / true |
| restore_transactional | false / false | true / false | true / true |

The migration exercises four actual denied calls under `anon` and `authenticated`,
and successful empty-manifest and dry-run restore calls under `service_role`.
Every assertion runs in the migration transaction; an unexpected result aborts
the permission change. The restore probe uses an empty patients array with
`dry_run=true`, not a real restore or a test-record write.

## Before / after parity

The following hashes were identical before and after the change:

| Check | MD5 |
| --- | --- |
| backup_manifest definition | c4c16c7f7b7626f7bca0c5faf551ca0b |
| restore_transactional definition | e356b42e2eec2beaa67dd85c0bce288a |
| Other public function definitions and grants | 878de750f1f324a3aef4b09564f30a5b |
| All row policies | 80e92e04fc8cc10c438a1b50f1963a97 |
| 112 patients, complete-row content hash | df3a047444e03e64174784c8a2987155 |
| 77 invoices, complete-row content hash | e58cc45a886af69499ca23eae9e185ad |

These are bounded evidence, not an all-records/all-workflows certification.
No application-data writes occur in this migration. The in-transaction checks
also compare all unrelated public function definitions/grants and row policies.

## Application checks

- Eight server-boundary tests cover both operations: non-admin denial,
  unavailable admin verification, retained admin operation and propagated failure.
- Full suite: 58 test files, 341 tests passed, including a rerun after the routine
  package compatibility update.
- Latest platform build entry after that update: build OK.
- Basic security recheck no longer finds the two execution issues. The finding
  management call reports them already resolved; no other finding was fixed or ignored.
- No matching auth user exists for the requester. Signed-in full export/restore
  was not exercised, and no temporary administrator was created.

## Existing limitation discovered during review

The live `backup_manifest` branch for tables with an `id` builds a format string
with three substitutions (`%L`, `%L`, `%I`) but supplies only two arguments.
This is a pre-existing formatting defect, not a result of revoking execution.
The migration compares the patient-manifest outcome before and after the
permission change and aborts if it differs; it does not require that this old
path succeeds. The empty-manifest probe proves server execution remains
available, not that a complete export works.

Correction of this separate defect needs approval; do not treat this document
as a certification of complete backup or recovery readiness. Also, the live
definer functions' `current_user` checks execute as the owner, so the application
handler's explicit admin verification and these restricted grants are important.
The earlier claim that those internal checks alone reject every ordinary caller
should not be relied on.