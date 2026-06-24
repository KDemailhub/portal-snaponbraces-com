Implement a production-wiring pass across three areas: plan preset rendering, catalogue edit flow, and notification recipient routing.

## 1. Fix plan presets so every builder element actually loads into plans

**Problem found:** the current Plan Editor only converts a subset of preset element types into plan sections. Clinical widgets like feasibility/IPR/model analysis load, but form primitives such as yes/no, radio, checkbox, dropdown, single-line, multiline, number, date, WYSIWYG, notes, file/PDF/HTML placeholders, etc. are currently skipped.

**Plan:**
- Add a generic structured-form section type in the Plan Editor for builder elements that are not one of the existing clinical/media widgets.
- When a preset is loaded, preserve:
  - builder section id/title
  - element id
  - element label
  - element type
  - options
  - required/mandatory flag
  - min/max rules
  - visible_when conditional rule
  - current value
- Render and save these element types in the plan:
  - single line text
  - multiline text
  - WYSIWYG rich text
  - number
  - date
  - yes/no
  - radio
  - checkbox / multi-checkbox
  - dropdown
  - notes
  - file attachment placeholder
  - PDF document placeholder
  - HTML document placeholder
  - image/gallery/video/audio placeholders where appropriate
  - key/value table and table
  - tooth chart
  - signature only where relevant to consent flows, not normal plan editing unless explicitly used
- Store `plan_sections.element_id` when sections are created from a preset, so future edits/traceability can link a filled plan field back to the preset element.
- Keep existing clinical widgets unchanged, but initialize them with their preset metadata instead of losing the element context.
- Add validation before Save/Publish:
  - required text/rich text fields cannot be blank
  - required yes/no/radio/dropdown must have a selected value
  - required checkbox must satisfy at least one selection, plus min/max if configured
  - required files/media must have an uploaded/selected asset
  - required table/key-value table must have at least one filled row
  - required clinical widgets must have meaningful data where applicable
- Show clear inline mandatory markers and block publish/save with a concise list of missing required fields.

## 2. Make mandatory/not mandatory fully editable in the preset builder

**Problem found:** the builder already has a required switch inside element settings, but it is too hidden and not consistently enforced downstream.

**Plan:**
- Keep the existing required switch, but make it visible enough per element row so admins can quickly mark each element mandatory/optional.
- Ensure required state is saved in `presets.fields`, imported/exported in `fields_json`, and respected by Plan Editor and Consent Forms.
- Add preview indicators so admins can confirm mandatory fields before using a preset.

## 3. Fix Catalogue → Plan preset edit so it edits the selected preset directly

**Problem found:** Catalogue opens an embedded PresetForms sheet, but the embedded view still behaves like the whole Preset Forms page: it shows tabs/search/all presets and requires another Edit click. That is why selecting one catalogue row does not feel like editing that row.

**Plan:**
- Add a focused embedded edit mode for Catalogue.
- When Catalogue passes `kind=plan_preset` and `editId=<preset id>`:
  - load only that row into the form
  - hide the tab bar
  - hide the existing preset list/search
  - show only the selected preset editor
  - save closes the sheet and refreshes Catalogue
- For Add new from Catalogue:
  - open the same focused editor with the matching preset type preselected
  - no duplicate tab/list UI
- Apply this to request types/work orders/procedures/fees/taxes/discounts/tags too where they use PresetForms, so Catalogue behaves consistently.
- Keep full PresetForms page unchanged for users who want broad preset browsing.

## 4. Strengthen Catalogue import/export wiring for form-builder data

**Current state:** `fields_json` already exists for plan presets, work orders, request types, and consents.

**Plan:**
- Validate `fields_json` on import instead of silently ignoring malformed JSON.
- Normalize legacy flat fields and new sectioned fields consistently on import.
- Keep round-trip export/import stable for:
  - section titles
  - element ids
  - element types
  - options
  - required flags
  - conditional visibility
  - min/max
- Show imported section/element counts in Catalogue rows so admins can visually confirm they imported the full preset, not just the preset name.

## 5. Add configurable notification recipients instead of always involving admin

**Problem found:** some call sites directly broadcast to admin/coordinator/customer-agent or critical-event recipients. Notification templates currently only control text and email on/off, not who receives the notification.

**Plan:**
- Extend notification template settings with recipient routing controls:
  - Related parties
  - Triggering user/actor
  - Admins
  - Coordinators
  - Customer agents
  - Custom roles
  - Email enabled/disabled
  - In-app notification enabled/disabled
- Default production-safe rules:
  - patient/project updates: related parties only unless explicitly configured
  - appointment requests: selected provider + configured staff roles, not all admins by default
  - critical/security events: admins on by default
  - billing/payment events: accounts + related parties as configured
  - production/dispatch events: production/dispatch/related parties as configured
- Update the central notification helper so all modules resolve recipients through the template’s routing policy.
- Replace hardcoded admin broadcasts where appropriate with the central routing helper.
- Preserve explicit user-targeted notifications where the caller clearly passes a specific recipient.
- Deduplicate recipients before inserting in-app notifications or sending emails.
- Keep patient demographic email fallback only for events configured to notify related patient parties.

## 6. Permission and production-readiness checks

**Plan:**
- Ensure only admins or users with the appropriate settings permission can edit preset/catalogue/notification routing.
- Confirm existing RLS still allows normal users to receive their notifications and does not expose other users’ notifications.
- Ensure no new unauthenticated write paths are introduced.
- Run targeted validation:
  - create a test plan preset with yes/no, radio, checkbox, WYSIWYG, single-line, number, required fields
  - load it into an existing plan and a new plan
  - verify all fields appear, can be filled, saved, reopened, and published
  - verify required fields block save/publish when empty
  - edit the same preset from Catalogue and confirm it opens directly in edit mode
  - export/import Catalogue workbook and confirm `fields_json` round-trips
  - test notification routing with admin on/off and related parties on/off

## Technical notes

- No new backend table is required for the form builder fix; `plan_sections.data_json` plus existing `element_id` can store filled values and builder metadata.
- Notification routing can be added to `notification_templates` as JSON/boolean columns to avoid a larger table migration unless the implementation reveals a separate policy table is cleaner.
- The implementation will avoid changing unrelated modules, but will update the shared notification path so hardcoded admin spam does not continue through existing call sites.