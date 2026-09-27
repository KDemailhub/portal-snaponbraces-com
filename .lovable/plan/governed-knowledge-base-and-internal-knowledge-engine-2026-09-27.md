# Governed Knowledge Base and Internal Knowledge Engine

## Outcome
Snapon Braces will have one clear, governed **Knowledge Base** for approved and citable material, while the **Knowledge Engine** remains internal processing infrastructure. Internal AI guidance, terminology, and user-facing references will be technically separated, permission-controlled, organisation-scoped, auditable, and tested across roles before either feature flag is enabled.

## 1. Secure the existing paths first
- Add the missing `command_center` and `knowledge_engine` feature-flag records, both disabled until verification is complete; show friendly labels and descriptions in Settings.
- Restore a visible Settings entry for administrators in desktop navigation.
- Remove the old Knowledge Engine ingestion link and redirect `/agent/ingest` to the governed Knowledge Base.
- Add an administrator-only **AI & Knowledge Operations** page for indexing health, failures, usage, internal guidance versions, diagnostics, re-indexing, and isolation checks.
- Require server-side Knowledge permissions for every create, edit, review, approval, archive, re-index, and delete operation before any privileged write occurs.
- Replace direct client writes for governed knowledge changes with authenticated server functions.

## 2. Separate the three kinds of knowledge
### Citable Knowledge Base content
- Add explicit content types: reference, user guide, SOP/policy, clinical reference, and navigation/help.
- Add explicit uses: knowledge answers and clinical references. Every consumer must request one use; material approved for another use is excluded.
- Keep role, organisation, and Circle audience controls. Broad/global publication is never the default.

### Terminology
- Keep spelling, codes, product names, spoken variants, and pronunciation notes in the terminology area.
- Use terminology for voice repair and extraction vocabulary only; never return it as a policy citation unless it also exists as an approved reference document.

### Internal guidance
- Store prompt, extraction, classification, safety, routing, and model-behaviour guidance separately from citable documents.
- Restrict it to platform administrators and the dedicated internal-AI permission.
- Give every item a module, region, environment, version, status, owner, reviewer, approval record, activation history, and rollback path.
- Never expose internal guidance in ordinary searches, citations, downloads, role/Circle sharing, or organisation-owner screens.

## 3. Add controlled publishing and durable history
- Extend Knowledge Base documents with content type, publication state, version, region, owner, reviewer, effective date, review date, publication/archive timestamps, replacement link, and rejection/withdrawal reason.
- Use the lifecycle: Draft → Submitted → Approved → Published, with Rejected, Superseded, and Archived terminal/transition states.
- Keep indexing state separate from publication state: successful extraction never publishes a document.
- Permit answers only from published, effective, non-archived, non-superseded documents approved for the requested use.
- Prevent self-approval unless the person independently has Approve and workspace policy explicitly permits it.
- Record create, edit, submission, approval, publication, replacement, archive, restore, re-index, and internal-guidance activation in immutable knowledge history.
- Preserve old references and versions; archive or supersede rather than permanently delete published material.

## 4. Make file handling private and durable
- Use the private knowledge storage area and retain a stable object path, never a public URL or expiring ingestion URL.
- Let authenticated server functions read source files and issue short-lived viewing links only after checking document visibility.
- Migrate legacy file references safely where possible; clearly mark any source that needs re-upload rather than silently losing it.
- Enforce upload type/size rules and the existing prohibition on patient/project information.

## 5. Build one coherent Knowledge Base
Create a mobile-safe management page with:
- **Library:** published, superseded, and archived references with title, organisation, audience, use, version, owner, dates, status, replacement, and indexing health.
- **Add content:** text/file, organisation, roles/Circles, module, content type, allowed uses, region, owner/reviewer, and mandatory no-patient-data confirmation. New entries are Draft.
- **Review:** source/extracted-text comparison, summary/tags, role-and-organisation answer preview, citation preview, approve/reject/request changes/publish/supersede.
- **Audience & uses:** visibly separate who can read from which application features may use the content.
- **Terminology:** managed vocabulary and spoken variants, governed separately from documents.
- Render controls strictly from the current person's View/Create/Edit/Review/Approve/Administer permissions and organisation scope.

## 6. Align the Grid and organisation boundaries
- Add/confirm Knowledge permissions for View, Create, Edit, Review, Approve, and Administer, plus an `internal_ai` resource restricted to platform administrators by default.
- Make navigation, routes, tabs, buttons, server functions, data rules, organisation scope, Circle scope, and audit history enforce the same decision.
- Default ordinary operational roles to View only where currently intended; contributors can draft but not publish; organisation owners govern only their organisations; platform administrators alone operate internal guidance.
- Preserve existing Circle behaviour: a Circle may share an approved document but never internal guidance and never grant project access.

## 7. Wire each consuming feature explicitly
- **Knowledge Assistant / Resources:** request `reference_answer`; return only accessible approved references and authorised navigation results.
- **Command Center:** show “Ask Knowledge Base,” apply the same role/organisation filtering, and never reveal inaccessible operational counts.
- **Plan Editor:** request `clinical_reference`; remain advisory and never diagnose, prescribe, or modify a plan automatically.
- **Voice transcription:** use terminology plus module-scoped internal guidance; show corrections for review and never cite hidden guidance.
- **Clinical extraction:** use only extraction guidance explicitly approved for that purpose.
- **Quick Capture:** send generic, patient-free candidates into Draft review; never auto-publish.
- Replace obsolete “upload in /agent/ingest” links and all user-facing “Knowledge Engine” wording with Knowledge Base/Knowledge Assistant wording.

## 8. Make citations traceable
- Return title, version, section/chunk or page when available, effective date, review status, owner, stable document ID, and an authorised source-open action.
- Warn when a source approaches or passes review; exclude expired material when policy requires it.
- Insert structured references from the Plan Editor rather than loose editable labels.
- Ensure superseding a document does not make historical references ambiguous.

## 9. Data transition and activation
- Map legacy `reference`/`kb_answer` material to citable-answer use without broadening its audience; map prompt material only when it is explicitly classified and approved.
- Archive the two current test/demo documents after verification so they cannot ground production answers.
- Preserve all existing chunks and histories during migration; re-index only where required and prevent duplicate chunks/tags.
- Keep both feature flags disabled through migration and role testing. Enable neither automatically; Command Center remains a separate activation decision after operational-data checks.

## 10. Verification and production proof
- Create labelled temporary fixtures for two organisations, multiple roles, one Circle share, terminology-only content, a clinical reference, internal guidance, draft, rejected, superseded, archived, expired, and published content; remove the fixtures after proof.
- Prove allowed and refused paths for View/Create/Edit/Review/Approve/Administer and direct server calls, including custom-role and per-user overrides.
- Prove organisation and Circle isolation, internal-guidance non-disclosure, purpose isolation, draft/archive exclusion, self-approval refusal, stable source opening, citation completeness, and no patient-data joins.
- Walk Knowledge Base, Settings, Resources, Command Center, Plan Editor, voice/clinical extraction, and Quick Capture on desktop and phone.
- Run targeted unit/integration tests, permission parity checks, consistency safeguards, type checks, application tests, clean build, runtime/console/network checks, and inspect the latest build log before completion.

## Technical details
- Apply schema changes through one migration with explicit grants, row-level rules, validation triggers, indexes, and immutable history tables. Feature-flag rows and legacy data classification are separate controlled data updates.
- Server functions use the signed-in caller context for permission and visibility checks; privileged access is used only after authorization and only for the required operation.
- Keep internal guidance in separate tables from `kb_documents`; no ordinary application query or policy can return it.
- Extend the existing permission system rather than creating a parallel role mechanism. Platform administrators retain the existing admin short-circuit; no ordinary role receives internal-AI access by default.
- Record the final architecture rule in `AGENTS.md` and update production/readiness documentation after verification.
