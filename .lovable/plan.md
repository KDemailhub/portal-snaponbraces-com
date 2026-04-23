

# Finish pending polish + new "Tools" library (admin-uploaded apps & docs with role/user gating)

Two parts in one pass.

---

## PART A — Finish what was pending

1. **Visual QA the handbook PDF** — re-render with `pdftoppm`, scan every page for clipped text / overlap / black-box glyphs, fix the generator, refresh `/mnt/documents/snaponbraces-admin-handbook.pdf`.
2. **Settings → "Download admin handbook" button** (admin only) wired to a new `build-admin-handbook` edge function that calls `admin_handbook_snapshot()` RPC and returns a fresh PDF every click — always current, no stale artefact.
3. **NotificationBell symmetry** — route through `useNavCounts` so totals can never disagree (no behavioural change).
4. **Auth-email branded templates** — already scaffolded; will trigger automatically the moment your DNS shows verified in Cloud → Emails. No action from you needed beyond the link.

---

## PART B — New "Tools" library (the cephalometric-style use case)

Goal: you upload **documents, images, and self-contained mini-apps** (HTML/CSS/JS) into Settings, mark each one with role / user-id access, and selected users see them under a new **Resources → Tools** tab.

### How users see it
- New **"Tools"** tab on the existing Resources page, beside the RAG search.
- Card grid: icon, title, short description, type chip (`Document` · `Image` · `App`), open button.
- **Documents/images** open in `FilePreviewModal` (existing component).
- **Apps** open in a dedicated `/tools/:slug` route that renders the HTML inside a **sandboxed iframe** (see security below).
- Bottom-nav badge shows when a tool is newly assigned to you (uses `useNavCounts`).

### How admins manage it
- New page **Settings → Tools Library** (admin only):
  - Upload a doc/image/zip/single-HTML, set title, description, icon, category.
  - Access: choose `Everyone`, specific roles (multi-select), or specific users (multi-select via existing live picker).
  - Versioning: each upload bumps `version`, prior versions stay restorable.
  - Toggle Active / Archive. Soft-delete only.
  - Audit log on every upload, edit, access change, and toggle.

### Schema (one new table + uses existing storage)
```text
public.tools
  id uuid pk
  slug text unique
  title text
  description text
  kind text check in ('document','image','app')
  storage_path text          -- in `tools` bucket
  entry_file text             -- 'index.html' for apps
  version int default 1
  icon text                   -- lucide icon name
  category text
  visibility text check in ('everyone','roles','users')
  allowed_roles text[]
  allowed_user_ids uuid[]
  is_active boolean default true
  is_deleted boolean default false
  created_by uuid, created_at, updated_at

public.tool_views   -- for "new for you" badge
  tool_id, user_id, last_viewed_at
```

New private `tools` storage bucket. RLS: only admins INSERT/UPDATE/DELETE; everyone can SELECT a row only when `is_active AND NOT is_deleted AND (visibility='everyone' OR role in allowed_roles OR uid in allowed_user_ids)`. File reads go through a `get-tool-asset` edge function that re-checks the same rule and returns a short-lived signed URL — direct bucket reads are blocked.

### Security model for embedded apps (this is the critical part)

Your sample (`ceph1.html`) is exactly safe to host because it is fully self-contained and only manipulates its own DOM. The risk only appears if a hosted app tries to talk back to the parent app or read your data. We neutralise that with **defence in depth**:

1. **Sandbox iframe** with a strict allowlist:
   `sandbox="allow-scripts allow-pointer-lock allow-downloads"` — note **no `allow-same-origin`**. This means the embedded JS:
   - cannot read cookies / localStorage / sessionStorage of the parent
   - cannot reach the Supabase session
   - cannot navigate the parent
   - cannot call your APIs as the user
2. **Served from a different origin path** (`/tools-frame/:slug`) so even if `allow-same-origin` were ever flipped on, it still couldn't touch the parent app's storage.
3. **Strict CSP on the frame document**: `default-src 'self'; img-src data: blob: https:; script-src 'unsafe-inline' 'self'; connect-src 'none'; frame-ancestors 'self'` — kills outbound network calls (the ceph tool doesn't need any).
4. **Server-side HTML sanitiser** on upload using DOMPurify (Deno) — strips `<script src="http…">` to external CDNs, strips `<iframe>`, `<object>`, `<embed>`, event handlers pointing to URLs. Inline scripts are kept (your ceph tool relies on them).
5. **No upload of `.exe`, `.bat`, `.sh`** — MIME allowlist: html, css, js, json, png, jpg, svg, webp, woff/2, pdf, csv, txt, zip (zip is unpacked server-side and re-validated file by file).
6. **Per-tool size cap** 20 MB, per-file cap 10 MB.
7. **Audit + telemetry**: every open is logged via `logAction` so you see who used what.

**Net effect:** an embedded tool is a safe calculator/utility — it cannot exfiltrate patient data, cannot impersonate the user, cannot mutate your DB, and cannot break the host UI. The worst a malicious upload could do is render bad content **inside its own iframe** — recoverable by archiving the tool.

### What it does NOT do
- Does not give embedded apps access to patients, invoices, or any backend.
- Does not let non-admins upload tools.
- Does not store the HTML in `public/` — everything sits behind RLS + signed URLs.
- Does not affect Plans, Cases, Billing, Production data flows.

### Where it lives in the IA
- **Sidebar → Resources → Tools** (new tab). Placement keeps it next to the existing knowledge base & visual guides.
- **Settings → Admin → Tools Library** for management.
- Bottom-nav: a small dot on Resources when a new tool is assigned.

---

## Deliverables in this run
1. Re-QA'd handbook PDF in `/mnt/documents/`.
2. `build-admin-handbook` edge function + Settings download button.
3. NotificationBell wired to `useNavCounts`.
4. Migration: `tools` table, `tool_views` table, `tools` storage bucket + RLS.
5. `get-tool-asset` edge function (signed URL with re-check).
6. Pages: `Settings/ToolsLibrary` (admin), `Resources` Tools tab (all roles), `/tools/:slug` viewer with sandboxed iframe + CSP.
7. Server-side HTML sanitiser + zip validator.
8. Audit wiring on upload / edit / access change / open.

If you're happy, reply **continue** and I'll execute. Default sandbox posture if you don't specify: `allow-scripts` only (safest), no network egress allowed from the frame.

