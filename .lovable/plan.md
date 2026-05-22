## Goal

Make `inkd@kdx.8shield.net` the super-admin of this remixed workspace, using the password `inkd*MKDBC#`.

## How it works today

- The email `inkd@kdx.8shield.net` is already hard-coded as the root admin in `supabase/functions/ensure-root-admin/index.ts`.
- On app boot, `useRootAdminBoot` calls that edge function. It:
  - Creates the user if missing (using the `ROOT_ADMIN_PASSWORD` secret).
  - If the user already exists, it ONLY ensures the `admin` role — it never resets the password (to avoid invalidating live sessions).
- In this remixed project, no user exists yet AND the `ROOT_ADMIN_PASSWORD` secret is not set, so bootstrap can't create the account.

## Plan

1. Add the secret `ROOT_ADMIN_PASSWORD` with value `inkd*MKDBC#` (you'll enter it in the secure form — I never see or store it in code).
2. Trigger the `ensure-root-admin` edge function once. It will create `inkd@kdx.8shield.net` with that password and grant it the `admin` role.
3. You sign in at `/auth` with:
   - Email: `inkd@kdx.8shield.net`
   - Password: `inkd*MKDBC#`
4. After confirming sign-in works, recommend changing the password from Profile → Security (and rotating the secret) so the bootstrap password isn't reusable.

## Notes

- If the user somehow already exists (e.g. from a prior run) with a different password, bootstrap won't overwrite it. In that case I'll guide you to use "Forgot password?" on `/auth` to reset it to your chosen value.
- No code changes are needed — this is purely a secret + one-time function invocation.
