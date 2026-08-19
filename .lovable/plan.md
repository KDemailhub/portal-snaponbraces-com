# Scope the staff directory (`profiles`) — the second half of the boundary

Measured live before writing this:

- `profiles` SELECT policies today: `Users can read own profile (user_id = auth.uid())`,
  `Admin can read all profiles (has_role(admin))`, and
  `Authenticated can read staff directory USING (is_internal = true)` — the last one is the leak.
- `is_internal`: 6 true, 14 false. So the "7 profiles" every non-admin sees is those 6 plus self.
- `profiles_public` is `security_invoker=true` over `profiles`, exposing
  `user_id, display_name, clinic_name, thumbnail_url, is_internal` (no email).

## The four known readers — what actually breaks

1. **The `profiles` policy itself** — replaced. This is the change.
2. **`profiles_public` (security_invoker)** — this is the real blast radius, larger than the ask
   implies. 20 call sites read it purely to turn an actor id into a name: appointments,
   dashboard, patient detail, expenses, patient portal, notes ledger, edit history, record
   history, mentions in CommunicationHub, procedure execution, treatment plan options,
   `UserMultiPicker`, `CirclesTab`. Scoping the base table alone would silently turn out-of-scope
   actor names into "Unknown" across all of them.
3. **`TeamManagement.tsx:86-87`** — reads `profiles` with `.neq('is_internal', false)`. That filter
   becomes meaningless once the policy stops keying on `is_internal`; the row set becomes
   whatever RLS allows. The route is already `settings.administer`-gated, so in practice admins
   and org leads.
4. **test-world (`test-world.server.ts:81`)** — sets `is_internal: false` on the 14 ZZ TEST
   accounts. Once the policy no longer reads `is_internal`, that flag stops hiding them; they are
   hidden or shown by the same scoping rule as everyone else. The column stays (it still marks
   internal staff vs external contacts), it just stops being a security control.

**Recipient picker:** `Messages.tsx:86` (`loadProfiles`) reads `profiles_public`, so a naive scoping
would empty the picker for a stranded user. `message_platform_admins()` and
`reachable_admin_count()` are both SECURITY DEFINER and read `profiles` internally, so the Zero
Access Panel "Message the administrator" path is unaffected by any policy change — that is proven
by their definitions, and will be re-proven live.

## What gets built

### 1. `public.can_read_profile(_viewer uuid, _target uuid)`
SECURITY DEFINER, STABLE, `search_path = public` — same shape as `can_read_entity`, reusing its
branches rather than inventing a second vocabulary. True when:

1. `_viewer = _target` (own profile);
2. `has_role(_viewer,'admin')` — platform admin sees all;
3. the two share a live `entity_users` membership on the same entity;
4. the two are members of entities in the same `org_id`;
5. the two share a Circle (`circle_members.member_type='user'` on the same circle, via
   `circle_has_member`).

Then replace `Authenticated can read staff directory` with
`USING (public.can_read_profile(auth.uid(), user_id))`. The self and admin policies stay
untouched, so nothing can strand a user from their own row.

### 2. Keep name resolution alive: `profiles_public` becomes SECURITY DEFINER, names only
`profiles_public` is redefined with `security_invoker = false` and narrowed to
`user_id, display_name, thumbnail_url` — `clinic_name`, `email` and `is_internal` come off the
view. All 20 actor-name call sites keep working unchanged; the identity leak that matters
(email, clinic affiliation, an enumerable staff list with contact details) closes on the base
table.

This is a deliberate, stated trade-off: **display names remain resolvable platform-wide; contact
details and the directory itself become org-scoped.** The alternative — scoping names too —
means rewriting 20 call sites onto a definer RPC in the same turn as an access change, which
violates the one-change-per-turn rule for access.

### 3. Directory + picker surfaces
- `TeamManagement.tsx`: drop the `.neq('is_internal', false)` security-by-filter and rely on RLS;
  keep an explicit internal/external display filter only as a UI toggle.
- `Messages.tsx` recipient picker: read the scoped `profiles` (not the definer view) **union** the
  admins already exposed by `reachable_admin_count()` logic, via a new definer RPC
  `list_message_recipients()` returning readable profiles plus non-test platform admins. This
  guarantees the invariant the ask names: no signed-in user can end up with an empty picker.
  If that RPC cannot be proven working in this turn, the profiles policy change is rolled back
  in the same turn and reported unfinished.

## Verification (Turn 5 standard)

1. `access_parity_take('pre_profile_scoping')` before any DDL, `post_profile_scoping` after.
2. Direction check per cell: any `false → true` aborts the turn and gets reported, not shipped.
3. Measured per-login table from real signed-in sessions (`test.sales`, `test.agent`,
   `test.coordinator`, `test.admin`, plus Dr. Kavita's real account): staff profiles visible,
   recipient-picker options, entities visible — shown against today's uniform 7 so the numbers
   differ by role rather than being asserted to.
4. Stranded-user proof: sign in as an account with zero access, render the Zero Access Panel,
   click through "Message the administrator" / "Message the administrators", and show the
   resulting `communications` row with its admin `recipient_ids`.
5. Actor-name spot check on a page whose actors sit outside the viewer's org (patient detail
   history / record history) to confirm no "Unknown" regression from step 2.
6. Guards: `lint-schema-drift`, `lint-uncapped-queries` (243), `lint-soft-delete` (77), `tsgo`.
7. `docs/PRODUCTION-STATUS.md` updated with the measured before/after table and the explicit
   names-visible / contacts-scoped trade-off.

## Technical notes

- Two migrations: helper first, policy + view swap second, so the predicate is testable before
  any grant moves.
- `is_internal` is retained as a classification column; a comment on it records that it is no
  longer an access control.
- `@dummy.local` entity emails remain a separate clean-up item.
