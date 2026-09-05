SELECT public.access_parity_take('turnC2-before');

CREATE OR REPLACE FUNCTION public.can_read_entity(_user uuid, _entity uuid)
RETURNS boolean
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT _user IS NOT NULL AND _entity IS NOT NULL AND (
    public.has_role(_user, 'admin')
    OR (
      EXISTS (
        SELECT 1 FROM public.settings_entities t
         WHERE t.id = _entity AND COALESCE(t.is_deleted, false) = false
      )
      AND (
        EXISTS (
          SELECT 1 FROM public.entity_users eu
          WHERE eu.user_id = _user AND eu.entity_id = _entity AND eu.removed_at IS NULL
        )
        OR EXISTS (
          SELECT 1 FROM public.user_assignments ua
          WHERE ua.user_id = _user
            AND ua.assignment_entity_id = _entity
            AND (ua.expires_at IS NULL OR ua.expires_at > now())
        )
        OR EXISTS (
          SELECT 1 FROM public.circle_resources cr
          JOIN public.circles c ON c.id = cr.circle_id AND COALESCE(c.is_deleted, false) = false
          WHERE cr.resource_type = 'entity' AND cr.resource_id = _entity
            AND public.circle_has_member(c.id, _user)
        )
        OR EXISTS (
          SELECT 1 FROM public.circles c
          WHERE c.source_entity_id = _entity AND COALESCE(c.is_deleted, false) = false
            AND public.circle_has_member(c.id, _user)
        )
        OR EXISTS (
          SELECT 1
          FROM public.settings_entities se
          JOIN public.entity_users eu
            ON eu.user_id = _user AND eu.removed_at IS NULL
          JOIN public.settings_entities mine ON mine.id = eu.entity_id
          WHERE se.id = _entity
            AND se.org_id IS NOT NULL
            AND mine.org_id = se.org_id
            AND COALESCE(mine.is_deleted, false) = false
        )
        -- An organisation owner/admin sees their own organisation's records.
        -- Without this, a record they just created is invisible to them.
        OR EXISTS (
          SELECT 1 FROM public.settings_entities se
          WHERE se.id = _entity
            AND se.org_id IS NOT NULL
            AND COALESCE(public.org_lead_of(_user, se.org_id), false)
        )
      )
    )
  )
$function$;

-- Restore the guard without the temporary diagnostic logging.
CREATE OR REPLACE FUNCTION public.settings_entities_org_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_org uuid; v_n int;
BEGIN
  IF COALESCE(public.has_role(auth.uid(), 'admin'), false) THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT eu.org_id INTO v_org FROM public.entity_users eu
     WHERE eu.user_id = auth.uid() AND eu.org_id IS NOT NULL AND eu.removed_at IS NULL
       AND COALESCE(public.org_lead_of(auth.uid(), eu.org_id), false)
     ORDER BY eu.is_primary DESC, eu.created_at LIMIT 1;
    IF v_org IS NULL THEN
      RAISE EXCEPTION 'Only a platform admin or an organisation owner/admin may create records.';
    END IF;
    SELECT count(DISTINCT eu.org_id) INTO v_n FROM public.entity_users eu
     WHERE eu.user_id = auth.uid() AND eu.org_id IS NOT NULL AND eu.removed_at IS NULL
       AND COALESCE(public.org_lead_of(auth.uid(), eu.org_id), false);
    IF v_n > 1 AND NEW.org_id IS NOT NULL THEN
      IF NOT COALESCE(public.org_lead_of(auth.uid(), NEW.org_id), false) THEN
        RAISE EXCEPTION 'You may only create records in an organisation you lead.';
      END IF;
      RETURN NEW;
    END IF;
    NEW.org_id := v_org;   -- stamped, not chosen
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.org_id IS DISTINCT FROM OLD.org_id THEN
      RAISE EXCEPTION 'A record cannot be moved to another organisation.';
    END IF;
    IF NEW.is_deleted IS DISTINCT FROM OLD.is_deleted THEN
      RAISE EXCEPTION 'Only a platform admin may delete or restore a record.';
    END IF;
    RETURN NEW;
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public.settings_entities_org_guard() FROM PUBLIC, anon, authenticated;

DROP TABLE IF EXISTS public.zz_turnc_log;

SELECT public.access_parity_take('turnC2-after');