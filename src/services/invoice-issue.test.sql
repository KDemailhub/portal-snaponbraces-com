-- Live regression harness: run via SELECT public.invoice_draft_leave_selftest().
-- The same trigger function used by invoices runs on an isolated temporary table.
-- A forced subtransaction rollback removes all fixtures, including the table.
CREATE OR REPLACE FUNCTION public.invoice_draft_leave_selftest()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  results jsonb := '[]'::jsonb;
  scenario record;
  fixture uuid;
  actual_state text;
  actual_error text;
  saved_status text;
BEGIN
  BEGIN
    CREATE TEMP TABLE invoice_issue_fixture (LIKE public.invoices INCLUDING DEFAULTS) ON COMMIT DROP;
    CREATE TRIGGER invoice_issue_fixture_guard BEFORE UPDATE ON invoice_issue_fixture
      FOR EACH ROW EXECUTE FUNCTION public.invoices_enforce_draft_leave();
    FOR scenario IN
      SELECT * FROM (VALUES
        ('issue without tax location', 'sent', '{"name":"Regression issuer","address":"Regression address"}'::jsonb, '[{"description":"Regression item","amount":1}]'::jsonb, true),
        ('approve without tax location', 'approved', '{"name":"Regression issuer","address":"Regression address"}'::jsonb, '[{"description":"Regression item","amount":1}]'::jsonb, true),
        ('issuer name required', 'sent', '{"address":"Regression address"}'::jsonb, '[{}]'::jsonb, false),
        ('issuer address required', 'sent', '{"name":"Regression issuer"}'::jsonb, '[{}]'::jsonb, false),
        ('invoice items required', 'sent', '{"name":"Regression issuer","address":"Regression address"}'::jsonb, '[]'::jsonb, false),
        ('non-array items rejected clearly', 'sent', '{"name":"Regression issuer","address":"Regression address"}'::jsonb, '{}'::jsonb, false),
        ('null items rejected clearly', 'sent', '{"name":"Regression issuer","address":"Regression address"}'::jsonb, NULL::jsonb, false),
        ('multiple missing essentials rejected clearly', 'sent', '{}'::jsonb, '[]'::jsonb, false),
        ('incomplete draft still saves', 'draft', '{}'::jsonb, '[]'::jsonb, true)
      ) AS cases(label, next_status, merchant, items, should_save)
    LOOP
      fixture := gen_random_uuid();
      INSERT INTO invoice_issue_fixture (id, user_id, patient_name, status, merchant_details, items, place_of_supply_country)
        VALUES (fixture, gen_random_uuid(), 'Isolated invoice regression', 'draft', scenario.merchant, scenario.items, NULL);
      actual_state := NULL;
      actual_error := NULL;
      BEGIN
        UPDATE invoice_issue_fixture SET status = scenario.next_status WHERE id = fixture;
      EXCEPTION WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS actual_state = RETURNED_SQLSTATE, actual_error = MESSAGE_TEXT;
      END;
      SELECT status INTO saved_status FROM invoice_issue_fixture WHERE id = fixture;
      results := results || jsonb_build_array(jsonb_build_object(
        'test', scenario.label,
        'passed', CASE WHEN scenario.should_save
          THEN actual_state IS NULL AND saved_status = scenario.next_status
          ELSE coalesce(actual_state = '23514', false) AND saved_status = 'draft' END,
        'saved_status', saved_status, 'sqlstate', actual_state, 'error', actual_error));
    END LOOP;
    RAISE EXCEPTION USING ERRCODE = 'ZX001', MESSAGE = 'Rollback isolated invoice fixtures';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN
    NULL;
  END;
  RETURN results;
END;
$$;
REVOKE ALL ON FUNCTION public.invoice_draft_leave_selftest() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoice_draft_leave_selftest() TO service_role;