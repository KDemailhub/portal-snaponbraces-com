DO $$
DECLARE v_diff int;
BEGIN
  DELETE FROM public.access_parity_snapshots WHERE label = 'post_items_3_7';
  PERFORM public.access_parity_take('post_items_3_7');

  SELECT count(*) INTO v_diff
  FROM (
    SELECT kind, user_id, patient_id, module, action, resource, granted FROM public.access_parity_snapshots WHERE label = 'post_step6'
    EXCEPT
    SELECT kind, user_id, patient_id, module, action, resource, granted FROM public.access_parity_snapshots WHERE label = 'post_items_3_7'
  ) d;

  RAISE NOTICE 'access parity changed cells vs post_step6: %', v_diff;
  IF v_diff <> 0 THEN
    RAISE EXCEPTION 'access parity drifted by % cells — items 3/7 must not change access', v_diff;
  END IF;
END $$;