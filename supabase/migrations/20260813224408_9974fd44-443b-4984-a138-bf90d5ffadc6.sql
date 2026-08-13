-- ============================================================
-- Restore safety: documented FK order, schema fingerprint,
-- manifest, dry-run, and single-transaction restore.
-- ============================================================

-- 1. Documented restore order (parents before children).
CREATE OR REPLACE FUNCTION public.restore_table_order()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT ARRAY[
    -- directory / config first: everything else points at these
    'app_settings','app_feature_flags','branding_settings',
    'permissions','custom_roles','role_permissions','user_permission_overrides',
    'settings_entities','presets','consent_templates','notification_templates','email_templates',
    'tools','tool_assignments','visual_guides','report_presets',
    'inventory_items','clinical_codes',
    -- projects and their direct children
    'patients',
    'dental_history','medical_history','patient_notes',
    'case_requests','case_request_items',
    'phases',
    'treatment_plans','treatment_plan_options','plan_sections','plan_remarks',
    'clinical_findings','clinical_notes','procedure_records',
    'appointments','availability_blocks','personal_blocks','booking_links','booking_link_settings',
    'patient_consents','signed_consents',
    'aligner_treatments','aligner_changes','aligner_lots','aligner_progress_photos',
    'device_lots','vendor_orders','shipments',
    'production_batches','production_jobs','production_stages',
    'invoices','receipts','expenses',
    'inventory_transactions',
    'journeys','journey_steps','entity_links',
    'kb_documents','kb_chunks','kb_tags',
    'communications','notifications','tasks','quick_captures'
  ];
$$;

-- 2. Tables that must never be wiped by a replace-mode restore.
CREATE OR REPLACE FUNCTION public.restore_blocked_for_replace()
RETURNS text[]
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT ARRAY['profiles','user_roles','entity_users','audit_logs','edit_history','assets','organisations','org_modules'];
$$;

-- 3. Schema fingerprint over restorable tables. Any column added/removed/retyped
--    changes this value, which makes stale exports refuse to restore.
CREATE OR REPLACE FUNCTION public.restore_schema_version()
RETURNS text
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT md5(string_agg(sig, '|' ORDER BY sig))
  FROM (
    SELECT c.table_name || ':' || c.column_name || ':' || c.data_type AS sig
    FROM information_schema.columns c
    WHERE c.table_schema = 'public'
      AND c.table_name = ANY (public.restore_table_order())
  ) s;
$$;

-- 4. Manifest: row counts + per-table checksum at export time.
CREATE OR REPLACE FUNCTION public.backup_manifest(_tables text[] DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _t text;
  _list text[] := COALESCE(_tables, public.restore_table_order());
  _rows bigint;
  _sum text;
  _out jsonb := '[]'::jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'backup_manifest: admin only';
  END IF;

  FOREACH _t IN ARRAY _list LOOP
    CONTINUE WHEN NOT (_t = ANY (public.restore_table_order()));
    CONTINUE WHEN NOT EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = _t
    );

    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = _t AND column_name = 'id'
    ) THEN
      EXECUTE format(
        'SELECT count(*)::bigint, coalesce(md5(string_agg(t.id::text, %L ORDER BY t.id::text)), %L) FROM public.%I t',
        '|', 'empty'
      ) INTO _rows, _sum;
    ELSE
      EXECUTE format('SELECT count(*)::bigint, %L FROM public.%I t', 'no-id', _t) INTO _rows, _sum;
    END IF;

    _out := _out || jsonb_build_object('table', _t, 'rows', _rows, 'checksum', _sum);
  END LOOP;

  RETURN jsonb_build_object(
    'generated_at', now(),
    'schema_version', public.restore_schema_version(),
    'format_version', '2.0',
    'tables', _out,
    'covers_storage_objects', false
  );
END;
$$;

-- 5. Single-transaction restore with dry-run.
--    _payload: { "<table>": [ {row}, ... ], ... }
--    A PL/pgSQL function body runs inside one transaction: if any table fails,
--    the whole restore — including replace-mode deletes — is rolled back.
CREATE OR REPLACE FUNCTION public.restore_transactional(
  _payload jsonb,
  _mode text DEFAULT 'merge',
  _dry_run boolean DEFAULT true,
  _manifest_schema_version text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  _t text;
  _rows jsonb;
  _order text[] := public.restore_table_order();
  _blocked text[] := public.restore_blocked_for_replace();
  _current text := public.restore_schema_version();
  _existing bigint;
  _would_update bigint;
  _would_insert bigint;
  _would_delete bigint;
  _report jsonb := '[]'::jsonb;
  _keys text[];
  _prepared jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'restore_transactional: admin only';
  END IF;

  IF _mode NOT IN ('merge','replace','duplicate') THEN
    RAISE EXCEPTION 'restore_transactional: invalid mode %', _mode;
  END IF;

  -- Version gate: refuse stale exports outright.
  IF _manifest_schema_version IS NULL THEN
    RAISE EXCEPTION 'restore_transactional: backup has no schema_version in its manifest — refusing. Re-export from this application version.';
  END IF;
  IF _manifest_schema_version <> _current THEN
    RAISE EXCEPTION 'restore_transactional: schema version mismatch (backup=%, database=%) — refusing to restore an export taken against a different schema.',
      _manifest_schema_version, _current;
  END IF;

  SELECT array_agg(k) INTO _keys FROM jsonb_object_keys(_payload) k;
  IF _keys IS NULL THEN
    RAISE EXCEPTION 'restore_transactional: empty payload';
  END IF;

  -- Validate every table up front, before any write happens.
  FOREACH _t IN ARRAY _keys LOOP
    IF NOT (_t = ANY (_order)) THEN
      RAISE EXCEPTION 'restore_transactional: table not restorable: %', _t;
    END IF;
    IF _mode = 'replace' AND _t = ANY (_blocked) THEN
      RAISE EXCEPTION 'restore_transactional: replace is blocked on % (would orphan users/audit data)', _t;
    END IF;
    IF jsonb_typeof(_payload -> _t) <> 'array' THEN
      RAISE EXCEPTION 'restore_transactional: payload for % is not an array', _t;
    END IF;
  END LOOP;

  -- Walk tables in documented FK order so parents land before children.
  FOREACH _t IN ARRAY _order LOOP
    CONTINUE WHEN NOT (_t = ANY (_keys));
    _rows := _payload -> _t;

    EXECUTE format('SELECT count(*)::bigint FROM public.%I', _t) INTO _existing;

    IF _mode = 'replace' THEN
      _would_delete := _existing;
      _would_update := 0;
      _would_insert := jsonb_array_length(_rows);
    ELSIF _mode = 'duplicate' THEN
      _would_delete := 0;
      _would_update := 0;
      _would_insert := jsonb_array_length(_rows);
    ELSE
      _would_delete := 0;
      EXECUTE format(
        'SELECT count(*)::bigint FROM jsonb_array_elements($1) e JOIN public.%I t ON t.id::text = e->>''id''',
        _t
      ) USING _rows INTO _would_update;
      _would_insert := jsonb_array_length(_rows) - _would_update;
    END IF;

    _report := _report || jsonb_build_object(
      'table', _t,
      'rows_in', jsonb_array_length(_rows),
      'existing', _existing,
      'insert', _would_insert,
      'update', _would_update,
      'delete', _would_delete
    );

    CONTINUE WHEN _dry_run;

    IF _mode = 'replace' THEN
      EXECUTE format('DELETE FROM public.%I', _t);
      EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_recordset(null::public.%I, $1)', _t, _t) USING _rows;
    ELSIF _mode = 'duplicate' THEN
      SELECT jsonb_agg(jsonb_set(e - 'created_at', '{id}', to_jsonb(gen_random_uuid())))
        INTO _prepared
        FROM jsonb_array_elements(_rows) e;
      IF _prepared IS NOT NULL THEN
        EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_recordset(null::public.%I, $1)', _t, _t) USING _prepared;
      END IF;
    ELSE
      -- merge: delete-then-insert by id, inside the same transaction
      EXECUTE format(
        'DELETE FROM public.%I t WHERE t.id::text IN (SELECT e->>''id'' FROM jsonb_array_elements($1) e WHERE e ? ''id'')',
        _t
      ) USING _rows;
      EXECUTE format('INSERT INTO public.%I SELECT * FROM jsonb_populate_recordset(null::public.%I, $1)', _t, _t) USING _rows;
    END IF;
  END LOOP;

  IF NOT _dry_run THEN
    INSERT INTO public.audit_logs (action, target_type, target_id, target_name, user_id, user_name, details, severity)
    VALUES ('restore_backup_transactional', 'database', NULL, 'transactional restore',
            auth.uid(), coalesce((auth.jwt() ->> 'email'), 'admin'),
            format('mode=%s tables=%s', _mode, array_length(_keys, 1)), 'critical');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'dry_run', _dry_run,
    'mode', _mode,
    'schema_version', _current,
    'atomic', true,
    'covers_storage_objects', false,
    'report', _report
  );
END;
$$;

REVOKE ALL ON FUNCTION public.restore_transactional(jsonb, text, boolean, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.restore_transactional(jsonb, text, boolean, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.backup_manifest(text[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.backup_manifest(text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.restore_schema_version() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.restore_table_order() TO authenticated, service_role;

DROP FUNCTION IF EXISTS public.step4_gate_probe();