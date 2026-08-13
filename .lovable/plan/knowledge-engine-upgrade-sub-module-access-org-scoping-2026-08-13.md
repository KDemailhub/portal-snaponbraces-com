# Knowledge engine upgrade, sub-module access, org scoping

## 1. How things work today (so the changes make sense)

**Offline pill.** One red pill is rendered globally and driven purely by the browser's own online/offline signal. It sits bottom-centre and overlaps the editor toolbar (your screenshot). It has nothing to do with publishing — the browser (or preview frame / service worker) is reporting "offline". Two real problems: it can stay stuck if the browser never fires the "back online" event, and even when correct it blocks the controls underneath.

**Knowledge engine.** Documents live in a knowledge library (`kb_documents` + text chunks + tags), uploaded from the admin knowledge page or the ingest page. Each document has a module tag and a `visible_roles` list; database rules let a user read a document only if it is marked for everyone, for their role, or they are admin. Retrieval is **keyword overlap only** (no embeddings): it pulls up to 500 recent chunks, counts shared words with the question, keeps the top few, and asks the model to answer strictly from that text with `[n]` citations. It is used in exactly three places: the Command Center brain widget, a "Suggest references" button in the plan editor, and captures written back into the library.

**AI voice notes.** Recording → transcription call → a second "extract clinical" call returning findings/SOAP/procedures through a strict tool schema. The transcription prompt receives **no vocabulary and no knowledge context**, which is why names, product names, tooth notation and codes come back wrong and are never repaired. Your catalogue (clinical codes, presets, procedures, patient/doctor/clinic names) already sits in the database but is never fed to the model.

**Access control.** Two layers exist: a role→module visibility matrix (navigation) and a real permission table with module + action + optional *resource* (sub-module), including per-user overrides and resource-level deny. So sub-module granularity already exists in the data model; what is missing is (a) admin UI coverage for every sub-module, (b) a friendly "no access" screen instead of a silent redirect to home, and (c) org scoping — assignments to lab/clinic/company exist with a primary flag, but nothing filters the app by "current organisation".

## 2. What this plan changes

### A. Offline pill (small, immediate)
- Confirm the real cause first: log the browser signal plus a lightweight reachability ping.
- Replace the raw browser signal with a verified check: ping the app, declare offline only after two consecutive failures, recover automatically when a ping succeeds.
- Move the pill out of the way: top-centre, thinner, click-through (non-interactive), auto-collapsing to a small icon, never covering bottom toolbars.

### B. Knowledge engine: global brain + role brains
- Add a **scope** to every knowledge document: `global` (admin-only, invisible to everyone yet silently used by AI), `role` (visible to listed roles), `org` (visible within a lab/clinic/company), `public`.
- Add a **purpose** flag per document: `reference` (answers with citations) and/or `prompt_context` (injected quietly into prompts).
- Admin knowledge page gains scope selector, purpose toggles, role picker, module tag, and a "used by" list showing which AI features draw on it.
- Retrieval upgrade: keep keyword scoring, add **embeddings** (vector column + similarity search) so wording differences stop breaking recall; blend both scores (hybrid). Global + role/org documents are merged server-side, and citations are shown only for non-global sources so hidden material stays hidden.

### C. Better transcript correction (the main ask)
1. **Domain lexicon injected into transcription**: patient/doctor/clinic/company names in scope, catalogue product and procedure names, preset section names, aligner/product terms, plus admin-curated pronunciation notes from the global brain.
2. **A dedicated "repair" step** between transcription and extraction: the model gets the raw transcript + lexicon + global brain snippets and returns a corrected transcript with a change list, so you can see and revert each change.
3. **Extraction enrichment**: diagnosis/ICD/procedure suggestions may come from the knowledge base and general medical knowledge when your catalogue lacks them — clearly marked "suggested (not in catalogue)" with a one-click "add to catalogue" action, so the catalogue grows from real use.
4. **Review dialog** shows original vs corrected text side by side before anything is saved.

### D. Knowledge/AI in more places (all opt-in, non-blocking)
- Plan editor: section reference suggestions (exists) plus grounded draft help.
- Clinical notes / visit workspace: suggested findings, ICD codes, next-step prompts.
- Case submission + production: checklist/spec hints from lab SOPs held in the brain.
- Billing/estimates: description suggestions from the catalogue.
- Inbox/quick capture: better auto-tagging using the lexicon.
- Every surface uses the same guarded helper (cost caps, caching, usage ledger already in place) and shows "AI suggestion — verify before saving".

### E. Sub-module access + friendly denials
- Seed permission rows for every sub-module (resource level) across clinical, production, dispatch, invoicing, finance, crm, assets, inventory, knowledge, appointments, tools.
- Rebuild the per-user permission dialog as a grouped matrix: module row, sub-module children, grant / deny / inherit.
- Replace silent redirects with a **"No access to this section"** screen naming the module and who to ask; hide non-permitted tabs/cards inside a module instead of showing broken panels.

### F. Multiple organisations (staged, recommended path)
Rather than full multi-tenancy (high risk on a live schema), extend what exists:
- Keep assignments (lab / clinic / company, with primary flag) as org membership.
- Add an **organisation switcher** in the header. The chosen org is remembered and applied as an implicit filter on every register (projects, invoices, production, appointments, assets) and as the default owner on create forms.
- Permissions become effective **per org membership**: primary in Lab A with full clinical access, secondary in Company B with production-only access.
- Database rules already scope data by assignment; the switcher narrows further and prevents accidental cross-org data entry.

Separate tenant tables would mean rewriting most access rules — not recommended now.

## 3. Sequence
1. Offline pill fix (quick, visible).
2. Knowledge scope/purpose + admin UI + hybrid retrieval.
3. Lexicon + transcript repair step + review UI.
4. Sub-module permission seeding, matrix UI, no-access screen.
5. AI/knowledge hooks in the remaining modules.
6. Organisation switcher + per-membership permissions.

## 4. Technical notes
- New columns on `kb_documents`: `scope`, `purposes text[]`, `org_scope`, `embedding vector`; the keyword path stays as a fallback so nothing breaks before backfill.
- Global-scope reads happen only inside server functions using the privileged client; no client-visible policy grants global docs, and global chunk citations are suppressed.
- Lexicon is assembled server-side per user scope, size-capped and cached to stay inside existing AI cost guardrails.
- Permission seeding is additive (insert-if-missing); no existing grant is removed, so current roles keep working.
- Org switcher stores the selection client-side and passes it as a filter argument; database rules remain the security boundary.

## 5. Open question
Should the organisation switcher be **hard scoping** (registers show only the active org; you must switch to see other data) or **soft scoping** (default filter with an "All my orgs" option)? Soft is safer day to day; hard is stricter for multi-clinic separation.