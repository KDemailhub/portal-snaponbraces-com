
-- Helper index for fast dedupe scans
CREATE INDEX IF NOT EXISTS idx_presets_dedupe_key
  ON public.presets (type, category, lower(coalesce(code, name)))
  WHERE is_deleted = false;

-- Slugify helper (local, immutable)
CREATE OR REPLACE FUNCTION public._slugify(txt text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(
    regexp_replace(lower(coalesce(txt,'')), '[^a-z0-9]+', '-', 'g'),
    '(^-+|-+$)', '', 'g'
  );
$$;

-- Backfill missing codes (admin only)
CREATE OR REPLACE FUNCTION public.admin_backfill_preset_codes()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  base text;
  candidate text;
  n int;
  updated int := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin role required';
  END IF;

  FOR r IN
    SELECT id, type, category, name FROM public.presets
    WHERE is_deleted = false AND (code IS NULL OR btrim(code) = '')
    ORDER BY created_at
  LOOP
    base := public._slugify(r.name);
    IF base = '' THEN base := 'item'; END IF;
    candidate := base;
    n := 1;
    WHILE EXISTS (
      SELECT 1 FROM public.presets p
      WHERE p.is_deleted = false
        AND coalesce(p.type,'') = coalesce(r.type,'')
        AND coalesce(p.category,'') = coalesce(r.category,'')
        AND lower(p.code) = candidate
        AND p.id <> r.id
    ) LOOP
      n := n + 1;
      candidate := base || '-' || n;
    END LOOP;
    UPDATE public.presets SET code = candidate WHERE id = r.id;
    updated := updated + 1;
  END LOOP;

  INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, user_name, details, severity)
  VALUES ('catalog.backfill_codes', 'presets', auth.uid()::text, 'preset code backfill',
          auth.uid(), coalesce((SELECT email FROM auth.users WHERE id = auth.uid()), 'admin'),
          'updated ' || updated || ' rows', 'normal');

  RETURN jsonb_build_object('updated', updated);
END;
$$;

-- Dedupe presets within each (type, category) by lower(code|name).
-- Survivor = oldest. Losers' FKs are repointed, then losers are soft-deleted.
CREATE OR REPLACE FUNCTION public.admin_dedupe_presets(dry_run boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  grp record;
  survivor_id uuid;
  survivor_name text;
  loser_ids uuid[];
  loser_names text[];
  groups jsonb := '[]'::jsonb;
  total_groups int := 0;
  total_losers int := 0;
  total_repointed int := 0;
  n int;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'admin role required';
  END IF;

  FOR grp IN
    SELECT type, category, lower(coalesce(nullif(code,''), name)) AS key,
           array_agg(id ORDER BY created_at) AS ids,
           array_agg(name ORDER BY created_at) AS names
    FROM public.presets
    WHERE is_deleted = false
    GROUP BY type, category, lower(coalesce(nullif(code,''), name))
    HAVING count(*) > 1
  LOOP
    survivor_id := grp.ids[1];
    survivor_name := grp.names[1];
    loser_ids := grp.ids[2:array_length(grp.ids,1)];
    loser_names := grp.names[2:array_length(grp.names,1)];
    total_groups := total_groups + 1;
    total_losers := total_losers + coalesce(array_length(loser_ids,1),0);

    groups := groups || jsonb_build_object(
      'type', grp.type, 'category', grp.category, 'key', grp.key,
      'survivor_id', survivor_id, 'survivor_name', survivor_name,
      'loser_ids', to_jsonb(loser_ids), 'loser_names', to_jsonb(loser_names)
    );

    IF NOT dry_run THEN
      UPDATE public.procedure_records
        SET preset_id = survivor_id
        WHERE preset_id = ANY(loser_ids);
      GET DIAGNOSTICS n = ROW_COUNT; total_repointed := total_repointed + n;

      UPDATE public.case_request_items
        SET preset_id = survivor_id
        WHERE preset_id = ANY(loser_ids);
      GET DIAGNOSTICS n = ROW_COUNT; total_repointed := total_repointed + n;

      UPDATE public.presets
        SET is_deleted = true, deleted_at = now(), deleted_by = auth.uid()
        WHERE id = ANY(loser_ids);
    END IF;
  END LOOP;

  IF NOT dry_run THEN
    INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, user_name, details, severity, new_value)
    VALUES ('catalog.dedupe_presets', 'presets', auth.uid()::text, 'preset dedupe',
            auth.uid(), coalesce((SELECT email FROM auth.users WHERE id = auth.uid()), 'admin'),
            total_groups || ' groups · ' || total_losers || ' losers · ' || total_repointed || ' refs repointed',
            'critical',
            left(groups::text, 4000));
  END IF;

  RETURN jsonb_build_object(
    'dry_run', dry_run,
    'groups', groups,
    'total_groups', total_groups,
    'total_losers', total_losers,
    'total_repointed', total_repointed
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_backfill_preset_codes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_dedupe_presets(boolean) TO authenticated;
