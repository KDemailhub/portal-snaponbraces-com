DO $walk$
DECLARE
  v_owner   uuid := '663e8d65-19f8-48ff-9a60-57fdde51513e'; -- test.clinic@inkd-test.local
  v_org     uuid := 'b9df121c-9039-43fd-870f-3d686ea38ef8'; -- ZZ TEST org
  v_other   uuid := '97627ce3-057c-4b85-a25c-934278d32a24'; -- another tenant
  v_clinic  uuid := '579b5134-1b0e-432b-b937-08368d81a8d1'; -- own clinic, 8 projects
  v_foreign uuid;
  v_prev    text;
  v_ent uuid;
  v_inv public.member_invites;
  v_txt text;
  v_json jsonb;
  v_circle uuid;
BEGIN
  SELECT id INTO v_foreign FROM public.settings_entities WHERE org_id = v_other AND is_deleted = false LIMIT 1;
  SELECT id INTO v_circle FROM public.circles WHERE org_id = v_org AND is_deleted IS NOT TRUE LIMIT 1;

  -- temporary org-owner promotion so the owner path can be walked at all
  SELECT role INTO v_prev FROM public.entity_users
   WHERE user_id = v_owner AND org_id = v_org LIMIT 1;
  UPDATE public.entity_users SET role = 'owner'
   WHERE user_id = v_owner AND org_id = v_org;
  RAISE NOTICE 'temporarily promoted test.clinic from % to owner of ZZ TEST org', v_prev;

  -- ==== act as the org owner ====
  PERFORM set_config('role', 'authenticated', true);
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', v_owner, 'role', 'authenticated')::text, true);

  ASSERT public.org_role_of(v_owner, v_org) = 'owner', 'promotion did not take';
  ASSERT public.can_invite_to_org(v_owner, v_org) IS TRUE, 'owner cannot invite into own org';
  ASSERT public.can_invite_to_org(v_owner, v_other) IS NOT TRUE, 'owner CAN invite into another org — scope hole';
  RAISE NOTICE 'scope: own org yes, other org no';

  ASSERT public.org_role_cap('clinic') = 'owner', 'cap changed for clinic';
  ASSERT public.org_role_cap('user') = 'viewer', 'cap changed for user';
  ASSERT public.org_role_cap('accounts') = 'member', 'cap changed for accounts';
  RAISE NOTICE 'caps: clinic=owner, accounts=member, user=viewer';

  -- elevated invite must park for approval, not be created
  v_inv := public.provision_invite(v_org, 'zz.walk.elevated@inkd-test.local', 'ZZ Walk Elevated',
                                   'coordinator', 'admin', 'clinic', 'ZZ TEST Northgate Dental Clinic', v_clinic);
  ASSERT v_inv.status = 'awaiting_approval', format('elevated invite status was %s, expected awaiting_approval', v_inv.status);
  RAISE NOTICE 'elevated org role -> %', v_inv.status;

  -- zero-access invite must still be refused
  BEGIN
    v_inv := public.provision_invite(v_org, 'zz.walk.zero@inkd-test.local', 'ZZ Walk Zero',
                                     'coordinator', 'member', NULL, NULL, NULL);
    RAISE EXCEPTION 'zero-access invite was ACCEPTED — guard softened';
  EXCEPTION WHEN others THEN
    v_txt := SQLERRM;
    ASSERT v_txt ILIKE '%0 projects%' OR v_txt ILIKE 'Refusing%', format('unexpected error: %s', v_txt);
    RAISE NOTICE 'zero access -> refused: %', left(v_txt, 110);
  END;

  -- deliberate park, recorded as its own thing
  v_inv := public.provision_park_no_access(v_org, 'zz.walk.parked@inkd-test.local', 'ZZ Walk Parked',
                                           'coordinator', 'member', NULL, NULL, NULL,
                                           'Created with no access yet — walk test');
  ASSERT v_inv.intentional_no_access IS TRUE, 'park not recorded as intentional';
  ASSERT v_inv.auth_user_id IS NULL, 'park created a login';
  ASSERT v_inv.no_access_reason IS NOT NULL, 'park has no reason';
  RAISE NOTICE 'parked: status=%, intentional=%, reason=%', v_inv.status, v_inv.intentional_no_access, v_inv.no_access_reason;

  -- park may not be used for elevated rights
  BEGIN
    PERFORM public.provision_park_no_access(v_org, 'zz.walk.parkadmin@inkd-test.local', NULL,
                                            'admin', 'member', NULL, NULL, NULL, NULL);
    RAISE EXCEPTION 'park accepted an elevated global role';
  EXCEPTION WHEN others THEN
    v_txt := SQLERRM;
    ASSERT v_txt ILIKE '%elevated%' OR v_txt ILIKE '%not permitted%', format('unexpected error: %s', v_txt);
    RAISE NOTICE 'park + admin role -> refused: %', left(v_txt, 110);
  END;

  -- parked entry is visible on the reconciliation list
  v_json := public.provision_reconcile_overview(v_org, 15);
  ASSERT (SELECT count(*) FROM jsonb_array_elements(v_json->'stale_invites') e
           WHERE (e->>'intentional_no_access')::boolean IS TRUE) >= 1,
         'parked entry missing from reconciliation list';
  RAISE NOTICE 'reconciliation shows the parked entry';

  -- delete previews: own record yes, other tenant no
  v_json := public.entity_delete_preview(v_clinic);
  RAISE NOTICE 'entity preview: % projects, % rate card(s), % settlement term(s), % people lose access',
    v_json->>'projects', jsonb_array_length(v_json->'rate_cards'),
    jsonb_array_length(v_json->'settlement_terms'), jsonb_array_length(v_json->'people_losing_access');

  IF v_foreign IS NOT NULL THEN
    BEGIN
      PERFORM public.entity_delete_preview(v_foreign);
      RAISE EXCEPTION 'owner could preview another tenant''s record';
    EXCEPTION WHEN others THEN
      v_txt := SQLERRM;
      ASSERT v_txt ILIKE '%not permitted%', format('unexpected error: %s', v_txt);
      RAISE NOTICE 'other tenant record preview -> refused';
    END;
  END IF;

  IF v_circle IS NOT NULL THEN
    v_json := public.circle_delete_preview(v_circle);
    RAISE NOTICE 'circle preview "%": % members, % lose access',
      v_json->>'circle_name', v_json->>'members', jsonb_array_length(v_json->'people_losing_access');
  END IF;

  -- an org owner may NOT create a clinic/lab record: that is platform-admin only
  BEGIN
    INSERT INTO public.settings_entities (entity_name, entity_type, org_id)
    VALUES ('ZZ WALK Northgate', 'clinic', v_org) RETURNING id INTO v_ent;
    RAISE EXCEPTION 'org owner created a record — unexpected write right';
  EXCEPTION WHEN others THEN
    v_txt := SQLERRM;
    ASSERT v_txt ILIKE '%row-level security%' OR v_txt ILIKE '%permission%', format('unexpected error: %s', v_txt);
    RAISE NOTICE 'org owner creating a clinic record -> refused (platform admin only)';
  END;

  -- ==== back to platform, clean up ====
  PERFORM set_config('request.jwt.claims', NULL, true);
  RESET role;

  -- as platform admin: a brand-new record grants nothing, so it cannot satisfy the guard
  INSERT INTO public.settings_entities (entity_name, entity_type, org_id)
  VALUES ('ZZ WALK Northgate', 'clinic', v_org) RETURNING id INTO v_ent;
  ASSERT public.provision_preview_access('coordinator', 'clinic', 'ZZ WALK Northgate', v_ent) = 0,
         'a brand-new record granted projects — guard bypass';
  RAISE NOTICE 'brand-new record grants 0 projects (guard intact)';
  DELETE FROM public.settings_entities WHERE id = v_ent;
  DELETE FROM public.member_invites WHERE email LIKE 'zz.walk.%@inkd-test.local';
  UPDATE public.entity_users SET role = v_prev
   WHERE user_id = v_owner AND org_id = v_org;
  RAISE NOTICE 'cleanup done: walk invites removed, walk record removed, role restored to %', v_prev;
END
$walk$;

SELECT public.access_parity_take('turnB-final');