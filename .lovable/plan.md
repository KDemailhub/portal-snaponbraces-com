

User wants:
1. Admin `inkd@kdx.8shield.net` auto-activates as admin on login — no license key, no /admin-activate step
2. All security fixes
3. Complete any incomplete features

Let me check what's in place. I know:
- `ensure-root-admin` edge function exists (idempotent, sets password + admin role)
- `handle_first_admin` trigger exists but only fires for first admin ever
- `/admin-activate` requires manual license token entry

Let me check security scan and a few key files for incompleteness before planning.
