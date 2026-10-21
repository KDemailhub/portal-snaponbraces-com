CREATE OR REPLACE FUNCTION public.deliver_shipment(_shipment_id uuid, _delivery_date date DEFAULT CURRENT_DATE)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE s public.shipments%ROWTYPE; j public.production_jobs%ROWTYPE; job_id uuid; moved uuid; ids uuid[]; project_ids uuid[];
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Sign in to record delivery'; END IF;
 SELECT * INTO s FROM public.shipments WHERE id=_shipment_id AND is_deleted IS NOT TRUE FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Shipment unavailable'; END IF;
 IF s.status NOT IN ('shipped','delivered') THEN RAISE EXCEPTION 'Only shipped shipments can be delivered'; END IF;
 ids := ARRAY(SELECT DISTINCT x FROM unnest(s.job_ids) x ORDER BY x);
 IF COALESCE(cardinality(ids),0)=0 THEN RAISE EXCEPTION 'Shipment has no linked jobs'; END IF;
 FOREACH job_id IN ARRAY ids LOOP
  SELECT * INTO j FROM public.production_jobs WHERE id=job_id AND is_deleted IS NOT TRUE FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Linked job unavailable: %',job_id; END IF;
  IF j.current_stage NOT IN ('dispatched','delivered') OR j.status IS DISTINCT FROM 'completed' THEN RAISE EXCEPTION 'Linked job is not dispatched: %',job_id; END IF;
  IF j.current_stage='dispatched' THEN
   moved := NULL;
   UPDATE public.production_jobs SET current_stage='delivered',updated_at=now() WHERE id=job_id AND current_stage='dispatched' RETURNING id INTO moved;
   IF moved IS NULL THEN RAISE EXCEPTION 'Linked job cannot be updated: %',job_id; END IF;
  END IF;
 END LOOP;
 SELECT array_agg(DISTINCT patient_id) FILTER(WHERE patient_id IS NOT NULL) INTO project_ids FROM public.production_jobs WHERE id=ANY(ids);
 moved := NULL;
 UPDATE public.shipments SET status='delivered',delivery_date=COALESCE(delivery_date,_delivery_date,CURRENT_DATE),updated_at=now()
 WHERE id=_shipment_id RETURNING id INTO moved;
 IF moved IS NULL THEN RAISE EXCEPTION 'Shipment cannot be updated'; END IF;
 RETURN jsonb_build_object('id',s.id,'job_ids',ids,'project_ids',COALESCE(project_ids,'{}'::uuid[]));
END; $$;
REVOKE ALL ON FUNCTION public.deliver_shipment(uuid,date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.deliver_shipment(uuid,date) TO authenticated;
COMMENT ON FUNCTION public.deliver_shipment(uuid,date) IS 'Atomic delivery, including retry repair of already-delivered shipments; invoker RLS applies to every shipment and job write. No money or privilege bypass.';