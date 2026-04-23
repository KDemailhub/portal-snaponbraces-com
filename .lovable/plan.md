

# Visual Help Guide System

Replace the text-based manual with an **image-based visual guide system** — admins upload screenshots/diagrams with names, tag them to modules, and order them. Other users see only what their RBAC allows. Clicking the help icon (post-login) opens a right-side slider; clicking any image enlarges it as a guide.

## What you get

**For all users (post-login):**
- `?` icon in header → opens a **right-side slide-over pane** (Sheet)
- Pane shows visual guides as a grid: thumbnail + image name as caption
- Filtered automatically to: guides tagged to the current page's module + guides tagged "General"
- Tabs: *This page* / *All available*
- Click any image → full-screen lightbox with name, description, prev/next navigation

**For superadmin only:**
- New page `/admin/visual-guides` (also tile in Settings → Admin shortcuts and sidebar Admin section)
- Upload images (drag-drop, multi-file)
- For each image: set **Name**, optional **Description**, **Module tag** (dropdown of app modules + "General"), **Sequence number**, **Visible to roles** (multi-select chips: admin/doctor/clinic/lab/production/coordinator/dispatch/designer/customer_agent/accounts/sales/receptionist/patient/all)
- Reorder via drag handle, edit inline, soft-delete, restore
- Bulk actions: re-tag, re-sequence, delete

## Removing the old manual

- Delete `src/pages/Help.tsx`, `src/pages/AdminManual.tsx`, `src/lib/manual.ts`, `src/lib/manual-routes.ts`
- Drop `manual_topics` table (migration)
- Remove `/help`, `/admin/manual` routes from `App.tsx`
- Remove "Manual" entries from Settings/Sidebar admin shortcuts

## Features borrowed from referenced projects

**From `inKD management` (most relevant — same image-guide pattern):**
- `MediaExpandedView` lightbox pattern → image enlargement modal with prev/next
- `BulkUploadDialog` drag-drop multi-file upload UX
- `MediaGrid` thumbnail layout with hover overlays
- Role-filtered section visibility pattern from `AppManual.tsx` (filter logic only, not the static text)
- `SearchableTagInput` for module/role tagging UI

**From `Expense & Investment Companion`:** Nothing safe/relevant to integrate. Its license-gate auth and namespace isolation conflict with this app's company-first RBAC and would be a security regression. **Skipping.**

All borrowed patterns are reimplemented locally using this app's existing primitives (`Sheet`, `Dialog`, `useDropzone` already in repo, `useRole`, `useAuthBootstrap`) — no cross-project code copy, no new dependencies, no conflicts with existing RLS.

## Technical implementation

**1. Database (migration)**

```sql
create table public.visual_guides (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  image_path text not null,        -- storage path in case-files bucket
  module_tag text not null default 'general',
  visible_roles text[] not null default '{all}',
  sort_order integer not null default 0,
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
create index on visual_guides (module_tag, sort_order) where is_deleted = false;

alter table visual_guides enable row level security;

-- Read: everyone authenticated; role filter applied client-side using visible_roles
create policy "auth read guides" on visual_guides for select
  to authenticated using (is_deleted = false);

-- Write/delete: admin only
create policy "admin write guides" on visual_guides for all
  to authenticated using (has_role(auth.uid(), 'admin'))
  with check (has_role(auth.uid(), 'admin'));

drop table if exists public.manual_topics cascade;
```

Storage: reuse existing private `case-files` bucket under prefix `visual-guides/`. Signed URLs via existing `getAssetUrl()` helper — no new bucket, no public exposure.

**2. New files**
- `src/lib/visual-guides.ts` — fetch, filter (by role + module_tag), upload helpers
- `src/lib/module-tags.ts` — canonical list of module tags derived from existing `nav-catalogue.ts` (Dashboard, Patients, Case Submission, Plan Editor, Billing, Production, Dispatch, Inventory, CRM, Messaging, Settings, General, etc.)
- `src/components/VisualGuidePane.tsx` — right-side `Sheet` triggered by header `?`. Loads guides, filters by current route's module + role, renders grid + lightbox
- `src/components/VisualGuideLightbox.tsx` — full-screen `Dialog` with image, name, description, prev/next
- `src/pages/AdminVisualGuides.tsx` — admin CRUD page with drag-drop upload, inline edit, drag-to-reorder (`@dnd-kit/sortable` already used in repo)

**3. Wiring**
- `Header.tsx`: replace `navigate('/help?ctx=...')` with opening `<VisualGuidePane>` (controlled state). Pass `currentRoute` for module detection.
- `App.tsx`: remove `/help` and `/admin/manual` routes; add `/admin/visual-guides` (admin-gated).
- `Sidebar.tsx`: replace any "Manual" admin entry with "Visual Guides".
- `Settings.tsx`: in admin shortcuts tile, swap manual link for "Visual Guides".
- `Auth.tsx`: keep the inline "Getting Started" dialog (already in place) — it stays text-based since pre-login users can't have RBAC-filtered guides.

**4. Performance & safety**
- Lazy-load `VisualGuidePane` and `AdminVisualGuides` via `React.lazy`
- Thumbnails: signed URL with TTL 600s, cached via existing `useAssetUrl` hook
- Lightbox image loaded on demand only
- No new heavy deps; reuses dnd-kit, Sheet, Dialog, dropzone already in bundle
- RLS keeps content private; no public access path

## Out of scope (not doing)
- Migrating existing `manual_topics` rows (per your direction: contents are removed entirely)
- Pre-login visual guides (security: requires auth)
- Video guides (images only per your spec)

