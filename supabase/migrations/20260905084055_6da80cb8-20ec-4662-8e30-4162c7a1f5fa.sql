SELECT public.access_parity_take('turnC-before');

-- Non-admin writers: organisation is stamped, never chosen; and never moved.
CREATE OR REPLACE FUNCTION public.settings_entities_org_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_org uuid; v_n int;
BEGIN
  IF COALESCE(public.has_role(auth.uid(), 'admin'), false) THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    -- Their own organisation, resolved server-side. One led org => unambiguous.
    SELECT eu.org_id INTO v_org
      FROM public.entity_users eu
     WHERE eu.user_id = auth.uid()
       AND eu.org_id IS NOT NULL
       AND eu.removed_at IS NULL
       AND COALESCE(public.org_lead_of(auth.uid(), eu.org_id), false)
     ORDER BY eu.is_primary DESC, eu.created_at
     LIMIT 1;

    IF v_org IS NULL THEN
      RAISE EXCEPTION 'Only a platform admin or an organisation owner/admin may create records.';
    END IF;

    SELECT count(DISTINCT eu.org_id) INTO v_n
      FROM public.entity_users eu
     WHERE eu.user_id = auth.uid()
       AND eu.org_id IS NOT NULL
       AND eu.removed_at IS NULL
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

DROP TRIGGER IF EXISTS trg_settings_entities_org_guard ON public.settings_entities;
CREATE TRIGGER trg_settings_entities_org_guard
  BEFORE INSERT OR UPDATE ON public.settings_entities
  FOR EACH ROW EXECUTE FUNCTION public.settings_entities_org_guard();

-- Owner/admin write rules. Deletion is deliberately absent.
DROP POLICY IF EXISTS "Org leads can create entities" ON public.settings_entities;
CREATE POLICY "Org leads can create entities"
  ON public.settings_entities FOR INSERT TO authenticated
  WITH CHECK (
    COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR COALESCE(public.org_lead_of(auth.uid(), org_id), false)
  );

DROP POLICY IF EXISTS "Org leads can edit entities" ON public.settings_entities;
CREATE POLICY "Org leads can edit entities"
  ON public.settings_entities FOR UPDATE TO authenticated
  USING (
    COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR COALESCE(public.org_lead_of(auth.uid(), org_id), false)
  )
  WITH CHECK (
    COALESCE(public.has_role(auth.uid(), 'admin'), false)
    OR COALESCE(public.org_lead_of(auth.uid(), org_id), false)
  );

SELECT public.access_parity_take('turnC-after');