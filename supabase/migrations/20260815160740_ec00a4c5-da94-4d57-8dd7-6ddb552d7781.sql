-- Fix: count(*) over an empty set returns 0, never NULL, so the "was there a
-- circle before?" test never fired and created Circles were left out of the
-- reversal log. Use a NULL-safe existence check on the circle id instead.
CREATE OR REPLACE FUNCTION public.entity_circle_backfill()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_run uuid := gen_random_uuid(); v_circles int := 0; v_members int := 0;
        r record; v_circle uuid; v_existing uuid;
BEGIN
  FOR r IN
    SELECT se.id, se.entity_name
      FROM public.settings_entities se
     WHERE se.is_deleted = false
       AND se.entity_type IN ('clinic','doctor','lab','company')
       AND se.org_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.entity_circle_optout o WHERE o.entity_id = se.id)
       AND (
         COALESCE(public.has_role(auth.uid(), 'admin'), false)
         OR COALESCE(public.org_lead_of(auth.uid(), se.org_id), false)
       )
     ORDER BY se.entity_name
  LOOP
    v_existing := NULL;
    SELECT id INTO v_existing FROM public.circles WHERE source_entity_id = r.id AND is_deleted = false;

    v_circle := public.ensure_entity_circle(r.id);
    IF v_circle IS NULL THEN CONTINUE; END IF;

    IF v_existing IS NULL THEN
      v_circles := v_circles + 1;
      INSERT INTO public.identity_backfill_log (run_id, source_table, source_id, column_name, old_value, new_value, matched_on)
      VALUES (v_run, 'circles', v_circle, 'source_entity_id', NULL, r.id, 'entity_circle_backfill:created');
    END IF;

    INSERT INTO public.identity_backfill_log (run_id, source_table, source_id, column_name, old_value, new_value, matched_on)
    SELECT v_run, 'circle_members', cm.id, 'member_id', NULL, cm.member_id, 'entity_circle_backfill:member'
      FROM public.circle_members cm
     WHERE cm.circle_id = v_circle AND cm.member_type = 'user'
       AND cm.created_at >= now() - interval '1 minute'
       AND NOT EXISTS (
         SELECT 1 FROM public.identity_backfill_log l
          WHERE l.source_table = 'circle_members' AND l.source_id = cm.id
       );

    SELECT count(*) INTO v_members FROM public.identity_backfill_log
     WHERE run_id = v_run AND source_table = 'circle_members';
  END LOOP;

  RETURN jsonb_build_object('run_id', v_run, 'circles_created', v_circles, 'members_added', COALESCE(v_members, 0));
END $function$;

-- Record the 13 Circles created by run bf8b9a02-c0e0-430b-a33f-868f74d405e4
-- so that run is fully reversible.
INSERT INTO public.identity_backfill_log (run_id, source_table, source_id, column_name, old_value, new_value, matched_on)
SELECT 'bf8b9a02-c0e0-430b-a33f-868f74d405e4'::uuid, 'circles', c.id, 'source_entity_id', NULL,
       c.source_entity_id, 'entity_circle_backfill:created'
  FROM public.circles c
 WHERE c.source_entity_id IS NOT NULL
   AND c.is_deleted = false
   AND NOT EXISTS (
     SELECT 1 FROM public.identity_backfill_log l
      WHERE l.source_table = 'circles' AND l.source_id = c.id
   );