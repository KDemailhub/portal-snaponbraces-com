

## Conversational Clinical OS — Phased Rollout

Goal: evolve the existing app into a "one bar, everything" workspace without losing any feature. Voice + type everywhere, fast, responsive, secure. All work is additive — old routes keep working as fallback destinations.

---

### Phase 1 — Foundation (auto-admin + hub-first landing)

1. **Auto-admin trigger for `inkd@kdx.8shield.net`**
   - The `auto_grant_root_admin()` function already exists. Wire it as an `AFTER INSERT` trigger on `public.profiles` (since `handle_new_user` writes to profiles on every auth signup). One-shot backfill for the row if it already exists.
2. **CommandHub becomes the default `/` landing page** for all roles except `patient` (patient stays on `PatientPortal`). Old dashboards remain reachable via `/dashboard`, `/doctor`, `/client` — surfaced as quick chips.
3. **Voice everywhere:** add the existing `useVoiceIntent` mic button to `MiniHubPill` so voice works on every page, not just `/command`.

### Phase 2 — Card stack + multi-context

4. **Stackable projection cards** in `CommandHub`: replace single `WidgetProjection` with a horizontal/vertical card stack so users can hold "Patient John + new aligner + invoice draft" open simultaneously. Drag to reorder, X to close, pin to persist.
5. **Context chips persist** across stack — pinned patient flows into every card automatically.

### Phase 3 — Deterministic offline parser + voice polish

6. **Local intent parser** (`src/lib/intent-parser.ts`): regex + keyword + entity extraction for the top ~30 commands ("new patient X", "invoice for Y", "show schedule today", "pause aligner for Z"). Runs instantly, zero AI cost, zero hallucination. Falls back to `classify-intent` Gemini Flash only when local parser confidence < 0.6.
7. **Voice UX polish:** interim transcript shown inline, final commits on silence, `Esc` cancels. Works in `IntentBar` and `MiniHubPill`.

### Phase 4 — AI report builder

8. **New `report_build` intent** → AI returns a JSON spec (entity, filters, columns, chart type) → renders via existing `chart.tsx` + table primitives → "Export PDF" uses existing `case-pdf.ts` pipeline. Read-only; schema-locked (column names validated against a typed allowlist).

### Phase 5 — Graph view + schema-locked classifier

9. **Promote `CaseGraph` to `/graph`** as a hub destination: patient ↔ phases ↔ jobs ↔ invoices ↔ aligners ↔ consents. Reachable via "show graph for [patient]".
10. **Schema-locked classifier:** pass typed entity/field allowlist to `classify-intent` system prompt so AI can never invent a column.

### Phase 6 — Confirm-diff guard + final sweep

11. **Confirm-diff card** for every AI-proposed mutation: shows "old → new" diff, validates with Zod, requires user click before write. Reuses `ReasonDialog` pattern.
12. **Performance pass:** lazy-load widgets, React Query staleTime tuning, virtualised lists in hub stack, prefetch on chip hover.
13. **Linter sweep + RBAC verification.**

---

### Performance & responsiveness rules (apply throughout)

- All widgets lazy-loaded with Suspense skeletons.
- Local parser runs synchronously (<5ms) before any network call.
- Realtime subscriptions only for the pinned patient, not the whole list.
- Voice uses Web Speech API (free, on-device) first; edge `transcribe-audio` only as fallback.
- No new heavy libraries. No framework migration. No state-manager swap.

### Out of scope (explicitly deferred)

- Local LLM (Ollama/WASM) — too heavy for clinic PCs; deterministic parser covers the same ground.
- Next.js / Zustand migration — zero user-visible benefit.
- Patient-facing command bar — confusing for patients; portal stays simple.

### Acceptance checks

- `inkd@kdx.8shield.net` signs up via Auth → instantly admin, no key.
- Logging in lands on CommandHub with voice mic visible; `/` works for every role except patient.
- Saying "new patient Test User" or typing it triggers the same projection card, no AI call needed.
- Three cards can be stacked open at once on desktop; one at a time on mobile with swipe.
- Asking "revenue by clinic last quarter" returns a chart card with PDF export.
- `/graph` reachable from hub; existing pages and routes still work unchanged.
- Linter clean; no new RLS warnings.

### Execution order

I will ship phases 1 → 6 in sequence, checking the build after each phase. No phase breaks the previous one. The user can keep using the app the whole time.

