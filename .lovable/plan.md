## Root cause

The Notification Center is showing literal `{patient_name}`, `{date_time}`, `{doctor_name}`, `{author}`, `{snippet}` text because of a mismatch between three layers:

1. **DB templates** — two rows in `notification_templates` use **single-brace** placeholders:
   - `appointment_created` → title `Appointment booked — {patient_name}`, body `{patient_name} on {date_time} with {doctor_name}`
   - `new_remark` → title `New remark — {patient_name}`, body `{author}: {snippet}`
2. **Interpolator** (`src/lib/notifications.ts → applyPlaceholders`) only replaces **`{{double-brace}}`** keys. Single-brace placeholders pass through untouched, then get inserted into `notifications.title`/`body` as-is.
3. **Caller payloads** in `AppointmentCalendar.tsx`, `PatientDetail.tsx`, `UserDashboard.tsx` send keys like `patient_name, date, time, type, user_name, remark_text` — none of which match `date_time`, `doctor_name`, `author`, `snippet` even if braces were fixed.

The rest of the catalog (15+ templates in `NotificationSettings.tsx` seed) is already double-brace and works correctly. RLS on `notifications` is already per-user (`user_id = auth.uid()`), so visibility/role scoping is intact — this is purely a rendering bug.

## Fix

### 1. Harden the interpolator (single-file edit)
`src/lib/notifications.ts → applyPlaceholders`:
- Replace both `{{key}}` and `{key}` forms for every placeholder passed in.
- Final cleanup pass strips any leftover `{{…}}` **and** `{…}` tokens so users never see raw placeholders again, even if a future template/caller drifts.
- Keep behavior identical when all placeholders resolve — pure addition, no regression risk for the 15 working templates.

### 2. Normalize the two broken DB templates (migration)
Update `notification_templates` rows in place so they match what callers actually send:

```text
appointment_created
  title: 'Appointment booked — {{patient_name}}'
  body : '{{date}} {{time}} · {{type}}'

new_remark
  title: 'New remark — {{patient_name}}'
  body : '{{user_name}}: {{remark_text}}'
```

Also scan the full table once and convert any other single-brace template to double-brace (defensive `regexp_replace` for `\{([a-z_]+)\}` → `{{\1}}`) so this class of bug cannot recur from old seeds.

### 3. Backfill existing visible notifications (migration)
Strip leftover `{…}` tokens from rows already in `notifications`:

```sql
UPDATE notifications
SET title = regexp_replace(title, '\s*\{[a-z_]+\}\s*', '', 'g'),
    body  = regexp_replace(coalesce(body,''), '\s*\{[a-z_]+\}\s*', '', 'g')
WHERE title ~ '\{[a-z_]+\}' OR body ~ '\{[a-z_]+\}';
```

Cleans the 4 visible rows in the screenshot immediately; no destructive change since the literal placeholder text carries zero information.

### 4. Verification sweep (no code change)
- `rg "\\{[a-z_]+\\}"` across `supabase/functions/_shared/transactional-email-templates/` → confirm React-Email JSX expressions are not affected (they're `{patient_name}` JS interpolations, not string placeholders — different code path, untouched by the SQL).
- Confirm `RLS notifications_select` is `auth.uid() = user_id` (already true per schema dump).
- Run existing vitest suite — only `applyPlaceholders` changed; add no new tests required to keep scope tight, but the function remains pure and trivially correct.

## Out of scope

- No new templates, no UI changes, no email-template edits.
- No changes to `CommunicationHub`, `useActionCenter`, `notify()`, audit pipeline, or per-user notification preferences.
- No changes to RLS or role-permission tables — visibility is already correct.

## Files touched

- `src/lib/notifications.ts` (single function body)
- New migration: normalize 2 `notification_templates` rows + defensive table-wide brace normalization + one-shot `notifications` backfill