

# Comprehensive Enhancement: Bulk Asset Delete, Billing Filters, CRM Module

## What's Being Built

### Part A: Quick Fixes (3 items)
1. **Journey link image lightbox** — Already implemented. `FilePreviewModal` is imported and wired up in `JourneyView.tsx` (line 191). No change needed.
2. **Bulk delete for assets** — Add checkbox selection (select one, many, or all after search/filter) with a bulk permanent delete button in `GlobalAssets.tsx`. Admin-only.
3. **Billing advanced filters** — Add filter dropdowns for clinic, lab, company, and project in `BillingList.tsx`. Fetch entity data from `settings_entities` and patient names from `invoices.client_details`.

### Part B: CRM Hub (New Page + Route)
A new `/crm` page accessible to admin via sidebar, combining the existing Team Management and Settings (entities) into a unified relational view.

**Layout:**
- Left panel: searchable list of all entities (Users, Clinics, Labs, Companies) with type filter tabs
- Right panel: detail view of selected entity showing:
  - **Profile card**: name, email, phone, address, GST — editable inline
  - **Linked entities**: e.g., users assigned to this clinic, or clinics assigned to this user
  - **Linked projects**: patients where this entity is primary/secondary user or named in clinic/lab/company fields
  - **Linked invoices**: invoices where client/merchant matches this entity
  - **Linked assets**: assets from linked projects
  - **Linked case requests**: cases from linked projects
  - **Activity timeline**: audit_logs filtered by this entity's user_id or target_name
  - **Ledger**: sum of invoices, receipts, expenses for this entity
  - **Chat**: communications filtered by related entity

**Admin capabilities on user-type entities:**
- Edit display name, email, password (via existing `manage-user` edge function)
- Add/remove entity assignments (reuse existing `user_assignments` CRUD)
- Delete user (via existing edge function)
- View password hint

**Admin capabilities on non-user entities (clinic/lab/company):**
- Edit all fields (via existing `settings_entities` table)
- See all linked users (from `user_assignments`)
- See all linked projects (from `patients` where clinic_name/lab_name/company_name matches)
- Delete entity (soft-delete via `is_deleted`)

**Each linked item is clickable** — navigates to the relevant detail page (project, invoice, case request) using existing routes.

---

## Technical Implementation

### Step 1: Bulk Delete in GlobalAssets.tsx
- Add `selectedIds: Set<string>` state
- Add checkbox on each asset card/row (admin only, real assets only)
- Add "Select All (filtered)" toggle in toolbar
- Add "Delete Selected (N)" button that triggers AlertDialog confirmation
- Reuse existing `permanentDeleteAsset` logic in a loop
- Clear selection after delete

### Step 2: Billing Filters in BillingList.tsx
- Fetch `settings_entities` on mount to get clinic/lab/company lists
- Extract unique `client_details.name` values from invoices for entity filter
- Add filter dropdowns: Clinic, Lab, Company (from entities), Project (from unique patient_names)
- Apply filters in the `filtered` useMemo alongside existing search/status/sort
- Store additional metadata on InvoiceRow: `clinic_name`, `lab_name`, `company_name` (from linked patient)

### Step 3: CRM Hub Page
**New file: `src/pages/CRMHub.tsx`**

Data sources (all existing, no schema changes):
- `profiles` — user info
- `user_roles` — role
- `user_assignments` — entity links
- `settings_entities` — clinic/lab/company details
- `patients` — projects (match by clinic_name, lab_name, company_name, primary_user_id, secondary_user_id)
- `invoices` — linked billing
- `receipts` — linked payments
- `expenses` — linked expenses
- `audit_logs` — activity (filter by user_id or target_name)
- `communications` — messages
- `assets` — files
- `case_requests` — cases

Admin actions reuse existing:
- `supabase.functions.invoke('manage-user', ...)` for user CRUD
- Direct `supabase.from('user_assignments')` for assignment CRUD
- Direct `supabase.from('settings_entities')` for entity CRUD
- Direct `supabase.from('profiles')` for profile updates

**No new database tables or migrations needed.** All data already exists.

### Step 4: Route & Navigation
- Add route: `<Route path="crm" element={<ProtectedRoute requireAdmin><CRMHub /></ProtectedRoute>} />`
- Add sidebar link: CRM icon in admin section (between Team and Settings, or replacing Team link)
- Keep existing `/team` and `/settings` routes as-is for backward compatibility

### Step 5: Safety & Disclaimers
- When admin deletes a linked entity, show warning: "This entity is linked to N projects, M invoices. Deleting will remove access but not delete linked records."
- When admin deletes assets permanently, linked reports show existing "content removed" placeholder (already implemented in `MediaMissing` component)
- All operations use existing RLS policies — no new security surface

---

## Files to Create/Modify

| File | Action |
|------|--------|
| `src/pages/GlobalAssets.tsx` | Add bulk select + bulk delete |
| `src/pages/BillingList.tsx` | Add entity/project filter dropdowns |
| `src/pages/CRMHub.tsx` | **New**: Full CRM hub with entity list + detail panels |
| `src/App.tsx` | Add `/crm` route |
| `src/components/Sidebar.tsx` | Add CRM nav link for admin |

## What Is NOT Changing
- Database schema — no migrations
- RLS policies
- Existing Team Management and Settings pages (kept for backward compat)
- Edge functions
- Media integrity system
- Share link behavior

