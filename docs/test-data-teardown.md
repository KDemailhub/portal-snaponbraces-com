# Test-data teardown checklist

## Scope and approval
- Test markers nominate candidates, never permission to delete. Review exact IDs and linked rows first.
- No production row edits/backfills without explicit approval: record UTC time, IDs, expected before/after fields and rollback.
- Confirm database and private-file recovery coverage; retention/legal holds override cleanup.

## J1 retained spine — live read, 18 October 2026
| Record | Exact ID | State |
|---|---|---|
| Project | d4036ccf-29f9-401a-9649-a7c52ea5498f | archived |
| Phase | 1f19f479-598b-435a-8238-d54f89a165c9 | is_deleted=false |
| Plan | 727e17bf-0f09-455d-9ff2-27d170a4de6b | published; is_deleted=false |
| Invoice | d8988eec-af32-4539-b38f-7518a02e1120 | INV-2026-0036; retired; is_deleted=true |

The prior claim that the quoted phase ID was wrong was incorrect. Parent archive is not child soft-delete. Exclude this plan from revision-1 backfill until approved disposition. Synthetic image requires separate private-storage review.

## Execution
1. As admin run **System Health → Check test records**. Query failures are unknown, never clean results; more than 100 matches per table is visibly partial.
2. Coverage is bounded to known J1/DEMO/TEST/ZZ candidates across the displayed record classes. It is not a full orphan/file/login scan. Inspect inventory, audit/events, communications and private assets separately.
3. Match the originating seed. Existing DEMO teardown scripts hard-delete a different fixture: do not run blindly. Reviewed part 2 precedes part 1; neither is a J1 cleanup script.
4. Prefer supported archive/void actions, preserving financial/audit references. No blanket DELETE/cascade/name-based cleanup.
5. Post exact mutations before applying approved corrections with the managed data-write tool. Schema changes use migrations; restricted shell access does not mean all data corrections are impossible.
6. Read back every changed ID/field. Re-run review; retained records remain evidence, not errors to erase.
7. Verify signed-in/shared media and action paths. Access changes require before/after parity; stop for unexplained differences.
8. Record remaining candidates, disposition, storage state and proofs. Counts alone do not establish completion.

No cleanup, backfill or production-data correction was executed when this checklist was added.