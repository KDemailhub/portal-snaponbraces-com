## 1. Email sender → `notify@info.inkd.snaponbraces.com`

Per your instruction, you'll add/verify `info.inkd.snaponbraces.com` later in the other workspace. I'll update the code now so once it's verified, sends start working from that address. Until then, sends will fail with `no_matching_sender` (expected).

Files:
- `supabase/functions/send-transactional-email/index.ts` — set `FROM_ADDRESS = "${SITE_NAME} <notify@info.inkd.snaponbraces.com>"` and update the verified-domain comment.
- `supabase/functions/auth-email-hook/index.ts` — same change to `FROM_ADDRESS`; keep `ROOT_DOMAIN` as `inkd.snaponbraces.com` (it's only used to build unsubscribe/site links, not the sender).
- Redeploy both edge functions.

## 2. IPR stage assignment pulls in adjacent contacts (orange leaks when you picked only red)

### Why it happens
`assignSelectedToStage` in `src/pages/PlanEditor.tsx` (lines ~989–1020) does this per selected contact `t1-t2`:

```ts
[`${t1}m`, `${t1}d`, `${t2}m`, `${t2}d`].forEach(k => { ...copy from Total... });
```

But each tooth surface is **shared with the neighbouring contact**:
- Contact `42-41` is made of `42m` + `41m` (midline) — copying `42d`/`41d` also drags in surfaces of contacts `43-42` and `41-31`.
- Contact `43-42` is `43m` + `42d`; copying `43d` drags in `44-43`'s surface.

So when you select only the red (>0.3 mm) contacts on Total, the new stage row also receives one surface of each *adjacent* contact, which the grid then renders as a one-sided arrow value (e.g. `←0.2` in orange). That's the "orange ones I didn't pick" you're seeing in the screenshot.

### Fix
Mirror the exact surface-pair logic already used by `getContact` in `IPRQuadrantDiagram.tsx` so we copy **only the two surfaces that form the selected contact**:

- midline pair (`11-21`, `41-31`): copy `${t1}m` and `${t2}m`
- left of midline (left tooth in `18..11` / `48..41`): copy `${t1}m` (mesial of left) and `${t2}d` (distal of right)
- right of midline: copy `${t1}d` and `${t2}m`

Implementation in `assignSelectedToStage`:
1. Import the FDI tooth arrays (or inline the same `UPPER_TEETH`/`LOWER_TEETH` constants used by the diagram — keep one shared source if easy).
2. For each selected `arch:t1-t2`, look up `leftIdx` in the arch's tooth array, pick the two surface keys above, and copy each only if `totalStep.values[key] > 0`.
3. Drop the 4-key sweep; everything else (insert before Total, merge into existing stage with same name, toast) stays the same.

This guarantees the assigned stage only contains values for contacts you actually selected, so picking only red contacts produces a stage with only red cells.

No changes needed in `IPRQuadrantDiagram.tsx` — the renderer already handles partial/one-sided values correctly; the bug is purely in what gets written.

### Out of scope
- Movement / `TM_data.csv` parsing — your IPR grid is correct; the issue is the assignment writer, not the CSV import.
- No DB / migration changes.
