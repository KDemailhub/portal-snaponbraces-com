# Client roles and switchable service modules

## What's wrong today
- **Joan has the internal Coordinator role.** That role is for your own staff. It lets her open Production Board, Inventory, Finance, Audit logs, Analytics, CRM and Dispatch.
- **Switching a module off for an organisation doesn't hide its pages.** Finance is off for Pan Dental, but Joan could still open the Finance page. The off switch blocks actions, not page opening.
- **Aligner tracking has no switch of its own.** Only the Doctor and Coordinator roles can start tracking, and that rule is fixed. That's why Joan was given Coordinator. A clinic user can't track, and you can't turn tracking on or off per clinic.
- **Nothing stops an internal role being given to an outside client.**

## The model
Two separate questions, answered in two places:

```text
WHO the person is (role)                WHAT the organisation buys (service switches)
- Internal: admin, coordinator,         - Case planning   (send cases, see/approve plans)
  designer, production, dispatch,       - Aligner manufacturing (order aligners, see
  accounts, sales, reception...           production status of THEIR jobs only)
- External: clinic (org admin/front     - Aligner tracking (start tracking, set wear
  desk), doctor                           schedule, share patient link, see progress)
                                        - Shop, Billing (view/approve), Files, Messages
```

- A person can do something only when **both** hold: their role allows it, and their organisation has that service switched on. Patient privacy (only their own organisation's projects) stays the same.
- An organisation can switch services on in any mix: planning only, planning + tracking, manufacturing + tracking, all three, and so on. These services stay linked. A project planned here can be tracked whether or not the aligners were made here.
- The same switches work for internal clinics too.

## Changes
1. **Fix the users**
   - Joan: remove Coordinator. She stays a Clinic user and Pan Dental's organisation admin, with view-only billing.
   - Dr. Tom: Doctor + Clinic, organisation owner. Only he can add people.
   - Esthetic Zone: Kartik and Vasudha are Doctor + owner, Raghu is Doctor, Julieth is Reception. These stay unchanged.
2. **Add a separate "Aligner tracking" permission.** Give it to the Clinic and Doctor roles (and your internal coordinators and admin). Starting tracking, editing it and sharing the patient link all check this permission and the organisation's switch, not a fixed list of roles.
3. **Make "Aligner manufacturing" a client service.** Clients see production status on their own projects only. The internal Production Board, Inventory and vendor details stay internal.
4. **Page access follows the switches.** Each page belongs to a module. When a module is off for the organisation, its pages and menu items disappear and the Next best action card never points to them.
5. **Guard internal roles.** In Workspace Setup and user management, internal roles can't be given to someone who belongs to an outside client organisation. Admins get a clear message explaining why.
6. **Organisation service switches in Workspace Setup.** A simple per-organisation panel with Case planning, Aligner manufacturing, Aligner tracking, Shop and Billing. Pan Dental starts with all of them on. Esthetic Zone keeps its current setup.

## Checks
- Record what each person can do before and after, and confirm that only the intended items change.
- Sign in as Joan, Dr. Tom, Raghu and Julieth. For each, confirm the menu, pages, starting tracking and sharing a patient link, and confirm internal pages are blocked.
- Turn Aligner tracking off for Pan Dental, confirm it disappears for Joan and Tom, then turn it back on.
- Confirm the app builds without errors and there are no screen errors.

## Technical details
- `has_permission` already gates by `org_module_enabled`. Route keys use module `route`, so the org gate never applies to them. `canOpenRouteWithGrants` and a new SQL `route_module(key)` map each route to its owning module, and both client and server check it.
- New permission module `aligner_tracking` (view/create/edit/share). Rewrite the INSERT/UPDATE policies on `aligner_treatments`/`aligner_lots` to `can_access_patient(...) AND has_permission(auth.uid(),'aligner_tracking',action)`. Admin stays as is.
- New org_modules keys: `case_planning`, `aligner_manufacturing`, `aligner_tracking`, `storefront`. Seed them for existing orgs.
- Internal-role guard lives in `manage-user.server.ts` and the Workspace Setup role picker. Internal roles are coordinator, designer, production, dispatch, accounts, sales, customer_agent and admin.
- One access change per step. Apply the DB changes directly (the migration journal is blocked) and record them in the roadmap so they can be re-added.
