CREATE OR REPLACE FUNCTION public.resolve_entity_id(_kind text, _raw text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE _id uuid; _n int;
BEGIN
  IF public.norm_entity_name(_raw) IS NULL THEN RETURN NULL; END IF;

  SELECT count(*) INTO _n
  FROM public.settings_entities se
  WHERE coalesce(se.is_deleted,false) = false
    AND se.entity_type = _kind
    AND public.norm_entity_name(se.entity_name) = public.norm_entity_name(_raw);

  IF _n <> 1 THEN RETURN NULL; END IF;

  SELECT se.id INTO _id
  FROM public.settings_entities se
  WHERE coalesce(se.is_deleted,false) = false
    AND se.entity_type = _kind
    AND public.norm_entity_name(se.entity_name) = public.norm_entity_name(_raw)
  ORDER BY se.id
  LIMIT 1;

  RETURN _id;
END $$;