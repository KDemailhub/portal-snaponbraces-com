CREATE OR REPLACE FUNCTION public.emit_shipment_lifecycle()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE project_id uuid; event_name text;
BEGIN
 IF TG_OP='INSERT' THEN event_name:='shipment.created';
 ELSIF OLD.status IS DISTINCT FROM NEW.status AND NEW.status='delivered' THEN event_name:='shipment.delivered';
 ELSE RETURN NEW; END IF;
 -- A shipment can contain several projects. Never select an arbitrary first.
 FOR project_id IN SELECT DISTINCT patient_id FROM public.production_jobs WHERE id=ANY(NEW.job_ids) AND is_deleted IS NOT TRUE AND patient_id IS NOT NULL LOOP
  PERFORM public.emit_event(event_name,'shipment',NEW.id,project_id,jsonb_build_object('tracking_number',NEW.tracking_number,'courier_name',NEW.courier_name,'job_ids',to_jsonb(NEW.job_ids),'delivery_date',NEW.delivery_date),NULL);
 END LOOP;
 IF NOT EXISTS(SELECT 1 FROM public.production_jobs WHERE id=ANY(NEW.job_ids) AND is_deleted IS NOT TRUE AND patient_id IS NOT NULL) THEN
  PERFORM public.emit_event(event_name,'shipment',NEW.id,NULL,jsonb_build_object('tracking_number',NEW.tracking_number,'courier_name',NEW.courier_name,'job_ids',to_jsonb(NEW.job_ids),'delivery_date',NEW.delivery_date),NULL);
 END IF;
 RETURN NEW;
END; $$;
CREATE OR REPLACE FUNCTION public.shipment_delivery_selftest(_atomic boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $$
DECLARE a uuid; b uuid; s uuid; p uuid; q uuid; before_count bigint; result jsonb; failures text[]:='{}'; event_count int;
BEGIN
 IF public.has_role(auth.uid(),'admin') IS NOT TRUE THEN RAISE EXCEPTION 'Admin only'; END IF;
 SELECT id INTO p FROM public.patients WHERE id='c12379ce-79d4-4c89-bf01-8bf99d411a43' AND archived_at IS NULL;
 SELECT id INTO q FROM public.patients WHERE archived_at IS NULL AND id<>p ORDER BY id LIMIT 1;
 IF p IS NULL OR q IS NULL THEN RAISE EXCEPTION 'Two active projects required for rolled-back test'; END IF;
 BEGIN
  SELECT count(*) INTO before_count FROM public.invoices;
  INSERT INTO public.production_jobs(patient_id,job_type,status,current_stage,created_by) VALUES(p,'aligner','completed','dispatched',auth.uid()) RETURNING id INTO a;
  INSERT INTO public.production_jobs(patient_id,job_type,status,current_stage,created_by) VALUES(q,'aligner','completed','dispatched',auth.uid()) RETURNING id INTO b;
  INSERT INTO public.shipments(job_ids,status,created_by,shipping_cost,tracking_number) VALUES(ARRAY[a,b],'shipped',auth.uid(),0,'ZZ-ROLLBACK-DELIVERY') RETURNING id INTO s;
  IF _atomic THEN PERFORM public.deliver_shipment(s,CURRENT_DATE); ELSE UPDATE public.shipments SET status='delivered',delivery_date=CURRENT_DATE WHERE id=s; END IF;
  IF (SELECT count(*) FROM public.production_jobs WHERE id=ANY(ARRAY[a,b]) AND current_stage='delivered')<>2 THEN failures:=array_append(failures,'both jobs must be delivered'); END IF;
  SELECT count(*) INTO event_count FROM public.domain_events WHERE aggregate_id=s AND event_type='shipment.delivered';
  IF event_count<>2 OR (SELECT count(DISTINCT patient_id) FROM public.domain_events WHERE aggregate_id=s AND event_type='shipment.delivered')<>2 THEN failures:=array_append(failures,'each project must have one delivery event'); END IF;
  IF _atomic THEN
   PERFORM public.deliver_shipment(s,CURRENT_DATE);
   IF (SELECT count(*) FROM public.domain_events WHERE aggregate_id=s AND event_type='shipment.delivered')<>event_count THEN failures:=array_append(failures,'retry duplicated delivery events'); END IF;
   -- A stale job must refuse the entire transaction, including earlier jobs.
   INSERT INTO public.production_jobs(patient_id,job_type,status,current_stage,created_by) VALUES(p,'aligner','completed','dispatched',auth.uid()) RETURNING id INTO a;
   INSERT INTO public.production_jobs(patient_id,job_type,status,current_stage,created_by) VALUES(p,'aligner','in_progress','queued',auth.uid()) RETURNING id INTO b;
   INSERT INTO public.shipments(job_ids,status,created_by,shipping_cost) VALUES(ARRAY[a,b],'shipped',auth.uid(),0) RETURNING id INTO s;
   BEGIN PERFORM public.deliver_shipment(s,CURRENT_DATE); failures:=array_append(failures,'stale job accepted'); EXCEPTION WHEN raise_exception THEN NULL; END;
   IF (SELECT status FROM public.shipments WHERE id=s)<>'shipped' OR (SELECT current_stage FROM public.production_jobs WHERE id=a)<>'dispatched' THEN failures:=array_append(failures,'failed delivery partially persisted'); END IF;
  END IF;
  IF (SELECT count(*) FROM public.invoices)<>before_count THEN failures:=array_append(failures,'delivery changed invoice count'); END IF;
  result:=jsonb_build_object('passed',cardinality(failures)=0,'failures',failures,'multi_project_events',event_count,'rolled_back',true);
  RAISE EXCEPTION USING ERRCODE='P9001',MESSAGE='rollback test';
 EXCEPTION WHEN SQLSTATE 'P9001' THEN NULL;
 END;
 RETURN result;
END; $$;
REVOKE ALL ON FUNCTION public.shipment_delivery_selftest(boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.shipment_delivery_selftest(boolean) TO authenticated;
COMMENT ON FUNCTION public.shipment_delivery_selftest(boolean) IS 'Admin-verified rolled-back write test of legacy vs atomic shipment delivery, project event attribution, retry, stale rollback and no billing.';