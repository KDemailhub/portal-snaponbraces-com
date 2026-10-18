CREATE OR REPLACE FUNCTION public.create_organisation_guided(
  _name text, _kind text, _modules text[], _owner_user_id uuid DEFAULT NULL,
  _default_currency text DEFAULT NULL, _legal_name text DEFAULT NULL,
  _billing_address text DEFAULT NULL, _tax_identifier text DEFAULT NULL,
  _invoice_prefix text DEFAULT NULL
) RETURNS public.organisations
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_org public.organisations;
  v_known text[] := ARRAY['aligner_manufacturing','aligner_tracking','analytics','appointments','assets','audit',
    'case_planning','clinical','communications','critical_transitions','crm','delegation','design','dispatch',
    'finance','inventory','invoicing','kanban','kiosk','knowledge','presets','production','sharing',
    'storefront','terminology','tools','vendor'];
  v_bad text;
BEGIN
  IF v_caller IS NULL OR public.has_role(v_caller, 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Only a platform administrator can create an organisation';
  END IF;
  IF _name IS NULL OR btrim(_name) = '' THEN RAISE EXCEPTION 'Organisation name is required'; END IF;
  IF _kind NOT IN ('clinic','lab','company') THEN
    RAISE EXCEPTION 'Organisation kind must be clinic, lab or company';
  END IF;
  IF _modules IS NULL OR cardinality(_modules) = 0 THEN
    RAISE EXCEPTION 'Choose at least one module';
  END IF;
  SELECT m INTO v_bad FROM unnest(_modules) m WHERE m <> ALL (v_known) LIMIT 1;
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION 'Unknown module: %', v_bad; END IF;
  IF EXISTS (SELECT 1 FROM public.organisations WHERE lower(name) = lower(btrim(_name))) THEN
    RAISE EXCEPTION 'An organisation named "%" already exists', btrim(_name);
  END IF;
  IF NULLIF(btrim(_invoice_prefix),'') IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.organisations WHERE upper(invoice_prefix) = upper(btrim(_invoice_prefix))) THEN
    RAISE EXCEPTION 'Bill number prefix "%" is already used by another organisation', upper(btrim(_invoice_prefix));
  END IF;

  INSERT INTO public.organisations (name, slug, kind, is_default, default_currency, legal_name,
    billing_address, tax_identifier, invoice_prefix)
  VALUES (btrim(_name), public._slugify(_name), _kind, false,
    NULLIF(upper(btrim(_default_currency)),''), NULLIF(btrim(_legal_name),''),
    NULLIF(btrim(_billing_address),''), NULLIF(btrim(_tax_identifier),''),
    NULLIF(upper(btrim(_invoice_prefix)),''))
  RETURNING * INTO v_org;

  -- Explicit row for EVERY known module: absence means enabled, so nothing is left implicit.
  INSERT INTO public.org_modules (org_id, module, enabled)
  SELECT v_org.id, k, k = ANY (_modules) FROM unnest(v_known) k
  ON CONFLICT (org_id, module) DO UPDATE SET enabled = EXCLUDED.enabled;

  IF _owner_user_id IS NOT NULL THEN
    INSERT INTO public.entity_users (org_id, user_id, role, is_primary)
    VALUES (v_org.id, _owner_user_id, 'owner', true) ON CONFLICT DO NOTHING;
  END IF;

  PERFORM public.emit_event('organisation.created', 'organisation', v_org.id, NULL,
    jsonb_build_object('name', v_org.name, 'kind', v_org.kind, 'owner_user_id', _owner_user_id,
      'modules', to_jsonb(_modules), 'guided', true), v_caller);
  RETURN v_org;
END $$;
REVOKE ALL ON FUNCTION public.create_organisation_guided(text,text,text[],uuid,text,text,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_organisation_guided(text,text,text[],uuid,text,text,text,text,text) TO authenticated;