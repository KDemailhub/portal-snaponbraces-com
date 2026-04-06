

# Comprehensive Enhancement Plan

This plan covers 7 major areas: recipient picker UX, password reset + Google sign-in, admin security, transactional email scaffolding, email template saving fix, AI document parser, and admin impersonation mode.

---

## Part 1: Live Search Recipient Picker (Messages)

**Problem**: The New Direct Message dialog uses checkboxes in a scrollable list. Becomes unwieldy with many users.

**Fix** in `src/pages/Messages.tsx`:
- Replace checkbox list with a live-search input + dropdown pattern
- As admin types, show filtered profiles in a dropdown (display_name, email, role/company badge)
- Click to add as a chip below the input; chips show name + X to remove
- Continue typing to search and add more recipients
- Also load `user_assignments` to show company/clinic/lab badge next to each user
- For non-admin: filter dropdown to only show admin users
- Mobile-friendly: dropdown scrollable, chips wrap

---

## Part 2: Password Reset Page + Google Sign-In

### 2a: Dedicated `/reset-password` route

**Current issue**: Password reset redirects to `/profile` which requires auth — user gets stuck.

**Changes**:
- Create `src/pages/ResetPassword.tsx` — reads `type=recovery` from URL hash, shows "Set New Password" form, calls `supabase.auth.updateUser({ password })`
- Update `Auth.tsx` forgot password `redirectTo` to `window.location.origin + '/reset-password'`
- Add route in `App.tsx`: `<Route path="/reset-password" element={<ResetPassword />} />`

### 2b: Google Sign-In (restricted to pre-registered users)

**Approach**: Use Lovable Cloud managed Google OAuth. After Google sign-in succeeds, check if the user exists in `profiles` table (created by admin via Team Management). If not found, sign them out and show error.

**Changes**:
- Use the Configure Social Auth tool to generate the `lovable` module
- Add "Sign in with Google" button in `Auth.tsx`
- After successful OAuth, query `profiles` for the user. If no profile exists → sign out + error toast "Account not registered. Contact admin."
- This ensures only admin-created users can access via Google

---

## Part 3: Admin Account Security

**Options considered**: 2FA via TOTP authenticator. Lovable Cloud supports MFA configuration.

**Implementation**:
- Add MFA enrollment section in `Profile.tsx` for admin users
- Use `supabase.auth.mfa.enroll({ factorType: 'totp' })` to generate QR code
- Show QR code for admin to scan with authenticator app
- Verify with `supabase.auth.mfa.challengeAndVerify()`
- On subsequent logins, if MFA is enrolled, prompt for TOTP code after password
- Update `Auth.tsx` sign-in flow to check for MFA challenge after `signIn`

---

## Part 4: Transactional Email Infrastructure

**Current state**: Email domain `notify.portal.snaponbraces.in` exists (pending DNS). No `send-transactional-email` edge function exists yet.

**Steps**:
1. Call `setup_email_infra` (already done — queue infra exists)
2. Call `scaffold_transactional_email` to create:
   - `send-transactional-email` edge function
   - `handle-email-unsubscribe` edge function
   - `handle-email-suppression` edge function
   - Sample template + registry
3. Create branded templates for key events:
   - `case-submitted` — confirmation to submitter
   - `case-converted` — notify linked users
   - `plan-published` — notify primary/secondary users
   - `plan-approved` / `plan-rejected` — notify admin
   - `invoice-created` — notify linked users
   - `payment-recorded` — notify linked users
   - `new-remark` — notify plan participants
   - `new-message` — notify recipients
4. Create `/unsubscribe` page
5. Wire `sendNotification` in `lib/notifications.ts` to also call `send-transactional-email` when email is enabled on template
6. Deploy all edge functions

---

## Part 5: Email Template Saving Fix

**Problem**: Email templates in `PresetForms.tsx` can't save because `email_templates` table has no INSERT/UPDATE RLS policies for authenticated users.

**Fix**:
- Add RLS policies: admin can INSERT, UPDATE, DELETE on `email_templates`
- Verify the save/update logic in `PresetForms.tsx` email template tab works end-to-end

---

## Part 6: AI Document Parser for Plan Sections

**Feature**: When uploading PDFs or images to a plan section, use AI to analyze the content and auto-populate instructions.

**Implementation**:
- Create edge function `supabase/functions/parse-document/index.ts`
- Accepts file URL, uses Lovable AI (Gemini 2.5 Flash) with image/PDF input
- Returns structured data: extracted text, suggested instructions, detected tooth numbers, clinical notes
- In `PlanEditor.tsx`: add "AI Parse" button next to file upload for image/PDF sections
- When clicked, sends file to edge function, receives parsed data, auto-fills caption/notes
- Also saves the uploaded file as an asset linked to that plan section

---

## Part 7: Admin Impersonation Mode

**Feature**: Admin can "view as" any user to see the portal from their perspective.

**Implementation**:
- Create `src/hooks/useImpersonation.tsx` context provider
- Stores `impersonatedUserId` in state (NOT in localStorage for security)
- When active, overrides `useAuth` user ID and `useRole` role for UI scoping
- `useUserScope` respects impersonation to filter data accordingly
- Add "Impersonate" button in Team Management next to each user
- Show persistent banner at top: "Viewing as [User Name] — Exit" with exit button
- Exit clears impersonation state, returns to admin view
- **Security**: Impersonation is UI-only — actual auth session remains admin. RLS still uses admin's real auth.uid(). The UI filters/scopes data as if the impersonated user were logged in, but database access remains admin-level.
- Only available to admin role users

---

## Part 8: Additional Dental/Orthodontic Presets

The existing seed function in `PresetForms.tsx` already covers most categories. We will enhance it with:

**Additional Work Orders**: Denture, Veneer, Nightguard/TMJ, Model Trimming, Wax-up/Mock-up
**Additional Fee Items**: Refinement Fee, Rush/Priority Fee, Shipping (Domestic/International), Design Fee, Remake Fee
**Additional Taxes**: GST 12% (for specific categories), IGST variants
**Additional Discounts**: Bulk Order 15%, New Client 10%, Annual Contract 20%

These will be added to the `seedDefaults` function.

---

## Database Changes Required

| Change | Method |
|--------|--------|
| Add RLS policies for `email_templates` (admin INSERT/UPDATE/DELETE) | Migration |
| No other schema changes needed | — |

## Files to Create/Modify

| File | Action |
|------|--------|
| `src/pages/Messages.tsx` | Replace checkbox recipients with live-search + chips |
| `src/pages/ResetPassword.tsx` | **New**: Dedicated password reset page |
| `src/pages/Auth.tsx` | Add Google sign-in button + forgot password redirect fix |
| `src/App.tsx` | Add `/reset-password` route |
| `src/pages/Profile.tsx` | Add MFA enrollment section for admin |
| `src/hooks/useImpersonation.tsx` | **New**: Impersonation context |
| `src/components/ImpersonationBanner.tsx` | **New**: Top banner during impersonation |
| `src/pages/TeamManagement.tsx` | Add "Impersonate" button per user |
| `src/hooks/useUserScope.tsx` | Respect impersonation user ID |
| `src/hooks/useRole.tsx` | Respect impersonation for role display |
| `src/lib/notifications.ts` | Wire transactional email sends |
| `src/pages/PresetForms.tsx` | Expand seed defaults, fix email template save |
| `src/pages/PlanEditor.tsx` | Add AI Parse button for uploaded files |
| `supabase/functions/parse-document/index.ts` | **New**: AI document parser edge function |
| `supabase/functions/send-transactional-email/` | **New** (via scaffold tool) |
| `supabase/functions/handle-email-unsubscribe/` | **New** (via scaffold tool) |
| `supabase/functions/_shared/transactional-email-templates/` | **New**: Branded templates for each event |
| `src/pages/Unsubscribe.tsx` | **New**: Email unsubscribe page |
| Migration | RLS for `email_templates` |

## What Is NOT Changing
- Storage bucket configuration
- Existing RLS on core tables
- Archive/restore logic
- Media persistence
- Route structure (except adding 2 new routes)

## Additional Suggestions

Beyond what was requested, here are improvements worth considering:
- **Bulk actions in Global Assets**: Select multiple assets and apply tags, download, or delete in batch
- **Activity timeline on Patient Detail**: Show a chronological feed of all events (messages, plans, invoices, remarks) for a project
- **Dashboard analytics**: Charts showing case volume, revenue, turnaround times by clinic/lab
- **Export to PDF**: Generate branded PDF reports of invoices and treatment plans for offline sharing

