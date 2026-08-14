DO $$
DECLARE
  _result jsonb;
BEGIN
  _result := public.receipt_duplicate_selftest();
  IF coalesce((_result->>'passed')::boolean, false) IS NOT TRUE
     OR coalesce((_result->>'second_rejected')::boolean, false) IS NOT TRUE
     OR coalesce((_result->>'residue_count')::integer, -1) <> 0 THEN
    RAISE EXCEPTION 'receipt duplicate regression failed: %', _result;
  END IF;
  RAISE NOTICE 'receipt duplicate regression passed: %', _result;
END;
$$;